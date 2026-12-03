"""Indicateurs d'impact (administration) et simulation SMS/USSD pour les familles sans smartphone.

Tout est calculé à partir des données de l'application : en démonstration, ce sont des données FICTIVES,
pas des résultats réels. Aucune donnée nominative n'est renvoyée par les indicateurs.
"""
import re
from datetime import date, timedelta

from django.db.models import Q
from django.utils import timezone
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import (BirthRecord, Child, CommunityTask, JourneyStep, Referral, Reminder, Role, ServiceRequest, User)
from .services import log_access

USSD_CODE = "*123#"
USSD_MENU = ("[DÉMO] NUNYA KIDS\n1. Mon prochain rendez-vous\n2. Acte de naissance\n"
             "3. Être rappelé par un agent communautaire\n0. Quitter")


def _pct(part, total):
    return round(100 * part / total) if total else None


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
            "donnees_fictives": True,
            "note": "Données de démonstration, pas des résultats réels. Indicateurs calculés par l'application.",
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


def _fmt(d):
    return d.strftime("%d/%m") if d else "date à fixer"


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
        children = list(u.children.all())
        today = date.today()
        S = JourneyStep.Status
        if choice == "":
            return Response({"text": USSD_MENU, "end": False, "sms_preview": self._sms(u)})
        if choice == "0":
            return Response({"text": "[DÉMO] Au revoir. NUNYA KIDS.", "end": True})
        if choice == "1":
            lines = []
            for c in children:
                nxt = c.steps.filter(date__gte=today, status__in=[S.UPCOMING, S.CONFIRMED]).order_by("date", "time").first()
                if nxt:
                    hour = f" à {nxt.time.strftime('%H:%M')}" if nxt.time else ""
                    lines.append(f"{c.display_name} : {nxt.title[:40]}, le {_fmt(nxt.date)}{hour}, {nxt.place[:40]}.")
                else:
                    lines.append(f"{c.display_name} : aucun rendez-vous fixé. Le centre de santé vous donnera la date.")
            text = "[DÉMO] " + (" ".join(lines) if lines else "Aucun profil enregistré.")
        elif choice == "2":
            lines = []
            for c in children:
                rec = getattr(c, "birth_record", None)
                if rec:
                    extra = f" Demandé : {rec.missing_info[:80]}" if rec.status == BirthRecord.Status.INCOMPLETE else ""
                    lines.append(f"{c.display_name} : {rec.get_status_display()}.{extra}")
            text = "[DÉMO] " + (" ".join(lines) if lines else "Aucun dossier de naissance en cours.")
            text += " Ce suivi n'est pas un acte officiel."
        elif choice == "3":
            agent = User.objects.filter(role=Role.AGENT, is_active=True).order_by("id").first()
            if agent:
                code = children[0].code if children else "000"
                CommunityTask.objects.get_or_create(
                    agent=agent, family_label=f"F-{code}", task="Rappeler la famille (demande faite par USSD)",
                    status=CommunityTask.Status.TODO, defaults={"place": "Selon la famille (démo)", "kind": "RAPPEL",
                                                               "due_date": today})
            text = "[DÉMO] Demande enregistrée : un agent communautaire vous rappellera. Merci."
        else:
            return Response({"text": "[DÉMO] Choix inconnu.\n" + USSD_MENU, "end": False})
        log_access(u, "ussd", "ussd", choice)
        return Response({"text": text, "end": True})

    @staticmethod
    def _sms(u):
        rem = Reminder.objects.filter(child__parent=u, step__isnull=False, is_read=False).order_by("remind_on").first()
        return f"[DÉMO] {rem.message}" if rem else None

