import hashlib
import secrets
from datetime import date, timedelta

from django.conf import settings
from django.contrib.auth import authenticate, get_user_model
from django.core.cache import cache
from django.db import transaction
from django.db.models import Avg, Count, Q
from django.utils import timezone
from rest_framework import mixins, permissions, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from .models import (AccessLog, BirthRecord, Category, Child, CommunityTask, Content, Conversation, JourneyStep,
                     Message, Referral, Reminder, Role, ServiceRequest, Structure, Video)
from .serializers import (AccessLogSerializer, AdminUserSerializer, BirthRecordSerializer, ChildSerializer, ContentSerializer,
                          ConversationSerializer, MessageSerializer, ProAccountCreateSerializer, ProStepSerializer,
                          ServiceRequestSerializer,
                          ReferralSerializer, ReminderSerializer, StepSerializer,
                          StructureSerializer, TaskSerializer, VideoSerializer)
from . import sms
from .family import births_of, children_of, referrals_of, reminders_of, steps_of
from .privacy import erase_child, export_child
from .sync import Conflict
from .services import (BIRTH_TRANSITIONS, JOURNEY_TEMPLATE, REQUEST_TRANSITIONS, add_twin, advance_birth, advance_referral,
                       advance_request, build_default_journey, cancel_prenatal_steps, close_followup, create_referral,
                       create_request, log_access, parent_completed_birth, propose_appointment, record_birth,
                       regularize_step, remind, reopen_followup, report_move, schedule_reminder, sync_channels, end_follow_up,
                       sync_reminders, transmit_birth)
from .serializers import (ChildMinimalSerializer, StructureListSerializer, StructureReviewSerializer, clean_place)
from .models import StructureReview
from . import scheduling
from .services import occupied

User = get_user_model()


def as_id(value) -> int | None:
    text = str(value)
    return int(text) if text.isascii() and text.isdigit() and len(text) < 19 else None


def pick(queryset, pk):
    """Objet désigné par un identifiant reçu, ou None s'il est absent ou mal formé."""
    return queryset.filter(pk=as_id(pk)).first()


def _invite_hash(code: str) -> str:
    return hashlib.sha256(code.encode()).hexdigest()


# --------------------------------------------------------------------------- permissions
def has_role(*roles):
    class _HasRole(permissions.BasePermission):
        message = "Votre rôle ne donne pas accès à cette ressource."

        def has_permission(self, request, view):
            return bool(request.user and request.user.is_authenticated and request.user.role in roles)

    return _HasRole


IsParent = has_role(Role.PARENT)
IsAdminRole = has_role(Role.ADMIN)
IsReferralActor = has_role(Role.PARENT, Role.SANTE, Role.AGENT, Role.PRESCOLAIRE, Role.SOCIAL, Role.SAGE_FEMME,
                           Role.MAIRIE, Role.ADMIN)
IsPro = has_role(Role.SANTE, Role.AGENT, Role.PRESCOLAIRE, Role.SOCIAL, Role.SAGE_FEMME, Role.MAIRIE)


class LoggedListMixin(mixins.ListModelMixin):
    """Toute liste consultée par un professionnel est journalisée (loi n° 2019-014, article 52)."""
    log_resource = ""

    def list(self, request, *args, **kwargs):
        if request.user.is_pro:
            log_access(request.user, "list", self.log_resource)
        return super().list(request, *args, **kwargs)


# Structures auxquelles une famille peut écrire
MESSAGING_KINDS = {"MATERNITE", "SANTE", "SOCIAL", "MAIRIE", "PRESCOLAIRE", "CRECHE", "NUTRITION", "EVEIL"}
CAN_CREATE_REFERRAL = {Role.SANTE, Role.SOCIAL}


# --------------------------------------------------------------------------- état du service
class HealthView(APIView):
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        return Response({"status": "ok", "app": "NUNYA KIDS", "backend": "django"})


# --------------------------------------------------------------------------- famille
class ChildViewSet(viewsets.ModelViewSet):
    """Profils enfants du parent connecté. DELETE = droit à la suppression."""
    serializer_class = ChildSerializer
    permission_classes = [IsParent]

    # Le deuxième parent suit le parcours ; le profil, les accords et les données restent gérés par son créateur.
    SHARED_ACTIONS = ("list", "retrieve", "create", "join", "unshare")

    def get_queryset(self):
        u = self.request.user
        if self.action == "list":
            return children_of(u, closed=self.request.query_params.get("closed") == "1")
        return children_of(u) | children_of(u, closed=True)

    def get_object(self):
        child = super().get_object()
        if self.action not in self.SHARED_ACTIONS and child.parent_id != self.request.user.id:
            raise PermissionDenied("Seule la personne qui a créé ce profil peut faire cette action.")
        return child

    def get_throttles(self):
        self.throttle_scope = "auth" if self.action == "join" else None
        return [ScopedRateThrottle()] if self.throttle_scope else super().get_throttles()

    def perform_create(self, serializer):
        serializer.save(parent=self.request.user)

    @action(detail=True, methods=["post"])
    def invite(self, request, pk=None):
        """Code à donner au deuxième parent : valable 7 jours, une seule fois."""
        child = self.get_object()
        if child.second_parent_id:
            raise ValidationError({"detail": "Un deuxième parent suit déjà ce profil."})
        code = "".join(secrets.choice("ABCDEFGHJKMNPQRSTUVWXYZ23456789") for _ in range(8))
        child.invite_hash, child.invite_expires_at = _invite_hash(code), timezone.now() + timedelta(days=7)
        child.save(update_fields=["invite_hash", "invite_expires_at"])
        log_access(request.user, "invite", "child", child.code)
        return Response({"code": f"{code[:4]}-{code[4:]}", "expires_at": child.invite_expires_at})

    @action(detail=False, methods=["post"])
    def join(self, request):
        code = "".join(c for c in str(request.data.get("code") or "").upper() if c.isalnum())
        pending = Child.objects.filter(invite_hash=_invite_hash(code), invite_expires_at__gt=timezone.now(),
                                       second_parent__isnull=True, closed_at__isnull=True)
        child = pending.first() if code else None
        if not child:
            raise ValidationError({"code": "Code incorrect ou expiré."})
        if child.parent_id == request.user.id:
            raise ValidationError({"code": "Vous suivez déjà ce profil : donnez ce code à l'autre parent."})
        if not pending.filter(pk=child.pk).update(second_parent=request.user, invite_hash="", invite_expires_at=None):
            raise ValidationError({"code": "Code incorrect ou expiré."})  # utilisé au même instant
        child.refresh_from_db()
        remind(child, "Une personne suit maintenant un de vos profils : consultez NUNYA KIDS.", to=child.parent)
        sync_channels(request.user)
        log_access(request.user, "join", "child", child.code)
        return Response(self.get_serializer(child).data)

    @action(detail=True, methods=["post"])
    def unshare(self, request, pk=None):
        """Retirer le deuxième parent (par le créateur du profil) ou quitter le suivi (par le deuxième parent)."""
        child = self.get_object()
        child.second_parent, child.invite_hash, child.invite_expires_at = None, "", None
        child.save(update_fields=["second_parent", "invite_hash", "invite_expires_at"])
        sync_channels(child.parent)
        log_access(request.user, "unshare", "child", child.code)
        return Response(status=204)

    @action(detail=True, methods=["post"])
    def stop(self, request, pk=None):
        child = self.get_object()
        if not child.closed_at:
            close_followup(child)
            log_access(request.user, "stop", "child", child.code)
        return Response(self.get_serializer(child).data)

    @action(detail=True, methods=["post"])
    def resume(self, request, pk=None):
        child = self.get_object()
        if child.closed_at:
            reopen_followup(child)
            log_access(request.user, "resume", "child", child.code)
        return Response(self.get_serializer(child).data)

    def perform_destroy(self, instance):
        log_access(self.request.user, "delete", "child", instance.code)
        erase_child(instance)

    @action(detail=True, methods=["get"])
    def export(self, request, pk=None):
        """Droit d'accès : toutes les données enregistrées pour ce profil, au format JSON."""
        child = self.get_object()
        data = export_child(child, request)
        log_access(request.user, "export", "child", child.code)
        return Response(data)

    @action(detail=True, methods=["post"])
    def move(self, request, pk=None):
        """« Signaler un déménagement » : nouvelle adresse du profil ; les structures qui le suivent sont prévenues."""
        child = self.get_object()
        d = request.data
        country = clean_place(d.get("country") or "Togo", "country", required=True)
        ville = clean_place(d.get("ville"), "ville") if "ville" in d else None
        commune = clean_place(d.get("commune"), "commune", required=True)
        quartier = clean_place(d.get("quartier"), "quartier", required=True)
        moved_on = None
        if d.get("moved_on"):
            try:
                moved_on = date.fromisoformat(str(d["moved_on"]))
            except ValueError:
                raise ValidationError({"moved_on": "Date invalide."})
            if abs((moved_on - date.today()).days) > 366:
                raise ValidationError({"moved_on": "Choisissez une date proche d'aujourd'hui."})
        try:
            informed = report_move(child, request.user, country=country, ville=ville, commune=commune, quartier=quartier,
                                   moved_on=moved_on, note=" ".join(str(d.get("note") or "").split())[:200])
        except ValueError as e:
            raise ValidationError({"detail": str(e)})
        return Response({**self.get_serializer(child).data, "informed": informed})

    @action(detail=True, methods=["post"])
    @transaction.atomic
    def declare_birth(self, request, pk=None):
        """« Mon bébé est né » : le profil de grossesse devient celui de l'enfant (le parcours continue).
        La fiche pour la mairie reste préparée par le centre de santé."""
        child = self.get_object()
        if not child.is_pregnancy or child.closed_at:
            raise ValidationError({"detail": "Ce profil n'est pas un suivi de grossesse en cours."})
        d = _birth_input(request.data)
        child.stage, child.birth_date = Child.Stage.NE, d["birth_date"]
        child.first_name = d.get("first_name") or child.first_name
        child.save()
        S = JourneyStep.Status
        now = timezone.now()
        child.steps.filter(category=Category.NAISSANCE).update(title="Naissance", status=S.DONE, date=child.birth_date, note="Naissance indiquée par la famille", updated_at=now)
        cancel_prenatal_steps(child)
        child.steps.filter(category=Category.ETAT_CIVIL).update(status=S.TO_PLAN, note="À préparer avec le centre de santé (fiche pour la mairie)", updated_at=now)
        build_default_journey(child, created_by=request.user, after_birth=True)
        twins = [add_twin(child, name, request.user) for name in d["other_babies"]]
        return Response({**self.get_serializer(child).data, "twins": self.get_serializer(twins, many=True).data})


def _for_child(qs, request):
    child = request.query_params.get("child")
    if not child:
        return qs
    return qs.filter(child_id=as_id(child))


class StepViewSet(viewsets.ModelViewSet):
    """Parcours de l'enfant (vue parent)."""
    serializer_class = StepSerializer
    permission_classes = [IsParent]

    def get_queryset(self):
        qs = steps_of(self.request.user).select_related(
            "referral__to_structure", "referral__from_structure", "referral__child")
        return _for_child(qs, self.request)

    def _check_child(self, child):
        if not child or not children_of(self.request.user).filter(pk=child.pk).exists():
            raise ValidationError({"child": "Enfant introuvable."})

    def perform_create(self, serializer):
        self._check_child(serializer.validated_data.get("child"))
        with_reminder = serializer.validated_data.pop("with_reminder", True)
        serializer.validated_data.pop("child_code", None)
        step = serializer.save(created_by=self.request.user)
        if with_reminder and step.date and step.date > date.today():
            schedule_reminder(step)

    # Champs d'un rendez-vous fixé par un professionnel que la famille ne peut pas changer
    PRO_FIELDS = ("date", "time", "title", "category", "place", "note", "priority")

    def _check_professional_step(self, step, data):
        """La famille indique seulement qu'un rendez-vous fixé par un professionnel a été réalisé."""
        for field in self.PRO_FIELDS:
            if field in data and data[field] != getattr(step, field):
                raise ValidationError({field: "Ce rendez-vous a été fixé par un professionnel : contactez la structure pour le modifier."})
        if data.get("status", step.status) not in (step.status, JourneyStep.Status.DONE):
            raise ValidationError({"status": "Ce rendez-vous a été fixé par un professionnel : vous pouvez seulement indiquer qu'il est fait."})

    def perform_destroy(self, instance):
        if instance.confirmed_by_professional:
            raise ValidationError({"detail": "Une étape confirmée par un professionnel ne peut pas être supprimée."})
        instance.delete()

    def perform_update(self, serializer):
        if serializer.instance.confirmed_by_professional:
            self._check_professional_step(serializer.instance, serializer.validated_data)
        with_reminder = serializer.validated_data.pop("with_reminder", True)
        serializer.validated_data.pop("child_code", None)
        serializer.validated_data.pop("child", None)
        step = serializer.save()
        sync_reminders(step, create=with_reminder)

    def _check_unchanged(self, step, request):
        """Action préparée hors connexion : si le professionnel a déplacé ou annulé le rendez-vous entre-temps,
        sa décision l'emporte et l'action de la famille est refusée avec un message clair (409)."""
        expected = request.data.get("expected_date")
        if step.status == JourneyStep.Status.CANCELLED:
            raise Conflict("Ce rendez-vous a été annulé entre-temps. Consultez votre agenda à jour.")
        if expected and str(step.date or "") != str(expected):
            who = step.structure.name if step.structure else "la structure"
            when = step.date.strftime("%d/%m/%Y") if step.date else "une date à fixer"
            raise Conflict(f"Ce rendez-vous a été déplacé au {when} par {who}. Votre action n'a pas été appliquée.")

    @action(detail=True, methods=["post"])
    def confirm_presence(self, request, pk=None):
        step = self.get_object()
        self._check_unchanged(step, request)
        if step.status not in (JourneyStep.Status.UPCOMING, JourneyStep.Status.CONFIRMED) or not step.date \
                or step.date < date.today():
            raise ValidationError({"detail": "Seul un rendez-vous à venir peut être confirmé."})
        step.status = JourneyStep.Status.CONFIRMED
        step.save(update_fields=["status", "updated_at"])
        return Response(StepSerializer(step).data)

    @action(detail=True, methods=["post"])
    def regularize(self, request, pk=None):
        """outcome : done | not_done | reschedule — pour un événement passé non confirmé, ou un report."""
        step = self.get_object()
        self._check_unchanged(step, request)
        outcome = request.data.get("outcome")
        if outcome != "reschedule" and not step.needs_regularization and not (outcome == "not_done" and step.date and step.date <= date.today()):
            raise ValidationError({"detail": "Cet événement n'est pas à régulariser."})
        try:
            req = regularize_step(step, outcome, request.user, reason=str(request.data.get("reason", ""))[:300],
                                  want_new=bool(request.data.get("want_new")))
        except ValueError as e:
            raise ValidationError({"detail": str(e)})
        data = StepSerializer(step).data
        data["request"] = ServiceRequestSerializer(req, context={"request": request}).data if req else None
        return Response(data)


class ReminderViewSet(mixins.ListModelMixin, mixins.UpdateModelMixin, mixins.DestroyModelMixin,
                      viewsets.GenericViewSet):
    serializer_class = ReminderSerializer
    permission_classes = [IsParent]

    def get_queryset(self):
        return _for_child(reminders_of(self.request.user).select_related("step"), self.request)

    @action(detail=False, methods=["post"])
    def read_all(self, request):
        n = self.get_queryset().filter(is_read=False, remind_on__lte=date.today()).update(is_read=True, updated_at=timezone.now())
        return Response({"updated": n})


# --------------------------------------------------------------------------- contenus
class ContentViewSet(viewsets.ModelViewSet):
    serializer_class = ContentSerializer

    def get_permissions(self):
        if self.action in ("list", "retrieve"):
            return [permissions.IsAuthenticated()]
        return [IsAdminRole()]

    def get_queryset(self):
        qs = Content.objects.select_related("validated_by")
        if self.request.user.role != Role.ADMIN:
            qs = qs.filter(status=Content.Status.VALIDATED)
        p = self.request.query_params
        if p.get("language"):
            qs = qs.filter(language=p["language"])
        if p.get("category"):
            qs = qs.filter(category=p["category"])
        if p.get("status"):
            qs = qs.filter(status=p["status"])
        if p.get("q"):
            qs = qs.filter(Q(title__icontains=p["q"]) | Q(summary__icontains=p["q"]))
        if p.get("audio") == "1":
            qs = qs.filter(has_audio=True)
        if p.get("audience"):
            qs = qs.filter(audience=p["audience"])
        return qs

    def perform_create(self, serializer):
        serializer.save(is_demo=settings.DEMO_DATA)

    @action(detail=True, methods=["post"])
    def validate(self, request, pk=None):
        content = self.get_object()
        content.status = Content.Status.VALIDATED
        content.validated_by = request.user
        content.validated_at = timezone.now()
        content.save()
        log_access(request.user, "validate", "content", content.pk)
        return Response(ContentSerializer(content).data)


class VideoViewSet(mixins.ListModelMixin, mixins.CreateModelMixin, mixins.DestroyModelMixin, viewsets.GenericViewSet):
    serializer_class = VideoSerializer

    def get_queryset(self):
        qs = Video.objects.all()
        audience = self.request.query_params.get("audience")
        return qs.filter(audience=audience) if audience in ("ENFANT", "GROSSESSE") else qs

    def get_permissions(self):
        return [permissions.IsAuthenticated() if self.action == "list" else IsAdminRole()]


# --------------------------------------------------------------------------- orientations
class ReferralViewSet(LoggedListMixin, mixins.RetrieveModelMixin, mixins.CreateModelMixin,
                      viewsets.GenericViewSet):
    log_resource = "referral"
    serializer_class = ReferralSerializer
    permission_classes = [IsReferralActor]

    def get_queryset(self):
        u = self.request.user
        qs = Referral.objects.select_related("child", "from_structure", "to_structure", "created_by")
        if u.role == Role.PARENT:
            qs = qs.filter(pk__in=referrals_of(u))
        elif u.role == Role.ADMIN:
            pass
        elif u.structure_id:
            qs = qs.filter(Q(to_structure_id=u.structure_id) | Q(from_structure_id=u.structure_id))
        else:
            qs = qs.none()
        p = self.request.query_params
        if p.get("direction") == "in":
            qs = qs.filter(to_structure_id=u.structure_id)
        elif p.get("direction") == "out":
            qs = qs.filter(from_structure_id=u.structure_id)
        if p.get("status"):
            qs = qs.filter(status__in=p["status"].split(","))
        return qs

    def retrieve(self, request, *args, **kwargs):
        obj = self.get_object()
        if request.user.is_pro:
            log_access(request.user, "view", "referral", obj.reference)
        return Response(self.get_serializer(obj).data)

    def create(self, request, *args, **kwargs):
        u = request.user
        if u.role not in CAN_CREATE_REFERRAL or not u.structure_id:
            raise PermissionDenied("Seuls les centres de santé et services sociaux habilités créent des orientations.")
        ser = self.get_serializer(data=request.data)
        ser.is_valid(raise_exception=True)
        child = Child.find_by_code(ser.validated_data["child_code"])
        if not child:
            raise ValidationError({"child_code": "Aucun profil ne correspond à ce numéro."})
        if not child.consent_sharing:
            raise ValidationError({"child_code": "Le parent n'a pas donné son consentement au partage : "
                                                 "l'orientation ne peut pas être créée dans l'application."})
        to = ser.validated_data["to_structure"]
        if to.id == u.structure_id:
            raise ValidationError({"to_structure_id": "Choisissez un autre service que le vôtre."})
        referral = create_referral(child=child, from_structure=u.structure, to_structure=to,
                                   reason=ser.validated_data["reason"], user=u)
        return Response(ReferralSerializer(referral).data, status=201)

    def _advance(self, request, action_name):
        referral = self.get_object()
        if request.user.structure_id != referral.to_structure_id:
            raise PermissionDenied("Seul le service destinataire peut mettre à jour cette orientation.")
        try:
            advance_referral(referral, action_name, request.user)
        except ValueError as e:
            raise ValidationError({"detail": str(e)})
        return Response(ReferralSerializer(referral).data)

    @action(detail=True, methods=["post"])
    def receive(self, request, pk=None):
        return self._advance(request, "receive")

    @action(detail=True, methods=["post"])
    def confirm(self, request, pk=None):
        return self._advance(request, "confirm")

    @action(detail=True, methods=["post"])
    def close(self, request, pk=None):
        return self._advance(request, "close")


class ProAppointmentViewSet(LoggedListMixin, mixins.CreateModelMixin, mixins.UpdateModelMixin,
                            viewsets.GenericViewSet):
    """Rendez-vous saisis ou confirmés par un centre de santé ou une sage-femme (via le numéro de profil)."""
    log_resource = "appointment"
    serializer_class = ProStepSerializer
    permission_classes = [has_role(Role.SANTE, Role.SAGE_FEMME)]

    def get_queryset(self):
        qs = JourneyStep.objects.filter(
            confirmed_by_professional=True, referral__isnull=True,
            created_by__structure_id=self.request.user.structure_id,
        ).select_related("child")
        if self.request.query_params.get("scope") == "today":
            qs = qs.filter(date=date.today())
        return qs

    def perform_create(self, serializer):
        code = serializer.validated_data.pop("child_code", "")
        serializer.validated_data.pop("child", None)
        serializer.validated_data.pop("with_reminder", None)
        child = Child.find_by_code(code)
        if not child:
            raise ValidationError({"child_code": "Aucun profil ne correspond à ce numéro."})
        if not child.consent_sharing:
            raise ValidationError({"child_code": "Consentement du parent requis pour inscrire ce rendez-vous."})
        if not serializer.validated_data.get("date"):
            raise ValidationError({"date": "Indiquez la date du rendez-vous."})
        cat = serializer.validated_data.get("category")
        if child.is_pregnancy and cat != Category.PRENATAL:
            raise ValidationError({"category": "Pour un suivi de grossesse, choisissez « Suivi de grossesse »."})
        if not child.is_pregnancy and cat == Category.PRENATAL:
            raise ValidationError({"category": "Ce profil concerne un enfant déjà né."})
        # Si une étape « à planifier » de même catégorie existe, on la complète plutôt que de dupliquer.
        existing = child.steps.filter(category=serializer.validated_data["category"],
                                      status=JourneyStep.Status.TO_PLAN).first()
        u = self.request.user
        if existing:
            for k, v in serializer.validated_data.items():
                setattr(existing, k, v)
            existing.status = JourneyStep.Status.UPCOMING
            existing.confirmed_by_professional = True
            existing.created_by = u
            existing.structure = u.structure
            existing.place = existing.place or u.structure.name
            existing.save()
            step = existing
            serializer.instance = step
        else:
            step = serializer.save(child=child, created_by=u, confirmed_by_professional=True, structure=u.structure,
                                   status=JourneyStep.Status.UPCOMING,
                                   place=serializer.validated_data.get("place") or u.structure.name)
        sync_reminders(step)
        log_access(u, "create", "appointment", child.code)

    def perform_update(self, serializer):
        serializer.validated_data.pop("child_code", None)
        serializer.validated_data.pop("with_reminder", None)
        S = JourneyStep.Status
        before, data = serializer.instance, serializer.validated_data
        if before.child.closed_at:
            raise ValidationError({"detail": "La famille a arrêté ce suivi : ce rendez-vous ne peut plus être modifié."})
        old_status = before.status
        moved = any(f in data and data[f] != getattr(before, f) for f in ("date", "time", "place"))
        # La présence confirmée (ou le report demandé) valait pour l'ancien rendez-vous : la famille confirme le nouveau.
        if moved and "status" not in data and old_status in (S.CONFIRMED, S.POSTPONED):
            data["status"] = S.UPCOMING
        step = serializer.save()
        sync_reminders(step)
        if moved or (step.status == S.CANCELLED and old_status != S.CANCELLED):
            remind(step.child, "Un de vos rendez-vous a changé : consultez NUNYA KIDS.")
        log_access(self.request.user, "update", "appointment", step.child.code)


class TaskViewSet(LoggedListMixin, mixins.UpdateModelMixin, viewsets.GenericViewSet):
    log_resource = "task"
    serializer_class = TaskSerializer
    permission_classes = [has_role(Role.AGENT)]

    def get_queryset(self):
        return CommunityTask.objects.filter(agent=self.request.user)


class StructureViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, mixins.CreateModelMixin,
                       mixins.UpdateModelMixin, viewsets.GenericViewSet):
    """Lecture pour tous les comptes connectés ; création et modification réservées à l'administration
    (c'est elle qui tient le référentiel des lieux : quartier, commune, type d'établissement)."""
    serializer_class = StructureSerializer

    def get_serializer_class(self):
        return StructureListSerializer if self.action in ("list", "retrieve") else StructureSerializer

    def get_queryset(self):
        visible = Q(reviews__hidden=False)
        qs = Structure.objects.annotate(rating_avg=Avg("reviews__rating", filter=visible),
                                        rating_count=Count("reviews", filter=visible))
        p = self.request.query_params
        if p.get("messaging") == "1":
            qs = qs.filter(kind__in=MESSAGING_KINDS)
        if p.get("directory") == "1":
            qs = qs.filter(in_directory=True)
        if p.get("kind"):
            qs = qs.filter(kind__in=p["kind"].split(","))
        if p.get("facility"):
            qs = qs.filter(facility__in=p["facility"].split(","))
        # Ville → quartier → commune
        for param, field in (("ville", "ville"), ("quartier", "area"), ("commune", "commune")):
            if p.get(param):
                qs = qs.filter(**{f"{field}__iexact": p[param].strip()})
        return qs

    def get_permissions(self):
        return [IsAdminRole()] if self.action in ("create", "update", "partial_update") else [permissions.IsAuthenticated()]

    @action(detail=True, methods=["get", "post", "delete"])
    def reviews(self, request, pk=None):
        """Notes et avis des familles sur un établissement de santé (CMS, hôpital, clinique, maternité).
        Lecture : tous les comptes connectés (sans le nom des auteurs). Écriture : un avis par parent, modifiable."""
        st = self.get_object()
        if st.kind not in (Structure.Kind.MATERNITE, Structure.Kind.SANTE):
            raise ValidationError({"detail": "Les avis concernent les établissements de santé."})
        u = request.user
        if request.method == "GET":
            qs = st.reviews.all()
            if u.role != Role.ADMIN:
                qs = qs.filter(Q(hidden=False) | Q(author=u))
            data = StructureReviewSerializer(qs[:100], many=True, context={"request": request}).data
            agg = st.reviews.filter(hidden=False).aggregate(avg=Avg("rating"), n=Count("id"))
            return Response({"structure": st.id, "rating_avg": round(agg["avg"], 1) if agg["avg"] else None,
                             "rating_count": agg["n"], "reviews": data})
        if u.role != Role.PARENT:
            raise PermissionDenied("Les avis sont donnés par les familles.")
        mine = StructureReview.objects.filter(structure=st, author=u).first()
        if request.method == "DELETE":
            if mine:
                mine.delete()
                log_access(u, "delete", "review", st.pk)
            return Response(status=204)
        ser = StructureReviewSerializer(mine, data=request.data, context={"request": request})
        ser.is_valid(raise_exception=True)
        review = ser.save(structure=st, author=u, hidden=False) if not mine else ser.save(hidden=mine.hidden)
        log_access(u, "update" if mine else "create", "review", st.pk)
        return Response(StructureReviewSerializer(review, context={"request": request}).data, status=200 if mine else 201)

    def perform_create(self, serializer):
        st = serializer.save()
        log_access(self.request.user, "create", "structure", st.pk)

    def perform_update(self, serializer):
        st = serializer.save()
        log_access(self.request.user, "update", "structure", st.pk)


class LocalitiesView(APIView):
    """Communes et quartiers connus, tirés du répertoire des structures : la famille choisit dans la liste
    (la commune est reconnue à partir du quartier) ou écrit un lieu qui n'y figure pas encore."""
    def get(self, request):
        communes, villes = {}, {}
        rows = Structure.objects.exclude(commune="").values_list("country", "ville", "commune", "area")
        for country, ville, commune, area in rows:
            c = communes.setdefault(commune, {"name": commune, "country": country, "quartiers": set()})
            if area:
                c["quartiers"].add(area)
            if ville:
                v = villes.setdefault(ville, {"name": ville, "country": country, "communes": set(), "quartiers": {}})
                v["communes"].add(commune)
                if area:
                    v["quartiers"].setdefault(area, set()).add(commune)
        return Response({
            "countries": sorted({c["country"] for c in communes.values()} | {"Togo"}),
            "communes": [{**c, "quartiers": sorted(c["quartiers"])} for c in sorted(communes.values(), key=lambda c: c["name"])],
            # Hiérarchie guidée : la ville, puis le quartier ; la commune est reconnue à partir du quartier.
            "villes": [{"name": v["name"], "country": v["country"], "communes": sorted(v["communes"]),
                        "quartiers": [{"name": q, "communes": sorted(cs)} for q, cs in sorted(v["quartiers"].items())]}
                       for v in sorted(villes.values(), key=lambda v: v["name"])],
        })


class PatientsView(APIView):
    """Les femmes (et les bébés) qu'une sage-femme a pris en charge : la liste se remplit à chaque demande acceptée."""
    permission_classes = [has_role(Role.SAGE_FEMME)]

    def get(self, request):
        u, today = request.user, date.today()
        S = JourneyStep.Status
        rows = []
        children = Child.objects.filter(midwife=u, closed_at__isnull=True).select_related("parent").order_by("-midwife_since")
        for c in children:
            conv = Conversation.objects.filter(parent=c.parent, structure_id=u.structure_id, child=c).order_by("-updated_at").first()
            nxt = c.steps.filter(status__in=[S.UPCOMING, S.CONFIRMED], date__gte=today).order_by("date", "time").first()
            moved = (c.moves or [])[-1] if c.moves else None
            rows.append({
                "child": ChildMinimalSerializer(c).data, "child_id": c.id, "mother_name": str(c.parent),
                "pregnancy_month": c.pregnancy_month, "expected_date": c.expected_date if c.is_pregnancy else None,
                "commune": c.commune, "quartier": c.quartier, "since": c.midwife_since,
                "conversation": conv.id if conv else None,
                "next_appointment": {"title": nxt.title, "date": nxt.date, "time": nxt.time, "place": nxt.place} if nxt else None,
                "moved_at": moved["at"] if moved and c.midwife_since and moved["at"] > c.midwife_since.isoformat() else None,
            })
        log_access(u, "list", "patient", str(len(rows)))
        return Response(rows)


class AdminReviewsView(APIView):
    """Modération des avis : l'administration masque un avis qui contient une donnée personnelle ou des propos
    déplacés (et peut le rendre visible à nouveau). Elle ne voit pas le nom des auteurs."""
    permission_classes = [IsAdminRole]

    def get(self, request, **kwargs):
        qs = StructureReview.objects.select_related("structure")[:200]
        return Response([{**StructureReviewSerializer(r, context={"request": request}).data,
                          "structure": {"id": r.structure_id, "name": r.structure.name}} for r in qs])

    def post(self, request, pk=None, action=None):
        r = StructureReview.objects.filter(pk=pk).first()
        if not r or action not in ("hide", "show"):
            raise ValidationError({"detail": "Avis ou action inconnus."})
        r.hidden = action == "hide"
        r.save(update_fields=["hidden", "updated_at"])
        log_access(request.user, action, "review", r.pk)
        return Response(StructureReviewSerializer(r, context={"request": request}).data)


class PatientSlotsView(APIView):
    """Créneaux libres pour planifier un rendez-vous avec une patiente (core/scheduling.py) : ils évitent les
    rendez-vous déjà fixés par la sage-femme et ceux de la patiente, avec un battement entre deux rendez-vous."""
    permission_classes = [has_role(Role.SAGE_FEMME)]

    def get(self, request, child_id):
        u = request.user
        child = Child.objects.filter(pk=child_id, midwife=u).first()
        if not child:
            raise PermissionDenied("Vous ne suivez pas ce profil.")
        p = request.query_params
        try:
            duration = int(p.get("duration") or scheduling.DURATION)
        except ValueError:
            raise ValidationError({"duration": "Durée invalide."})
        if not scheduling.MIN_DURATION <= duration <= scheduling.MAX_DURATION:
            raise ValidationError({"duration": f"Entre {scheduling.MIN_DURATION} et {scheduling.MAX_DURATION} minutes."})
        now = timezone.localtime()
        busy_on = lambda d: [(a, b) for a, b, _ in occupied(u, d, child)]  # noqa: E731
        settings_ = {"start": scheduling.DAY_START.strftime("%H:%M"), "end": scheduling.DAY_END.strftime("%H:%M"),
                     "duration": duration, "buffer": scheduling.BUFFER, "closed": "dimanche"}
        hm = lambda t: t.strftime("%H:%M")  # noqa: E731
        if p.get("date"):
            try:
                day = date.fromisoformat(p["date"])
            except ValueError:
                raise ValidationError({"date": "Date invalide."})
            if day < now.date():
                raise ValidationError({"date": "Choisissez une date à venir."})
            busy = occupied(u, day, child)
            slots = [] if not scheduling.is_open(day) else scheduling.free_slots(
                [(a, b) for a, b, _ in busy], duration=duration, not_before=now.time() if day == now.date() else None)
            return Response({
                "date": day, "settings": settings_,
                "note": "" if scheduling.is_open(day) else "Pas de rendez-vous proposé le dimanche.",
                "busy": [{"start": hm(a), "end": hm(b), "label": "Rendez-vous de cette patiente" if own else "Rendez-vous déjà fixé"}
                         for a, b, own in busy],
                "slots": [{"date": day, "start": hm(a), "end": hm(b)} for a, b in slots],
            })
        found = scheduling.suggest(busy_on, first_day=now.date(), now=now, duration=duration)
        return Response({"date": None, "settings": settings_, "note": "", "busy": [],
                         "slots": [{"date": d, "start": hm(a), "end": hm(b)} for d, a, b in found]})


class PatientEndView(APIView):
    """La sage-femme met fin à un suivi qu'elle a accepté (relais vers une autre structure, fin du suivi postnatal)."""
    permission_classes = [has_role(Role.SAGE_FEMME)]

    def post(self, request, child_id):
        child = Child.objects.filter(pk=child_id, midwife=request.user).first()
        if not child:
            raise PermissionDenied("Vous ne suivez pas ce profil.")
        try:
            end_follow_up(child, request.user, " ".join(str(request.data.get("message") or "").split())[:300])
        except ValueError as e:
            raise ValidationError({"detail": str(e)})
        return Response({"ended": True, "child": child.code})


class JourneyTemplateView(APIView):
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        return Response(JOURNEY_TEMPLATE)


# --------------------------------------------------------------------------- naissance → mairie
def _birth_input(data):
    """Date de naissance (obligatoire, passée, enfant de moins de 6 ans) et prénom (facultatif : il n'est pas
    toujours choisi au moment de la naissance)."""
    from rest_framework import serializers as s

    class B(s.Serializer):
        birth_date = s.DateField(error_messages={"required": "Indiquez la date de naissance.", "invalid": "Date invalide.",
                                                 "null": "Indiquez la date de naissance."})
        first_name = s.CharField(max_length=40, required=False, allow_blank=True)
        # Jumeaux, triplés… : un prénom (ou un texte vide) par bébé supplémentaire
        other_babies = s.ListField(child=s.CharField(max_length=40, allow_blank=True), max_length=3, default=list)

        def validate_birth_date(self, v):
            if v > date.today():
                raise s.ValidationError("La date de naissance ne peut pas être dans le futur.")
            if (date.today() - v).days > 6 * 366:
                raise s.ValidationError("NUNYA KIDS concerne les enfants de 0 à 6 ans.")
            return v
    ser = B(data={"birth_date": data.get("birth_date"), "first_name": data.get("first_name", "") or "",
                  "other_babies": data.get("other_babies") or []})
    ser.is_valid(raise_exception=True)
    return ser.validated_data

class BirthRecordViewSet(LoggedListMixin, mixins.RetrieveModelMixin, mixins.CreateModelMixin,
                         viewsets.GenericViewSet):
    """Fiches de naissance : déclarées par le centre de santé, traitées par la mairie, suivies par la famille.
    Démonstration : ce n'est pas un acte officiel d'état civil."""
    log_resource = "birth"
    serializer_class = BirthRecordSerializer
    permission_classes = [has_role(Role.PARENT, Role.SANTE, Role.MAIRIE, Role.ADMIN)]

    def get_queryset(self):
        u = self.request.user
        qs = BirthRecord.objects.select_related("child", "health_structure", "mairie")
        if u.role == Role.PARENT:
            return qs.filter(pk__in=births_of(u))
        if u.role == Role.SANTE:
            return qs.filter(health_structure_id=u.structure_id)
        if u.role == Role.MAIRIE:
            return qs.filter(mairie_id=u.structure_id).exclude(status=BirthRecord.Status.REGISTERED)
        return qs

    def create(self, request, *args, **kwargs):
        u = request.user
        if u.role != Role.SANTE or not u.structure_id:
            raise PermissionDenied("Seul un centre de santé déclare une naissance.")
        child = Child.find_by_code(request.data.get("child_code"))
        if not child:
            raise ValidationError({"child_code": "Aucun profil ne correspond à ce numéro."})
        if not child.consent_sharing:
            raise ValidationError({"child_code": "Consentement de la famille requis pour préparer la fiche de naissance."})
        if hasattr(child, "birth_record"):
            raise ValidationError({"child_code": "Une fiche de naissance existe déjà pour ce profil."})
        d = _birth_input(request.data)
        place = str(request.data.get("birth_place", "")).strip() or u.structure.name
        mairie = None
        if request.data.get("mairie_id"):
            mairie = pick(Structure.objects.filter(kind=Structure.Kind.MAIRIE), request.data["mairie_id"])
            if not mairie:
                raise ValidationError({"mairie_id": "Mairie introuvable."})
        try:
            rec = record_birth(child=child, birth_date=d["birth_date"], first_name=d.get("first_name", ""),
                               birth_place=place, user=u, mairie=mairie, other_babies=d["other_babies"])
        except ValueError as e:
            raise ValidationError({"birth_date": str(e)})
        return Response(BirthRecordSerializer(rec).data, status=201)

    @action(detail=True, methods=["post"])
    def transmit(self, request, pk=None):
        rec = self.get_object()
        if request.user.role != Role.SANTE or rec.status != BirthRecord.Status.REGISTERED:
            raise ValidationError({"detail": "Transmission impossible."})
        mairie = pick(Structure.objects.filter(kind=Structure.Kind.MAIRIE), request.data.get("mairie_id"))
        try:
            transmit_birth(rec, request.user, mairie)
        except ValueError as e:
            raise ValidationError({"detail": str(e)})
        log_access(request.user, "transmit", "birth", rec.reference)
        return Response(BirthRecordSerializer(rec).data)

    @action(detail=True, methods=["post"], url_path="advance/(?P<step>[a-z_]+)")
    def advance(self, request, pk=None, step=None):
        rec = self.get_object()
        if request.user.role != Role.MAIRIE or rec.mairie_id != request.user.structure_id:
            raise PermissionDenied("Seule la mairie destinataire met à jour ce dossier.")
        if step not in BIRTH_TRANSITIONS:
            raise ValidationError({"detail": "Action inconnue."})
        try:
            advance_birth(rec, step, request.user, note=str(request.data.get("note", ""))[:240])
        except ValueError as e:
            raise ValidationError({"detail": str(e)})
        return Response(BirthRecordSerializer(rec, context={"request": request}).data)

    @action(detail=True, methods=["post"])
    def provided(self, request, pk=None):
        rec = self.get_object()
        if request.user.role != Role.PARENT:
            raise PermissionDenied()
        try:
            parent_completed_birth(rec, request.user, note=str(request.data.get("note", ""))[:200])
        except ValueError as e:
            raise ValidationError({"detail": str(e)})
        return Response(BirthRecordSerializer(rec).data)


# --------------------------------------------------------------------------- demandes des familles
REQUEST_TARGETS = {
    ServiceRequest.Kind.SOCIAL: {Structure.Kind.SOCIAL},
    ServiceRequest.Kind.PROTECTION: {Structure.Kind.SOCIAL},
    ServiceRequest.Kind.INSCRIPTION: {Structure.Kind.PRESCOLAIRE, Structure.Kind.CRECHE},
    ServiceRequest.Kind.SUIVI: {Structure.Kind.MATERNITE},
}


class ServiceRequestViewSet(LoggedListMixin, mixins.RetrieveModelMixin, mixins.CreateModelMixin,
                            viewsets.GenericViewSet):
    log_resource = "request"
    serializer_class = ServiceRequestSerializer
    permission_classes = [has_role(Role.PARENT, Role.SANTE, Role.PRESCOLAIRE, Role.SOCIAL, Role.SAGE_FEMME, Role.MAIRIE, Role.ADMIN)]

    def get_queryset(self):
        u = self.request.user
        qs = ServiceRequest.objects.select_related("child", "to_structure", "parent", "step")
        if u.role == Role.PARENT:
            qs = qs.filter(parent=u)
        elif u.role != Role.ADMIN:
            qs = qs.filter(to_structure_id=u.structure_id)
        p = self.request.query_params
        if p.get("kind"):
            qs = qs.filter(kind__in=p["kind"].split(","))
        if p.get("status"):
            qs = qs.filter(status__in=p["status"].split(","))
        return qs

    def create(self, request, *args, **kwargs):
        u = request.user
        if u.role != Role.PARENT:
            raise PermissionDenied("Les demandes sont envoyées par les familles.")
        kind = str(request.data.get("kind", ""))
        if kind not in REQUEST_TARGETS:
            raise ValidationError({"kind": "Type de demande invalide."})
        st = pick(Structure.objects, request.data.get("to_structure_id"))
        if not st or st.kind not in REQUEST_TARGETS[kind]:
            raise ValidationError({"to_structure_id": "Choisissez un service adapté à cette demande."})
        if kind == ServiceRequest.Kind.SUIVI:
            # Demande de suivi par une sage-femme : un profil, une seule demande en cours à la fois
            child = pick(children_of(u), request.data.get("child"))
            if not child or child.closed_at:
                raise ValidationError({"child": "Choisissez le profil à suivre."})
            if child.service_requests.filter(kind=kind, status__in=["NEW", "RECEIVED", "IN_PROGRESS"]).exists():
                raise ValidationError({"detail": "Une demande de suivi est déjà en cours pour ce profil."})
            category = "Suivi de grossesse" if child.is_pregnancy else "Suivi de l'enfant"
            req = create_request(parent=u, to_structure=st, kind=kind, category=category, child=child,
                                 message=str(request.data.get("message", "")).strip()[:400],
                                 contact=str(request.data.get("contact", "")).strip()[:60])
            return Response(ServiceRequestSerializer(req, context={"request": request}).data, status=201)
        child = None
        if request.data.get("child"):
            child = pick(children_of(u), request.data["child"])
            if not child:
                raise ValidationError({"child": "Profil introuvable."})
        if kind == ServiceRequest.Kind.INSCRIPTION:
            if not child or child.is_pregnancy:
                raise ValidationError({"child": "Choisissez l'enfant à inscrire."})
            if not st.in_directory:
                raise ValidationError({"to_structure_id": "Structure absente du répertoire."})
        category = str(request.data.get("category", "")).strip()[:60]
        if not category:
            raise ValidationError({"category": "Précisez le type de besoin."})
        req = create_request(parent=u, to_structure=st, kind=kind, category=category, child=child,
                             message=str(request.data.get("message", "")).strip()[:400],
                             contact=str(request.data.get("contact", "")).strip()[:60])
        return Response(ServiceRequestSerializer(req, context={"request": request}).data, status=201)

    @action(detail=True, methods=["post"], url_path="advance/(?P<step>[a-z_]+)")
    def advance(self, request, pk=None, step=None):
        req = self.get_object()
        if request.user.role == Role.PARENT or req.to_structure_id != request.user.structure_id:
            raise PermissionDenied("Seul le service destinataire traite cette demande.")
        if step not in REQUEST_TRANSITIONS:
            raise ValidationError({"detail": "Action inconnue."})
        if req.kind == ServiceRequest.Kind.SUIVI and step in ("progress", "resolve") and request.user.role != Role.SAGE_FEMME:
            # Accepter un suivi fait de la personne la sage-femme référente : seule une sage-femme le peut.
            raise PermissionDenied("Seule une sage-femme accepte une demande de suivi.")
        try:
            advance_request(req, step, request.user, reply=str(request.data.get("reply", "")))
        except ValueError as e:
            raise ValidationError({"detail": str(e)})
        return Response(ServiceRequestSerializer(req, context={"request": request}).data)


# --------------------------------------------------------------------------- messagerie
class ConversationViewSet(LoggedListMixin, mixins.RetrieveModelMixin, mixins.CreateModelMixin,
                          viewsets.GenericViewSet):
    """Échanges privés famille ↔ structure. Chaque professionnel ne voit que ceux de sa structure."""
    log_resource = "conversation"
    serializer_class = ConversationSerializer
    permission_classes = [has_role(Role.PARENT, Role.SANTE, Role.PRESCOLAIRE, Role.SOCIAL, Role.SAGE_FEMME, Role.MAIRIE)]

    def get_queryset(self):
        u = self.request.user
        qs = Conversation.objects.select_related("structure", "child", "parent").prefetch_related("messages")
        return qs.filter(parent=u) if u.role == Role.PARENT else qs.filter(structure_id=u.structure_id)

    def _family(self):
        return self.request.user.role == Role.PARENT

    def create(self, request, *args, **kwargs):
        u = request.user
        if u.role != Role.PARENT:
            raise PermissionDenied("Une conversation est ouverte par la famille.")
        st = pick(Structure.objects.filter(kind__in=MESSAGING_KINDS), request.data.get("structure_id"))
        if not st:
            raise ValidationError({"structure_id": "Choisissez un service."})
        body = str(request.data.get("body", "")).strip()
        subject = str(request.data.get("subject", "")).strip()[:120]
        if len(body) < 2 or not subject:
            raise ValidationError({"body": "Indiquez un sujet et votre message."})
        child = None
        if request.data.get("child"):
            child = pick(children_of(u), request.data["child"])
        conv = Conversation.objects.create(parent=u, structure=st, child=child, subject=subject)
        Message.objects.create(conversation=conv, sender=u, from_family=True, body=body[:1000])
        return Response(ConversationSerializer(conv, context={"request": request}).data, status=201)

    @action(detail=True, methods=["get"])
    def messages(self, request, pk=None):
        conv = self.get_object()
        # Les messages de l'autre partie deviennent « lus »
        conv.messages.filter(from_family=not self._family(), read_at__isnull=True).update(read_at=timezone.now())
        if request.user.is_pro:
            log_access(request.user, "view", "conversation", conv.pk)
        return Response(MessageSerializer(conv.messages.all(), many=True).data)

    @action(detail=True, methods=["post"])
    def send(self, request, pk=None):
        conv = self.get_object()
        body = str(request.data.get("body", "")).strip()
        if not body:
            raise ValidationError({"body": "Message vide."})
        m = Message.objects.create(conversation=conv, sender=request.user, from_family=self._family(), body=body[:1000])
        conv.updated_at = timezone.now()
        conv.save(update_fields=["updated_at"])
        if not self._family() and conv.child:
            remind(conv.child, "Vous avez reçu un nouveau message dans NUNYA KIDS.", to=conv.parent)
        return Response(MessageSerializer(m).data, status=201)

    @action(detail=True, methods=["post"])
    def propose(self, request, pk=None):
        conv = self.get_object()
        if self._family() or request.user.role not in (Role.SANTE, Role.SAGE_FEMME):
            raise PermissionDenied("Seuls la sage-femme et le centre de santé fixent un rendez-vous ici.")
        from rest_framework import serializers as s
        class P(s.Serializer):
            title = s.CharField(max_length=120)
            category = s.ChoiceField(choices=[Category.PRENATAL, Category.CONSULTATION, Category.VACCINATION, Category.NUTRITION])
            date = s.DateField()
            time = s.TimeField(required=False, allow_null=True)
            place = s.CharField(max_length=120, required=False, allow_blank=True)
            duration = s.IntegerField(required=False, allow_null=True, min_value=scheduling.MIN_DURATION,
                                      max_value=scheduling.MAX_DURATION)
        ser = P(data=request.data)
        ser.is_valid(raise_exception=True)
        d = ser.validated_data
        if d["date"] < date.today():
            raise ValidationError({"date": "Choisissez une date à venir."})
        duration = d.get("duration") or scheduling.DURATION
        if d.get("time"):
            # Pas de chevauchement : ni avec les rendez-vous déjà fixés par cette personne, ni avec ceux de la
            # patiente, battement compris.
            if scheduling.to_min(d["time"]) + duration > 24 * 60:
                raise ValidationError({"time": "Le rendez-vous doit se terminer avant minuit."})
            busy = [(a, b) for a, b, _ in occupied(request.user, d["date"], conv.child)]
            clash = scheduling.conflict(busy, d["time"], duration)
            if clash:
                free = scheduling.free_slots(busy, duration=duration, limit=1,
                                             not_before=timezone.localtime().time() if d["date"] == date.today() else None)
                hint = f" Prochain créneau libre ce jour-là : {free[0][0].strftime('%H:%M')}." if free else " Plus de créneau libre ce jour-là."
                raise ValidationError({"time": f"Ce créneau touche un rendez-vous déjà fixé ({clash[0].strftime('%H:%M')} – "
                                               f"{clash[1].strftime('%H:%M')}) : il faut {scheduling.BUFFER} min de battement "
                                               f"entre deux rendez-vous.{hint}"})
        if conv.child and conv.child.is_pregnancy and d["category"] != Category.PRENATAL:
            raise ValidationError({"category": "Pour un suivi de grossesse, choisissez « Suivi de grossesse »."})
        try:
            step = propose_appointment(conv, request.user, title=d["title"], category=d["category"], date_=d["date"],
                                       time_=d.get("time"), place=d.get("place", ""), duration=d.get("duration"))
        except ValueError as e:
            raise ValidationError({"detail": str(e)})
        return Response(StepSerializer(step).data, status=201)


# --------------------------------------------------------------------------- tableaux de bord
def _avg_delay_days(qs):
    delays = [(r.confirmed_at - r.created_at).total_seconds() / 86400 for r in qs if r.confirmed_at]
    return round(sum(delays) / len(delays), 1) if delays else None


class DashboardView(APIView):
    def get(self, request):
        u = request.user
        today = date.today()
        R = Referral.Status
        if u.role == Role.PARENT:
            children = []
            for c in children_of(u):
                steps = steps_of(u).filter(child=c)
                S = JourneyStep.Status
                nxt = steps.filter(date__gte=today, status__in=[S.UPCOMING, S.CONFIRMED]).order_by("date", "time").first()
                relevant = steps.exclude(status__in=[S.CANCELLED])
                rec = getattr(c, "birth_record", None)
                children.append({
                    "id": c.id,
                    "stage": c.stage,
                    "steps_done": relevant.filter(status=S.DONE).count(),
                    "steps_total": relevant.count(),
                    "active_reminders": reminders_of(u).filter(child=c, is_read=False).count(),
                    "open_referrals": referrals_of(u).filter(child=c).exclude(status__in=[R.CONFIRMED, R.CLOSED]).count(),
                    "to_regularize": sum(1 for x in steps if x.needs_regularization),
                    "next_step": StepSerializer(nxt).data if nxt else None,
                    "days_to_next": (nxt.date - today).days if nxt else None,
                    "birth_status": {"reference": rec.reference, "status": rec.status,
                                     "status_label": rec.get_status_display(), "missing_info": rec.missing_info} if rec else None,
                })
            unread = Message.objects.filter(conversation__parent=u, from_family=False, read_at__isnull=True).count()
            open_requests = ServiceRequest.objects.filter(parent=u).exclude(status__in=["RESOLVED", "CLOSED"]).count()
            return Response({"role": u.role, "children": children, "unread_messages": unread, "open_requests": open_requests,
                             "contents_available": Content.objects.filter(status=Content.Status.VALIDATED).count()})

        if u.role == Role.ADMIN:
            week = timezone.now() - timedelta(days=7)
            return Response({"role": u.role, "stats": {
                "users": User.objects.count(),
                "roles": len(Role.choices),
                "contents_to_validate": Content.objects.filter(status=Content.Status.DRAFT).count(),
                "access_logs_week": AccessLog.objects.filter(created_at__gte=week).count(),
            }})

        if u.role == Role.AGENT:
            tasks = CommunityTask.objects.filter(agent=u)
            return Response({"role": u.role, "stats": {
                "tasks_today": tasks.filter(due_date__lte=today).exclude(status=CommunityTask.Status.DONE).count(),
                "visits": tasks.filter(kind="VISITE").exclude(status=CommunityTask.Status.DONE).count(),
                "reminders_to_relay": tasks.filter(kind="RAPPEL").exclude(status=CommunityTask.Status.DONE).count(),
                "done": tasks.filter(status=CommunityTask.Status.DONE).count(),
                "audio_contents": Content.objects.filter(status=Content.Status.VALIDATED, has_audio=True).count(),
            }})

        sid = u.structure_id
        unread = Message.objects.filter(conversation__structure_id=sid, from_family=True, read_at__isnull=True).count()
        open_req = ServiceRequest.objects.filter(to_structure_id=sid).exclude(status__in=["RESOLVED", "CLOSED"]).count()
        if u.role == Role.MAIRIE:
            births = BirthRecord.objects.filter(mairie_id=sid)
            B = BirthRecord.Status
            waiting = births.filter(status=B.SENT, handled_by__isnull=True).select_related("health_structure")
            return Response({"role": u.role, "notifications": [
                {"kind": "BIRTH", "reference": b.reference, "at": b.updated_at,
                 "text": f"Nouveau dossier de naissance transmis par {b.health_structure.name}. "
                         "Les détails s'affichent quand vous l'acceptez."} for b in waiting[:10]
            ], "stats": {
                "to_process": births.filter(status__in=[B.SENT, B.RECEIVED, B.PROCESSING]).count(),
                "incomplete": births.filter(status=B.INCOMPLETE).count(),
                "confirmed": births.filter(status__in=[B.CONFIRMED, B.CLOSED]).count(),
                "received_week": births.filter(created_at__date__gte=today - timedelta(days=7)).exclude(status=B.REGISTERED).count(),
                "unread_messages": unread,
            }})
        if u.role == Role.SAGE_FEMME:
            prenatal = JourneyStep.objects.filter(structure_id=sid, category=Category.PRENATAL)
            new_follow = ServiceRequest.objects.filter(to_structure_id=sid, kind=ServiceRequest.Kind.SUIVI,
                                                       status__in=["NEW", "RECEIVED"])
            return Response({"role": u.role, "notifications": [
                {"kind": "SUIVI", "reference": r.reference, "at": r.created_at,
                 "text": "Un parent a envoyé une demande de suivi. Son nom et ses informations s'afficheront "
                         "quand vous l'accepterez."} for r in new_follow.order_by("-created_at")[:10]
            ], "stats": {
                "unread_messages": unread,
                "conversations": Conversation.objects.filter(structure_id=sid).count(),
                "prenatal_upcoming": prenatal.filter(date__gte=today, status__in=["UPCOMING", "CONFIRMED"]).count(),
                "prenatal_to_regularize": sum(1 for x in prenatal if x.needs_regularization),
                "open_requests": open_req,
            }})
        sent = Referral.objects.filter(from_structure_id=sid)
        received = Referral.objects.filter(to_structure_id=sid)
        month_start = today.replace(day=1)
        stats = {
            "sent_month": sent.filter(created_at__date__gte=month_start).count(),
            "sent_received": sent.filter(status=R.RECEIVED).count(),
            "sent_confirmed": sent.filter(status__in=[R.CONFIRMED, R.CLOSED]).count(),
            "sent_to_follow_up": sent.filter(status=R.CREATED, created_at__date__lte=today - timedelta(days=3)).count(),
            "in_week": received.filter(created_at__date__gte=today - timedelta(days=7)).count(),
            "in_to_confirm": received.filter(status__in=[R.CREATED, R.RECEIVED]).count(),
            "in_confirmed": received.filter(status__in=[R.CONFIRMED, R.CLOSED]).count(),
            "in_closed": received.filter(status=R.CLOSED).count(),
            "avg_delay_days": _avg_delay_days(received.filter(confirmed_at__isnull=False)),
            "consent_rate": 100 if not received.exists() else round(
                100 * received.filter(consent_recorded=True).count() / received.count()),
            "unread_messages": unread,
            "open_requests": open_req,
            "births_declared": BirthRecord.objects.filter(health_structure_id=sid).count(),
            "appointments_today": JourneyStep.objects.filter(
                confirmed_by_professional=True, referral__isnull=True, created_by__structure_id=sid,
                date=today).count(),
        }
        return Response({"role": u.role, "stats": stats})


# --------------------------------------------------------------------------- administration
def temporary_password(length: int = 10) -> str:
    """Mot de passe provisoire lisible (sans caractères ambigus), avec au moins un chiffre."""
    alphabet = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    while True:
        pwd = "".join(secrets.choice(alphabet) for _ in range(length))
        if any(c.isdigit() for c in pwd) and any(c.isalpha() for c in pwd):
            return pwd


class AdminUserViewSet(mixins.ListModelMixin, mixins.UpdateModelMixin, mixins.CreateModelMixin,
                       viewsets.GenericViewSet):
    serializer_class = AdminUserSerializer
    permission_classes = [IsAdminRole]
    queryset = User.objects.select_related("structure").order_by("role", "username")

    def create(self, request, *args, **kwargs):
        ser = ProAccountCreateSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        d = ser.validated_data
        password = temporary_password()
        user = User.objects.create_user(
            username=d["username"], password=password, role=d["role"], display_name=d["display_name"],
            structure=d.get("structure_id"), must_change_password=True,
        )
        log_access(request.user, "create", "user", user.username)
        # Le mot de passe provisoire n'est renvoyé qu'une fois et n'est jamais journalisé.
        return Response({**AdminUserSerializer(user).data, "temporary_password": password}, status=201)

    @action(detail=True, methods=["post"])
    def toggle_active(self, request, pk=None):
        user = self.get_object()
        if user == request.user:
            raise ValidationError({"detail": "Vous ne pouvez pas désactiver votre propre compte."})
        user.is_active = not user.is_active
        user.save(update_fields=["is_active"])
        if not user.is_active:
            user.device_sessions.all().delete()
        log_access(request.user, "toggle_active", "user", user.username)
        return Response(AdminUserSerializer(user).data)

    @action(detail=True, methods=["post"])
    def reset_password(self, request, pk=None):
        """Mot de passe provisoire pour une personne qui n'arrive plus à se connecter."""
        user = self.get_object()
        if user.role == Role.ADMIN:
            raise ValidationError({"detail": "Le mot de passe d'un compte d'administration se change sur le serveur "
                                             "(manage.py changepassword)."})
        if user.role == Role.PARENT and user.phone_verified_at and sms.available():
            raise ValidationError({"detail": "Cette famille a un téléphone vérifié : elle peut choisir elle-même un nouveau "
                                             "mot de passe avec « Mot de passe oublié »."})
        password = temporary_password()
        user.set_password(password)
        user.must_change_password = True
        user.phone_verified_at = None  # téléphone perdu ou changé : il sera vérifié de nouveau
        user.save()
        log_access(request.user, "reset_access", "user", user.username)
        return Response({**AdminUserSerializer(user).data, "temporary_password": password})


class AccessLogViewSet(mixins.ListModelMixin, viewsets.GenericViewSet):
    serializer_class = AccessLogSerializer
    permission_classes = [IsAdminRole]

    def get_queryset(self):
        return AccessLog.objects.select_related("user")[:100]
