"""Service USSD : les familles sans smartphone consultent l'essentiel depuis n'importe quel téléphone.

Les réponses sont discrètes : ni prénom, ni motif de rendez-vous (un téléphone se prête et s'affiche).
La passerelle de l'opérateur appelle POST /api/ussd/<secret>/ avec phoneNumber et text (choix séparés par « * »),
et reçoit « CON … » (la session continue) ou « END … » (elle se termine), le format le plus répandu chez les agrégateurs.
"""
from datetime import date

from django.conf import settings
from django.db.models import Count, Q
from django.http import Http404, HttpResponse
from django.utils.crypto import constant_time_compare
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_POST

from .family import births_of, children_of, private_step, steps_of
from .models import BirthRecord, CommunityTask, JourneyStep, Role, User
from .services import log_access
from .sessions import mark_seen
from .sms import normalize_phone, to_gsm

MENU = ("NUNYA KIDS\n1. Mon prochain rendez-vous\n2. Acte de naissance\n"
        "3. Être rappelé par un agent communautaire\n0. Quitter")
MENU_UNKNOWN = ("NUNYA KIDS\nCe numéro n'est relié à aucune famille.\n"
                "3. Être rappelé par un agent communautaire\n0. Quitter")
CALLBACK_TASK = "Rappeler la famille (demande faite par USSD)"


def _day(d):
    return d.strftime("%d/%m")


def next_appointments(user) -> str:
    S = JourneyStep.Status
    steps = (steps_of(user).filter(date__gte=date.today(), status__in=[S.UPCOMING, S.CONFIRMED])
             .order_by("date", "time")[:3])
    # Le téléphone peut être partagé : le lieu d'un rendez-vous social ou de protection n'est jamais affiché.
    hidden = set(steps_of(user).filter(private_step()).values_list("pk", flat=True))
    lines = [f"- le {_day(s.date)}{s.time.strftime(' à %H:%M') if s.time else ''}"
             f"{', ' + s.place[:40] if s.place and s.pk not in hidden else ''}" for s in steps]
    return "Vos rendez-vous :\n" + "\n".join(lines) if lines else (
        "Aucun rendez-vous fixé. Le centre de santé vous donnera la date.")


def birth_status(user) -> str:
    lines = []
    for rec in births_of(user).exclude(status=BirthRecord.Status.CLOSED)[:3]:
        extra = f" Demandé : {rec.missing_info[:80]}" if rec.status == BirthRecord.Status.INCOMPLETE else ""
        lines.append(f"{rec.reference} : {rec.get_status_display()}.{extra}")
    return ("\n".join(lines) or "Aucun dossier de naissance en cours.") + "\nCe suivi n'est pas un acte officiel."


def ask_callback(user, phone="") -> str:
    """Une seule demande ouverte par famille ; elle va à l'agent qui a le moins de tâches en cours."""
    child = children_of(user).first() if user else None
    label = f"F-{child.code}" if child else "Nouvelle famille"
    open_tasks = CommunityTask.objects.filter(task=CALLBACK_TASK, family_label=label, contact=phone).exclude(
        status=CommunityTask.Status.DONE)
    if not open_tasks.exists():
        agent = (User.objects.filter(role=Role.AGENT, is_active=True)
                 .annotate(todo=Count("tasks", filter=~Q(tasks__status=CommunityTask.Status.DONE)))
                 .order_by("todo", "id").first())
        if not agent:
            return "Aucun agent n'est disponible pour le moment. Adressez-vous à votre centre de santé."
        CommunityTask.objects.create(agent=agent, family_label=label, task=CALLBACK_TASK, place="À convenir au téléphone",
                                     kind="RAPPEL", due_date=date.today(), contact=phone)
    return "Demande enregistrée : un agent communautaire vous rappellera. Merci."


def reply(user, choice: str, phone="") -> tuple[str, bool]:
    """Texte à afficher, et fin de session ou non. `user` vaut None pour un numéro inconnu."""
    menu = MENU if user else MENU_UNKNOWN
    if choice == "":
        return menu, False
    if choice == "0":
        return "Au revoir. NUNYA KIDS.", True
    if choice == "3":
        text = ask_callback(user, phone)
    elif user and choice == "1":
        text = next_appointments(user)
    elif user and choice == "2":
        text = birth_status(user)
    else:
        return "Choix inconnu.\n" + menu, False
    if user:
        mark_seen(user)
        log_access(user, "ussd", "ussd", choice)
    return text, True


@csrf_exempt
@require_POST
def gateway(request, secret):
    """Appelée par la passerelle de l'opérateur. Fermée tant que USSD_SECRET n'est pas défini."""
    if not settings.USSD_SECRET or not constant_time_compare(secret, settings.USSD_SECRET):
        raise Http404
    phone = normalize_phone(request.POST.get("phoneNumber"))
    if not phone:
        return HttpResponse("END Numero non reconnu.", content_type="text/plain; charset=utf-8")
    user = User.objects.filter(role=Role.PARENT, is_active=True, phone=phone, phone_verified_at__isnull=False).first()
    choice = request.POST.get("text", "").strip().split("*")[-1]
    text, end = reply(user, choice, phone)
    return HttpResponse(("END " if end else "CON ") + to_gsm(text), content_type="text/plain; charset=utf-8")
