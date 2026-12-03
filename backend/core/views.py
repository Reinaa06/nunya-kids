from datetime import date, timedelta

from django.conf import settings
from django.contrib.auth import authenticate, get_user_model
from django.core.cache import cache
from django.db.models import Q
from django.utils import timezone
from rest_framework import mixins, permissions, status, viewsets
from rest_framework.authtoken.models import Token
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from .models import (AccessLog, BirthRecord, Category, Child, CommunityTask, Content, Conversation, JourneyStep,
                     Message, Referral, Reminder, Role, ServiceRequest, Structure)
from .serializers import (AccessLogSerializer, BirthRecordSerializer, ChildSerializer, ContentSerializer,
                          ConversationSerializer, MessageSerializer, ProAccountCreateSerializer, ProStepSerializer,
                          ServiceRequestSerializer,
                          ReferralSerializer, RegisterSerializer, ReminderSerializer, StepSerializer,
                          StructureSerializer, TaskSerializer, UserSerializer)
from .sync import Conflict
from .services import (BIRTH_TRANSITIONS, JOURNEY_TEMPLATE, REQUEST_TRANSITIONS, advance_birth, advance_referral,
                       advance_request, build_default_journey, create_referral, create_request, log_access,
                       parent_completed_birth, propose_appointment, record_birth, regularize_step, remind,
                       schedule_reminder, transmit_birth)

User = get_user_model()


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
# Structures auxquelles une famille peut écrire
MESSAGING_KINDS = {"MATERNITE", "SANTE", "SOCIAL", "MAIRIE", "PRESCOLAIRE", "CRECHE", "NUTRITION", "EVEIL"}
CAN_CREATE_REFERRAL = {Role.SANTE, Role.SOCIAL}


def auth_payload(user):
    token, _ = Token.objects.get_or_create(user=user)
    return {"token": token.key, "user": UserSerializer(user).data}


# --------------------------------------------------------------------------- auth
class HealthView(APIView):
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        return Response({"status": "ok", "app": "NUNYA KIDS", "backend": "django"})


LOCKED_MESSAGE = ("Trop de tentatives de connexion pour cet identifiant. "
                  "Par sécurité, réessayez dans 15 minutes.")


def _failure_key(username: str) -> str:
    # Clé neutre : on ne stocke pas l'identifiant en clair dans le cache.
    import hashlib
    return "login-fail:" + hashlib.sha256(username.strip().lower().encode()).hexdigest()


class LoginView(APIView):
    """Connexion par identifiant et mot de passe.

    Après LOGIN_MAX_FAILURES échecs pour un même identifiant, celui-ci est bloqué
    LOGIN_LOCK_SECONDS secondes (réponse 429), qu'il existe ou non : la réponse ne
    révèle pas si le compte existe. Un throttle par IP complète ce mécanisme.
    """
    permission_classes = [permissions.AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "auth"

    def post(self, request):
        username = str(request.data.get("username", ""))
        key = _failure_key(username)
        if cache.get(key, 0) >= settings.LOGIN_MAX_FAILURES:
            return Response({"detail": LOCKED_MESSAGE}, status=429)
        user = authenticate(username=username, password=request.data.get("password", ""))
        if not user:
            failures = cache.get(key, 0) + 1
            cache.set(key, failures, settings.LOGIN_LOCK_SECONDS)
            if failures >= settings.LOGIN_MAX_FAILURES:
                return Response({"detail": LOCKED_MESSAGE}, status=429)
            return Response({"detail": "Identifiant ou mot de passe incorrect."}, status=400)
        cache.delete(key)
        expected_role = request.data.get("role")
        if expected_role and expected_role != user.role:
            return Response({"detail": f"Ce compte correspond au rôle « {user.get_role_display()} »."}, status=400)
        user.last_login = timezone.now()
        user.save(update_fields=["last_login"])
        log_access(user, "login", "session")
        return Response(auth_payload(user))


class LogoutView(APIView):
    def post(self, request):
        Token.objects.filter(user=request.user).delete()
        return Response(status=204)


class RegisterView(APIView):
    permission_classes = [permissions.AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "auth"

    def post(self, request):
        ser = RegisterSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        user = ser.save()
        log_access(user, "register", "account")
        return Response(auth_payload(user), status=201)


class MeView(APIView):
    def get(self, request):
        return Response(UserSerializer(request.user).data)

    def patch(self, request):
        ser = UserSerializer(request.user, data=request.data, partial=True)
        ser.is_valid(raise_exception=True)
        ser.save()
        return Response(ser.data)


# --------------------------------------------------------------------------- famille
class ChildViewSet(viewsets.ModelViewSet):
    """Profils enfants du parent connecté. DELETE = droit à la suppression."""
    serializer_class = ChildSerializer
    permission_classes = [IsParent]

    def get_queryset(self):
        return Child.objects.filter(parent=self.request.user)

    def perform_create(self, serializer):
        serializer.save(parent=self.request.user)

    def perform_destroy(self, instance):
        log_access(self.request.user, "delete", "child", instance.code)
        instance.delete()

    @action(detail=True, methods=["get"])
    def export(self, request, pk=None):
        """Droit d'accès : toutes les données enregistrées pour ce profil, au format JSON."""
        child = self.get_object()
        rec = getattr(child, "birth_record", None)
        convs = child.conversations.filter(parent=request.user)
        data = {
            "export_date": timezone.now().isoformat(),
            "note": "Données fictives de démonstration. Export prévu pour le droit d'accès du parent ou tuteur.",
            "profil": ChildSerializer(child).data,
            "parcours": StepSerializer(child.steps.all(), many=True).data,
            "rappels": ReminderSerializer(child.reminders.all(), many=True).data,
            "orientations": ReferralSerializer(child.referrals.all(), many=True).data,
            "dossier_naissance": BirthRecordSerializer(rec).data if rec else None,
            "demandes": ServiceRequestSerializer(child.service_requests.filter(parent=request.user), many=True,
                                                 context={"request": request}).data,
            "conversations": [{**ConversationSerializer(c, context={"request": request}).data,
                               "messages": MessageSerializer(c.messages.all(), many=True).data} for c in convs],
        }
        log_access(request.user, "export", "child", child.code)
        return Response(data)

    @action(detail=True, methods=["post"])
    def declare_birth(self, request, pk=None):
        """« Mon bébé est né » : le profil de grossesse devient celui de l'enfant (le parcours continue).
        La fiche pour la mairie reste préparée par le centre de santé."""
        child = self.get_object()
        if not child.is_pregnancy:
            raise ValidationError({"detail": "Ce profil n'est pas un suivi de grossesse."})
        d = _birth_input(request.data)
        child.stage, child.birth_date = Child.Stage.NE, d["birth_date"]
        child.first_name = d.get("first_name") or child.first_name
        child.save()
        S = JourneyStep.Status
        now = timezone.now()
        child.steps.filter(category=Category.NAISSANCE).update(title="Naissance", status=S.DONE, date=child.birth_date, note="Naissance indiquée par la famille", updated_at=now)
        child.steps.filter(category=Category.PRENATAL, status__in=[S.TO_PLAN, S.UPCOMING, S.CONFIRMED]).update(status=S.CANCELLED, note="Clôturé à la naissance", updated_at=now)
        child.steps.filter(category=Category.ETAT_CIVIL).update(status=S.TO_PLAN, note="À préparer avec le centre de santé (fiche pour la mairie)", updated_at=now)
        build_default_journey(child, created_by=request.user, after_birth=True)
        return Response(ChildSerializer(child).data)


class StepViewSet(viewsets.ModelViewSet):
    """Parcours de l'enfant (vue parent)."""
    serializer_class = StepSerializer
    permission_classes = [IsParent]

    def get_queryset(self):
        qs = JourneyStep.objects.filter(child__parent=self.request.user).select_related(
            "referral__to_structure", "referral__from_structure", "referral__child")
        child = self.request.query_params.get("child")
        return qs.filter(child_id=child) if child else qs

    def _check_child(self, child):
        if not child or child.parent_id != self.request.user.id:
            raise ValidationError({"child": "Enfant introuvable."})

    def perform_create(self, serializer):
        self._check_child(serializer.validated_data.get("child"))
        with_reminder = serializer.validated_data.pop("with_reminder", True)
        serializer.validated_data.pop("child_code", None)
        step = serializer.save(created_by=self.request.user)
        if with_reminder and step.date and step.date > date.today():
            schedule_reminder(step, Reminder.Channel.SMS if self.request.user.sms_reminders else Reminder.Channel.APP)

    def perform_update(self, serializer):
        if serializer.instance.confirmed_by_professional and "date" in serializer.validated_data \
                and serializer.validated_data["date"] != serializer.instance.date:
            raise ValidationError({"date": "Ce rendez-vous a été fixé par un professionnel : contactez la structure pour le modifier."})
        with_reminder = serializer.validated_data.pop("with_reminder", True)
        serializer.validated_data.pop("child_code", None)
        serializer.validated_data.pop("child", None)
        step = serializer.save()
        if step.status == JourneyStep.Status.DONE:
            step.reminders.filter(is_read=False).update(is_read=True, updated_at=timezone.now())
        elif with_reminder and step.date and step.date > date.today() and not step.reminders.exists():
            schedule_reminder(step, Reminder.Channel.SMS if self.request.user.sms_reminders else Reminder.Channel.APP)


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
        qs = Reminder.objects.filter(child__parent=self.request.user).select_related("step")
        child = self.request.query_params.get("child")
        return qs.filter(child_id=child) if child else qs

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

    @action(detail=True, methods=["post"])
    def validate(self, request, pk=None):
        content = self.get_object()
        content.status = Content.Status.VALIDATED
        content.validated_by = request.user
        content.validated_at = timezone.now()
        content.save()
        log_access(request.user, "validate", "content", content.pk)
        return Response(ContentSerializer(content).data)


# --------------------------------------------------------------------------- orientations
class ReferralViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, mixins.CreateModelMixin,
                      viewsets.GenericViewSet):
    serializer_class = ReferralSerializer
    permission_classes = [IsReferralActor]

    def get_queryset(self):
        u = self.request.user
        qs = Referral.objects.select_related("child", "from_structure", "to_structure", "created_by")
        if u.role == Role.PARENT:
            qs = qs.filter(child__parent=u)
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

    def list(self, request, *args, **kwargs):
        if request.user.is_pro:
            log_access(request.user, "list", "referral")
        return super().list(request, *args, **kwargs)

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
        code = ser.validated_data["child_code"].strip().lstrip("nN°o ").zfill(3)
        child = Child.objects.filter(code=code).first()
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


class ProAppointmentViewSet(mixins.ListModelMixin, mixins.CreateModelMixin, mixins.UpdateModelMixin,
                            viewsets.GenericViewSet):
    """Rendez-vous saisis ou confirmés par un centre de santé ou une sage-femme (via le numéro de profil)."""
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
        code = (serializer.validated_data.pop("child_code", "") or "").strip().zfill(3)
        serializer.validated_data.pop("child", None)
        serializer.validated_data.pop("with_reminder", None)
        child = Child.objects.filter(code=code).first()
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
        if step.date > date.today():
            schedule_reminder(step, Reminder.Channel.SMS if child.parent.sms_reminders else Reminder.Channel.APP)
        log_access(u, "create", "appointment", child.code)

    def perform_update(self, serializer):
        serializer.validated_data.pop("child_code", None)
        serializer.validated_data.pop("with_reminder", None)
        step = serializer.save()
        log_access(self.request.user, "update", "appointment", step.child.code)


class TaskViewSet(mixins.ListModelMixin, mixins.UpdateModelMixin, viewsets.GenericViewSet):
    serializer_class = TaskSerializer
    permission_classes = [has_role(Role.AGENT)]

    def get_queryset(self):
        return CommunityTask.objects.filter(agent=self.request.user)


class StructureViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, mixins.CreateModelMixin,
                       viewsets.GenericViewSet):
    """Lecture pour tous les comptes connectés ; création réservée à l'administration."""
    serializer_class = StructureSerializer

    def get_queryset(self):
        qs = Structure.objects.all()
        p = self.request.query_params
        if p.get("messaging") == "1":
            qs = qs.filter(kind__in=MESSAGING_KINDS)
        if p.get("directory") == "1":
            qs = qs.filter(in_directory=True)
        if p.get("kind"):
            qs = qs.filter(kind__in=p["kind"].split(","))
        return qs

    def get_permissions(self):
        return [IsAdminRole()] if self.action == "create" else [permissions.IsAuthenticated()]

    def perform_create(self, serializer):
        st = serializer.save()
        log_access(self.request.user, "create", "structure", st.pk)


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

        def validate_birth_date(self, v):
            if v > date.today():
                raise s.ValidationError("La date de naissance ne peut pas être dans le futur.")
            if (date.today() - v).days > 6 * 366:
                raise s.ValidationError("NUNYA KIDS concerne les enfants de 0 à 6 ans.")
            return v
    ser = B(data={"birth_date": data.get("birth_date"), "first_name": data.get("first_name", "") or ""})
    ser.is_valid(raise_exception=True)
    return ser.validated_data

class BirthRecordViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, mixins.CreateModelMixin,
                         viewsets.GenericViewSet):
    """Fiches de naissance : déclarées par le centre de santé, traitées par la mairie, suivies par la famille.
    Démonstration : ce n'est pas un acte officiel d'état civil."""
    serializer_class = BirthRecordSerializer
    permission_classes = [has_role(Role.PARENT, Role.SANTE, Role.MAIRIE, Role.ADMIN)]

    def get_queryset(self):
        u = self.request.user
        qs = BirthRecord.objects.select_related("child", "health_structure", "mairie")
        if u.role == Role.PARENT:
            return qs.filter(child__parent=u)
        if u.role == Role.SANTE:
            return qs.filter(health_structure_id=u.structure_id)
        if u.role == Role.MAIRIE:
            return qs.filter(mairie_id=u.structure_id).exclude(status=BirthRecord.Status.REGISTERED)
        return qs

    def list(self, request, *args, **kwargs):
        if request.user.is_pro:
            log_access(request.user, "list", "birth")
        return super().list(request, *args, **kwargs)

    def create(self, request, *args, **kwargs):
        u = request.user
        if u.role != Role.SANTE or not u.structure_id:
            raise PermissionDenied("Seul un centre de santé déclare une naissance.")
        code = str(request.data.get("child_code", "")).strip().lstrip("nN°o ").zfill(3)
        child = Child.objects.filter(code=code).first()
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
            mairie = Structure.objects.filter(pk=request.data["mairie_id"], kind=Structure.Kind.MAIRIE).first()
            if not mairie:
                raise ValidationError({"mairie_id": "Mairie introuvable."})
        rec = record_birth(child=child, birth_date=d["birth_date"], first_name=d.get("first_name", ""),
                           birth_place=place, user=u, mairie=mairie)
        return Response(BirthRecordSerializer(rec).data, status=201)

    @action(detail=True, methods=["post"])
    def transmit(self, request, pk=None):
        rec = self.get_object()
        if request.user.role != Role.SANTE or rec.status != BirthRecord.Status.REGISTERED:
            raise ValidationError({"detail": "Transmission impossible."})
        mairie = Structure.objects.filter(pk=request.data.get("mairie_id"), kind=Structure.Kind.MAIRIE).first()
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
        return Response(BirthRecordSerializer(rec).data)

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
}


class ServiceRequestViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, mixins.CreateModelMixin,
                            viewsets.GenericViewSet):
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

    def list(self, request, *args, **kwargs):
        if request.user.is_pro:
            log_access(request.user, "list", "request")
        return super().list(request, *args, **kwargs)

    def create(self, request, *args, **kwargs):
        u = request.user
        if u.role != Role.PARENT:
            raise PermissionDenied("Les demandes sont envoyées par les familles.")
        kind = request.data.get("kind")
        if kind not in REQUEST_TARGETS:
            raise ValidationError({"kind": "Type de demande invalide."})
        st = Structure.objects.filter(pk=request.data.get("to_structure_id")).first()
        if not st or st.kind not in REQUEST_TARGETS[kind]:
            raise ValidationError({"to_structure_id": "Choisissez un service adapté à cette demande."})
        child = None
        if request.data.get("child"):
            child = Child.objects.filter(pk=request.data["child"], parent=u).first()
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
        try:
            advance_request(req, step, request.user, reply=str(request.data.get("reply", "")))
        except ValueError as e:
            raise ValidationError({"detail": str(e)})
        return Response(ServiceRequestSerializer(req, context={"request": request}).data)


# --------------------------------------------------------------------------- messagerie
class ConversationViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, mixins.CreateModelMixin,
                          viewsets.GenericViewSet):
    """Échanges privés famille ↔ structure. Chaque professionnel ne voit que ceux de sa structure."""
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
        st = Structure.objects.filter(pk=request.data.get("structure_id"), kind__in=MESSAGING_KINDS).first()
        if not st:
            raise ValidationError({"structure_id": "Choisissez un service."})
        body = str(request.data.get("body", "")).strip()
        subject = str(request.data.get("subject", "")).strip()[:120]
        if len(body) < 2 or not subject:
            raise ValidationError({"body": "Indiquez un sujet et votre message."})
        child = None
        if request.data.get("child"):
            child = Child.objects.filter(pk=request.data["child"], parent=u).first()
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
            remind(conv.child, "Vous avez reçu un nouveau message dans NUNYA KIDS.")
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
        ser = P(data=request.data)
        ser.is_valid(raise_exception=True)
        d = ser.validated_data
        if d["date"] < date.today():
            raise ValidationError({"date": "Choisissez une date à venir."})
        if conv.child and conv.child.is_pregnancy and d["category"] != Category.PRENATAL:
            raise ValidationError({"category": "Pour un suivi de grossesse, choisissez « Suivi de grossesse »."})
        try:
            step = propose_appointment(conv, request.user, title=d["title"], category=d["category"], date_=d["date"],
                                       time_=d.get("time"), place=d.get("place", ""))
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
            for c in u.children.all():
                steps = c.steps.all()
                S = JourneyStep.Status
                nxt = steps.filter(date__gte=today, status__in=[S.UPCOMING, S.CONFIRMED]).order_by("date", "time").first()
                relevant = steps.exclude(status__in=[S.CANCELLED])
                rec = getattr(c, "birth_record", None)
                children.append({
                    "id": c.id,
                    "stage": c.stage,
                    "steps_done": relevant.filter(status=S.DONE).count(),
                    "steps_total": relevant.count(),
                    "active_reminders": c.reminders.filter(is_read=False).count(),
                    "open_referrals": c.referrals.exclude(status__in=[R.CONFIRMED, R.CLOSED]).count(),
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
            return Response({"role": u.role, "stats": {
                "to_process": births.filter(status__in=[B.SENT, B.RECEIVED, B.PROCESSING]).count(),
                "incomplete": births.filter(status=B.INCOMPLETE).count(),
                "confirmed": births.filter(status__in=[B.CONFIRMED, B.CLOSED]).count(),
                "received_week": births.filter(created_at__date__gte=today - timedelta(days=7)).exclude(status=B.REGISTERED).count(),
                "unread_messages": unread,
            }})
        if u.role == Role.SAGE_FEMME:
            prenatal = JourneyStep.objects.filter(structure_id=sid, category=Category.PRENATAL)
            return Response({"role": u.role, "stats": {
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
    import secrets
    alphabet = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    while True:
        pwd = "".join(secrets.choice(alphabet) for _ in range(length))
        if any(c.isdigit() for c in pwd) and any(c.isalpha() for c in pwd):
            return pwd


class AdminUserViewSet(mixins.ListModelMixin, mixins.UpdateModelMixin, mixins.CreateModelMixin,
                       viewsets.GenericViewSet):
    serializer_class = UserSerializer
    permission_classes = [IsAdminRole]
    queryset = User.objects.select_related("structure").order_by("role", "username")

    def create(self, request, *args, **kwargs):
        ser = ProAccountCreateSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        d = ser.validated_data
        password = temporary_password()
        user = User.objects.create_user(
            username=d["username"], password=password, role=d["role"], display_name=d["display_name"],
            structure=d.get("structure_id"),
        )
        log_access(request.user, "create", "user", user.username)
        # Le mot de passe provisoire n'est renvoyé qu'une fois et n'est jamais journalisé.
        return Response({**UserSerializer(user).data, "temporary_password": password}, status=201)

    @action(detail=True, methods=["post"])
    def toggle_active(self, request, pk=None):
        user = self.get_object()
        if user == request.user:
            raise ValidationError({"detail": "Vous ne pouvez pas désactiver votre propre compte."})
        user.is_active = not user.is_active
        user.save(update_fields=["is_active"])
        log_access(request.user, "toggle_active", "user", user.username)
        return Response(UserSerializer(user).data)


class AccessLogViewSet(mixins.ListModelMixin, viewsets.GenericViewSet):
    serializer_class = AccessLogSerializer
    permission_classes = [IsAdminRole]

    def get_queryset(self):
        return AccessLog.objects.select_related("user")[:100]
