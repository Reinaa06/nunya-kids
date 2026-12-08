"""Protection des données : effacement, droit d'accès et durées de conservation.

Loi togolaise n° 2019-014 du 29 octobre 2019. Les durées ci-dessous sont annoncées aux familles
(frontend : pages/privacy-notice.ts) et dans docs/DOSSIER_IPDCP.md : les changer aux trois endroits.
"""
from datetime import date, timedelta

from django.conf import settings
from django.contrib.admin.models import LogEntry
from django.core.checks import Warning, register
from django.db import transaction
from django.db.models import Q
from django.db.models.functions import Coalesce
from django.utils import timezone
from rest_framework import permissions
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response
from rest_framework.views import APIView

from . import sms
from .accounts import confirm_password
from .models import (AccessLog, Child, CommunityTask, DeviceSession, JourneyStep, OneTimeCode, ProcessedAction, Role,
                     User)
from .serializers import (BirthRecordSerializer, ChildSerializer, ConversationSerializer, MessageSerializer,
                          ReferralSerializer, ReminderSerializer, ServiceRequestSerializer, StepSerializer, UserSerializer)
from .services import add_years, log_access, remind, sync_channels

CHILD_YEARS = 7                        # un an après la fin du parcours (0 à 6 ans)
CLOSED = timedelta(days=365)           # suivi arrêté par la famille
PREGNANCY = timedelta(days=365)        # grossesse jamais suivie d'une naissance déclarée, après la date prévue
INACTIVE = timedelta(days=730)         # compte famille sans aucune utilisation
NOTICE = timedelta(days=30)            # la famille est prévenue avant un effacement automatique
LOGS = timedelta(days=365)             # journal des consultations
ACTIONS = timedelta(days=30)           # réponses gardées pour la synchronisation hors connexion
TASK_CONTACT = timedelta(days=30)      # numéro laissé pour être rappelé


# --------------------------------------------------------------------------- effacement
def _forget_responses(users):
    """Les réponses gardées pour la synchronisation peuvent citer l'enfant. On ne peut pas les trier une par une :
    celles de la famille et des professionnels sont vidées. L'identifiant de l'action reste, donc rien n'est rejoué."""
    ProcessedAction.objects.filter(Q(user__in=users) | ~Q(user__role=Role.PARENT)).update(response=None)


@transaction.atomic
def erase_child(child: Child):
    """Efface le profil et tout ce qui s'y rapporte, y compris les messages. Le journal ne garde que le numéro."""
    _forget_responses([p for p in (child.parent, child.second_parent) if p])
    child.conversations.all().delete()
    CommunityTask.objects.filter(family_label=f"F-{child.code}").delete()
    child.delete()


@transaction.atomic
def erase_account(user: User):
    for child in user.children.all():
        erase_child(child)
    shared = [c.parent for c in user.shared_children.select_related("parent")]
    _forget_responses([user])
    phones = {sms.normalize_phone(p) for p in (user.phone, user.username)} - {None}
    CommunityTask.objects.filter(contact__in=phones).delete()
    AccessLog.objects.filter(resource="user", object_ref=user.username[:40]).update(object_ref="compte effacé")
    LogEntry.objects.filter(content_type__app_label="core", content_type__model="user", object_id=str(user.pk)).delete()
    user.delete()
    for parent in shared:
        sync_channels(parent)


# --------------------------------------------------------------------------- droit d'accès
def _consultations(refs, conversations=()):
    """Qui a consulté ou modifié ces dossiers, sans le nom de l'agent : le service suffit à la famille."""
    logs = AccessLog.objects.exclude(user__role=Role.PARENT).select_related("user__structure")
    logs = logs.filter(Q(object_ref__in=refs) & ~Q(resource__in=["conversation", "user", "content", "structure"])
                       | Q(resource="conversation", object_ref__in=[str(c.pk) for c in conversations]))
    return [{"date": x.created_at, "service": str(x.user.structure or x.user.get_role_display()),
             "action": f"{x.action_label} : {x.resource_label}"} for x in logs]


def _conversations(qs, ctx):
    return [{**ConversationSerializer(c, context=ctx).data, "messages": MessageSerializer(c.messages.all(), many=True).data}
            for c in qs]


def export_child(child, request) -> dict:
    ctx = {"request": request}
    rec = getattr(child, "birth_record", None)
    convs = child.conversations.filter(parent=request.user)
    requests = child.service_requests.filter(parent=request.user)
    referrals = child.referrals.all()
    refs = [child.code, *[r.reference for r in referrals], *[r.reference for r in requests], *([rec.reference] if rec else [])]
    return {
        "export_date": timezone.now().isoformat(),
        "profil": ChildSerializer(child, context=ctx).data,
        "parcours": StepSerializer(child.steps.all(), many=True).data,
        "rappels": ReminderSerializer(child.reminders.filter(Q(recipient=None) | Q(recipient=request.user)), many=True).data,
        "orientations": ReferralSerializer(referrals, many=True).data,
        "dossier_naissance": BirthRecordSerializer(rec).data if rec else None,
        "demandes": ServiceRequestSerializer(requests, many=True, context=ctx).data,
        "conversations": _conversations(convs, ctx),
        "consultations_par_les_services": _consultations(refs, convs),
    }


def _family_account(request):
    """Un mot de passe provisoire est connu de l'administration : il n'ouvre ni la copie ni l'effacement des données."""
    if request.user.role != Role.PARENT:
        raise PermissionDenied("Pour un compte professionnel, adressez-vous à l'administration.")
    if request.user.must_change_password:
        raise PermissionDenied("Remplacez d'abord votre mot de passe provisoire.")
    return request.user


class ExportAccountView(APIView):
    """Droit d'accès : tout ce que NUNYA KIDS enregistre sur la personne et sur les profils qu'elle a créés."""

    def get(self, request):
        user, ctx = _family_account(request), {"request": request}
        own = Q(child__isnull=True) | ~Q(child__parent=user)
        convs = user.conversations.filter(own)
        log_access(user, "export", "account")
        return Response({
            "export_date": timezone.now().isoformat(),
            "compte": {**UserSerializer(user).data, "inscription": user.date_joined, "derniere_utilisation": user.last_seen_at,
                       "accord": {"version": user.terms_version, "date": user.terms_at}},
            "appareils": [{"appareil": d.device, "derniere_utilisation": d.last_used_at} for d in user.device_sessions.all()],
            "profils": [export_child(c, request) for c in user.children.all()],
            "profils_suivis_avec_l_autre_parent": [c.code for c in user.shared_children.all()],
            "dons_de_voix": [{"langue": g.get_language_display(), "phrase": g.key, "texte": g.text, "etat": g.get_status_display(),
                              "accord_entrainement_ia": g.consent_training, "date": g.created_at}
                             for g in user.voice_gifts.defer("audio")],
            "avis_etablissements": [{"etablissement": r.structure.name, "note": r.rating, "avis": r.comment,
                                     "masque_par_l_administration": r.hidden, "date": r.updated_at}
                                    for r in user.structure_reviews.select_related("structure")],
            "autres_demandes": ServiceRequestSerializer(user.service_requests.filter(own), many=True, context=ctx).data,
            "autres_conversations": _conversations(convs, ctx),
            "activite": [{"date": x.created_at, "action": f"{x.action_label} : {x.resource_label}"}
                         for x in user.access_logs.all()],
        })


class DeleteAccountView(APIView):
    def post(self, request):
        user = _family_account(request)
        confirm_password(request, "password")
        erase_account(user)
        return Response(status=204)


class TermsView(APIView):
    """Accord de la famille, ou engagement écrit de confidentialité du professionnel (article 51 de la loi)."""

    def post(self, request):
        user = request.user
        user.terms_version, user.terms_at = settings.PRIVACY_VERSION, timezone.now()
        user.save(update_fields=["terms_version", "terms_at"])
        log_access(user, "terms", "account")
        return Response(UserSerializer(user).data)


class PrivacyInfoView(APIView):
    """Responsable du traitement, à afficher avant toute inscription (article 35)."""
    authentication_classes = []
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        return Response({"controller": settings.PRIVACY_CONTROLLER, "contact": settings.PRIVACY_CONTACT,
                         "hosting": settings.PRIVACY_HOSTING, "version": settings.PRIVACY_VERSION})


@register(deploy=True)
def check_controller(app_configs, **kwargs):
    missing = [n for n in ("PRIVACY_CONTROLLER", "PRIVACY_CONTACT", "PRIVACY_HOSTING") if not getattr(settings, n)]
    return [Warning(f"À renseigner avant d'ouvrir le site aux familles : {', '.join(missing)}.", id="core.W001")] if missing else []


# --------------------------------------------------------------------------- durées de conservation
def _expired_children(today):
    """Parcours terminé, ou grossesse restée sans suite. Un suivi arrêté n'est pas concerné : il s'efface sans message."""
    return Child.objects.filter(closed_at__isnull=True).filter(
        Q(stage=Child.Stage.NE, birth_date__lte=add_years(today, -CHILD_YEARS))
        | Q(stage=Child.Stage.GROSSESSE, expected_date__lte=today - PREGNANCY))


def _inactive_accounts(now):
    """Une famille suivie par un service (rendez-vous récent) ou qui utilise l'USSD n'est pas inactive."""
    recent = JourneyStep.objects.filter(Q(updated_at__gte=now - INACTIVE) | Q(date__gte=now.date() - INACTIVE))
    return (User.objects.filter(role=Role.PARENT, is_staff=False)
            .annotate(seen=Coalesce("last_seen_at", "last_login", "date_joined")).filter(seen__lt=now - INACTIVE)
            .exclude(pk__in=recent.values("child__parent")).exclude(pk__in=recent.exclude(child__second_parent=None)
                                                                    .values("child__second_parent")))


def _warn(user, now) -> bool:
    if not (user.phone_verified_at and sms.available()):
        return True  # aucun moyen de joindre la personne : la durée lui a été annoncée à l'inscription
    try:
        sms.send(user.phone, "NUNYA KIDS : compte inutilisé depuis 2 ans. Il sera effacé dans 30 jours. "
                             "Pour le garder, connectez-vous.")
        return True
    except sms.SmsUnavailable:
        return user.seen < now - INACTIVE - 2 * NOTICE  # numéro perdu : on n'essaie pas sans fin


def purge(now=None, dry_run=False) -> dict:
    """Passe quotidienne. `dry_run` compte sans rien effacer ni prévenir personne."""
    now = now or timezone.now()
    today = timezone.localdate(now)
    deadline = now - NOTICE
    expired, inactive = _expired_children(today), _inactive_accounts(now)
    closed = Child.objects.filter(closed_at__lt=now - CLOSED)
    simple = {
        "consultations du journal": AccessLog.objects.filter(created_at__lt=now - LOGS),
        "actions de synchronisation": ProcessedAction.objects.filter(created_at__lt=now - ACTIONS),
        "connexions expirées": DeviceSession.objects.filter(expires_at__lt=now),
        "codes SMS": OneTimeCode.objects.filter(created_at__lt=now - timedelta(days=2)),
    }
    contacts = CommunityTask.objects.exclude(contact="").filter(due_date__lt=today - TASK_CONTACT)
    result = {
        "profils au terme du parcours": expired.filter(deletion_notice_at__lte=deadline).count(),
        "suivis arrêtés": closed.count(),
        "comptes inactifs": inactive.filter(deletion_notice_at__lte=deadline).count(),
        "familles prévenues": expired.filter(deletion_notice_at=None).count() + inactive.filter(deletion_notice_at=None).count(),
        "numéros à rappeler": contacts.count(), **{k: qs.count() for k, qs in simple.items()},
    }
    if dry_run:
        return result
    # Profil corrigé ou naissance déclarée entre-temps : l'effacement annoncé n'a plus lieu.
    Child.objects.exclude(deletion_notice_at=None).exclude(pk__in=expired.values("pk")).update(deletion_notice_at=None)
    for child in [*expired.filter(deletion_notice_at__lte=deadline), *closed]:
        erase_child(child)
    for user in inactive.filter(deletion_notice_at__lte=deadline):
        erase_account(user)
    for child in expired.filter(deletion_notice_at=None):
        remind(child, "Un de vos profils sera effacé dans 30 jours : consultez NUNYA KIDS.")
        Child.objects.filter(pk=child.pk).update(deletion_notice_at=now)
    for user in inactive.filter(deletion_notice_at=None):
        if _warn(user, now):
            User.objects.filter(pk=user.pk).update(deletion_notice_at=now)
    contacts.update(contact="")
    for qs in simple.values():
        qs.delete()
    return result
