"""Indicateurs d'impact (administration) et simulation SMS/USSD pour les familles sans smartphone.

Tout est calculé à partir des données de l'application : en démonstration, ce sont des données FICTIVES,
pas des résultats réels. Aucune donnée nominative n'est renvoyée par les indicateurs.
"""
import re
from datetime import date, timedelta

from django.conf import settings
from django.db.models import Q
from django.utils import timezone
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from .family import reminders_of
from .models import (BirthRecord, Category, Child, CommunityTask, JourneyStep, Referral, Reminder, Role, ServiceRequest,
                     Structure, User)
from .sms import normalize_phone
from .ussd import reply

USSD_CODE = "*123#"


def _pct(part, total):
    return round(100 * part / total) if total else None


K = Structure.Kind
# Les 5 dimensions de la petite enfance (même correspondance : frontend/src/app/shared/dimensions.ts).
# Une étape compte pour une dimension par sa catégorie ; une orientation, par le type de la structure qui la reçoit.
DIMENSIONS = [
    ("SANTE", "Santé", {Category.CONSULTATION, Category.VACCINATION, Category.PRENATAL, Category.NAISSANCE},
     {K.SANTE, K.MATERNITE}),
    ("NUTRITION", "Nutrition", {Category.NUTRITION}, {K.NUTRITION}),
    ("PRESCOLAIRE", "Éducation préscolaire", {Category.PRESCOLAIRE}, {K.PRESCOLAIRE, K.CRECHE}),
    ("PROTECTION", "Protection", {Category.ETAT_CIVIL, Category.SOCIAL}, {K.SOCIAL, K.MAIRIE}),
    ("EVEIL", "Éveil", {Category.EVEIL}, {K.EVEIL}),
]


def dimension_of(step):
    """Code de la dimension d'une étape du parcours, ou None (profil, orientation vers un relais…)."""
    kind = step.referral.to_structure.kind if step.referral_id else None
    for code, _label, categories, kinds in DIMENSIONS:
        if step.category in categories or kind in kinds:
            return code
    return None


def _dimensions(children):
    """Couverture des 5 dimensions : étapes prévues ou faites, et part des profils concernés (aucune donnée nominative)."""
    stats = {code: {"etapes": 0, "faites": 0, "enfants": set()} for code, *_ in DIMENSIONS}
    steps = JourneyStep.objects.exclude(status=JourneyStep.Status.CANCELLED).select_related("referral__to_structure")
    for s in steps:
        code = dimension_of(s)
        if code:
            stats[code]["etapes"] += 1
            stats[code]["faites"] += s.status == JourneyStep.Status.DONE
            stats[code]["enfants"].add(s.child_id)
    total = children.count()
    return [{"code": code, "label": label, "etapes": stats[code]["etapes"], "faites": stats[code]["faites"],
             "profils_concernes_pct": _pct(len(stats[code]["enfants"]), total)} for code, label, *_ in DIMENSIONS]


class ImpactView(APIView):
    """Indicateurs agrégés pour l'administration (aucune donnée nominative)."""

    def get(self, request):
        if request.user.role != Role.ADMIN:
            raise PermissionDenied("Réservé à l'administration.")
        today = date.today()
        S = JourneyStep.Status
        pro_steps = JourneyStep.objects.filter(confirmed_by_professional=True, referral__isnull=True, date__lt=today)
        past = pro_steps.exclude(status__in=[S.CANCELLED, S.LATER, S.TO_PLAN])
        honored = past.filter(status=S.DONE).count()
        regularized = past.filter(Q(note__icontains="confirmé par la famille") | Q(status__in=[S.NOT_DONE, S.POSTPONED])).count()
        refs = Referral.objects.all()
        confirmed = refs.filter(status__in=[Referral.Status.CONFIRMED, Referral.Status.CLOSED])
        delays = [(r.confirmed_at - r.created_at).total_seconds() / 86400 for r in confirmed if r.confirmed_at]
        births = BirthRecord.objects.all()
        B = BirthRecord.Status
        tasks = CommunityTask.objects.all()
        relay = tasks.filter(kind="RAPPEL")
        children = Child.objects.all()
        data = {
            "donnees_fictives": settings.DEMO_DATA,
            "note": ("Données de démonstration, pas des résultats réels. " if settings.DEMO_DATA else "")
            + "Indicateurs calculés par l'application.",
            "generated_at": timezone.now().isoformat(),
            "profils": {
                "grossesses_suivies": children.filter(stage=Child.Stage.GROSSESSE).count(),
                "enfants_suivis": children.filter(stage=Child.Stage.NE).count(),
                "consentement_partage_pct": _pct(children.filter(consent_sharing=True).count(), children.count()),
            },
            "rendez_vous": {
                "passes_fixes_par_un_professionnel": past.count(),
                "honores": honored,
                "taux_honores_pct": _pct(honored, past.count()),
                "a_regulariser": sum(1 for x in pro_steps if x.needs_regularization),
                "regularises_par_la_famille": regularized,
                "rappels_envoyes": Reminder.objects.filter(step__isnull=False).count(),
                "rappels_par_sms": Reminder.objects.filter(step__isnull=False, channel=Reminder.Channel.SMS).count(),
            },
            "orientations": {
                "creees": refs.count(),
                "confirmees": confirmed.count(),
                "taux_confirmation_pct": _pct(confirmed.count(), refs.count()),
                "delai_moyen_jours": round(sum(delays) / len(delays), 1) if delays else None,
                "en_attente_plus_de_3_jours": refs.filter(status=Referral.Status.CREATED,
                                                          created_at__date__lte=today - timedelta(days=3)).count(),
            },
            "naissances": {
                "declarees": births.count(),
                "transmises_a_la_mairie": births.exclude(status=B.REGISTERED).count(),
                "confirmees_par_la_mairie": births.filter(status__in=[B.CONFIRMED, B.CLOSED]).count(),
                "en_attente_de_la_famille": births.filter(status=B.INCOMPLETE).count(),
            },
            "inclusion": {
                "taches_agents_ouvertes": tasks.exclude(status=CommunityTask.Status.DONE).count(),
                "rappels_relayes_familles_sans_smartphone": relay.count(),
                "rappels_relayes_termines": relay.filter(status=CommunityTask.Status.DONE).count(),
                "demandes_des_familles": ServiceRequest.objects.count(),
                "parents_langue_locale": User.objects.filter(role=Role.PARENT, preferred_language__in=["EWE", "KBP"]).count(),
            },
            "dimensions": _dimensions(children),
        }
        return Response(data)


def _parse_ussd(raw: str) -> str:
    """« *123# » → menu, « *123*1# » ou « 1 » → choix 1."""
    s = re.sub(r"\s+", "", raw or "")
    if s in ("", USSD_CODE):
        return ""
    m = re.fullmatch(r"\*123\*(\d)#", s) or re.fullmatch(r"(\d)", s)
    if not m:
        raise ValidationError({"input": "Code inconnu. Composez *123#."})
    return m.group(1)


class UssdSimulateView(APIView):
    """Simulation du service USSD (*123#) : aucun opérateur téléphonique n'est connecté.

    Un parent ne peut interroger que son propre numéro : le service répond à partir de ses données."""

    def post(self, request):
        u = request.user
        if u.role != Role.PARENT:
            raise PermissionDenied("La simulation USSD concerne les familles.")
        phone = re.sub(r"\D", "", str(request.data.get("phone") or u.phone or ""))
        if phone and phone != re.sub(r"\D", "", u.phone or ""):
            raise PermissionDenied("Vous ne pouvez consulter que votre propre numéro.")
        choice = _parse_ussd(str(request.data.get("input", "")))
        text, end = reply(u, choice, normalize_phone(u.phone) or "")
        out = {"text": "[DÉMO] " + text, "end": end}
        return Response({**out, "sms_preview": self._sms(u)} if choice == "" else out)

    @staticmethod
    def _sms(u):
        rem = reminders_of(u).filter(step__isnull=False, is_read=False).order_by("remind_on").first()
        return f"[DÉMO] {rem.message}" if rem else None

