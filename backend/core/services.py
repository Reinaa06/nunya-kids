"""Logique métier partagée (parcours par défaut, orientations, journal)."""
from datetime import date, timedelta

from django.db import IntegrityError, transaction
from django.db.models import Q
from django.utils import timezone

from .models import (AccessLog, BirthRecord, Category, Child, Conversation, JourneyStep, Message, Referral, Reminder,
                     ServiceRequest, Structure)


def log_access(user, action, resource, object_ref=""):
    if user and user.is_authenticated:
        AccessLog.objects.create(user=user, action=action, resource=resource, object_ref=str(object_ref)[:40])


def create_numbered(model, **fields):
    """Crée un objet avec sa référence (ORI-, NAI-, DEM-). Si deux demandes arrivent au même instant et visent
    la même référence, la seconde prend la suivante au lieu d'échouer."""
    for attempt in range(5):
        try:
            with transaction.atomic():
                return model.objects.create(reference=model.next_reference(), **fields)
        except IntegrityError:
            if attempt == 4:
                raise


def add_years(d: date, years: int) -> date:
    try:
        return d.replace(year=d.year + years)
    except ValueError:  # 29 février
        return d.replace(year=d.year + years, day=28)


def jour_ouvre(d, today=None):
    """Évite les dimanches : une date passée recule au samedi, une date à venir avance au lundi."""
    if d is None or d.weekday() != 6:
        return d
    today = today or date.today()
    return d - timedelta(days=1) if d < today else d + timedelta(days=1)


def build_pregnancy_journey(child: Child, created_by=None):
    """Étapes de la grossesse. Les rendez-vous prénatals sont fixés par la sage-femme ou le centre de santé
    selon les recommandations officielles : aucune date médicale n'est générée ici."""
    S = JourneyStep.Status
    JourneyStep.objects.bulk_create([
        JourneyStep(child=child, title="Grossesse déclarée", category=Category.PROFIL, status=S.DONE, date=date.today(),
                    note="Profil créé par la maman, consentement enregistré", created_by=created_by),
        JourneyStep(child=child, title="Consultation prénatale", category=Category.PRENATAL, status=S.TO_PLAN,
                    note="Date fixée par la sage-femme ou le centre de santé", created_by=created_by),
        JourneyStep(child=child, title="Préparation de la naissance", category=Category.PRENATAL, status=S.TO_PLAN,
                    note="Lieu d'accouchement et documents à prévoir, avec la sage-femme", created_by=created_by),
        JourneyStep(child=child, title="Naissance prévue", category=Category.NAISSANCE, status=S.LATER,
                    date=child.expected_date, note="Date estimée déclarée par la maman", created_by=created_by),
        JourneyStep(child=child, title="Enregistrement de la naissance à la mairie", category=Category.ETAT_CIVIL,
                    status=S.LATER, note="Préparé avec le centre de santé après la naissance", created_by=created_by),
    ])


def _milestone(child, title, years, note_later, note_now, created_by):
    """Étape d'âge (préscolaire, primaire) : datée si elle est à venir, « à planifier » si l'âge est déjà atteint."""
    when = jour_ouvre(add_years(child.birth_date, years))
    if when <= date.today():
        return JourneyStep(child=child, title=title, category=Category.PRESCOLAIRE, status=JourneyStep.Status.TO_PLAN,
                           note=note_now, created_by=created_by)
    return JourneyStep(child=child, title=title, category=Category.PRESCOLAIRE, status=JourneyStep.Status.LATER,
                       date=when, note=note_later, created_by=created_by)


def build_default_journey(child: Child, created_by=None, after_birth=False):
    """Étapes de départ. Aucune date médicale n'est inventée : les rendez-vous
    sont « à planifier » jusqu'à ce qu'un professionnel les fixe ou les confirme."""
    if child.is_pregnancy:
        return build_pregnancy_journey(child, created_by)
    # Après une grossesse suivie, l'étape « Naissance » existe déjà : elle n'est pas dupliquée.
    has_birth_step = after_birth and child.steps.filter(category=Category.NAISSANCE).exists()
    first = None if has_birth_step else (JourneyStep(child=child, title="Naissance", category=Category.NAISSANCE, status=JourneyStep.Status.DONE,
                         date=child.birth_date, note="Profil de l'enfant relié au suivi de grossesse", created_by=created_by)
             if after_birth else
             JourneyStep(child=child, title="Profil créé", category=Category.PROFIL,
                         status=JourneyStep.Status.DONE, date=date.today(),
                         note="Profil minimal, consentement enregistré par le parent", created_by=created_by))
    steps = [
        JourneyStep(child=child, title="Consultation de suivi", category=Category.CONSULTATION,
                    status=JourneyStep.Status.TO_PLAN,
                    note="Date à fixer avec le centre de santé", created_by=created_by),
        JourneyStep(child=child, title="Vaccination selon le calendrier officiel", category=Category.VACCINATION,
                    status=JourneyStep.Status.TO_PLAN,
                    note="Le centre de santé indique la prochaine date", created_by=created_by),
        JourneyStep(child=child, title="Activité d'éveil à la maison", category=Category.EVEIL,
                    status=JourneyStep.Status.TO_PLAN,
                    note="Idées dans la bibliothèque de conseils", created_by=created_by),
        _milestone(child, "Entrée au préscolaire", 3, "Étape à anticiper avec la famille",
                   "À organiser avec une structure préscolaire", created_by),
        _milestone(child, "Préparer l'entrée au primaire", 5, "Inscription à l'école primaire, vers 6 ans",
                   "Inscription à l'école primaire à préparer avec la famille", created_by),
    ]
    JourneyStep.objects.bulk_create(([first] if first else []) + steps)


def reminder_channel(child: Child, to=None):
    people = [to] if to else [child.parent, child.second_parent]
    return Reminder.Channel.SMS if any(p and p.sms_reminders for p in people) else Reminder.Channel.APP


def schedule_reminder(step: JourneyStep, channel=None):
    """Rappel la veille, message discret (ne révèle ni l'enfant ni le motif)."""
    if not step.date:
        return None
    return Reminder.objects.create(
        child=step.child, step=step, remind_on=step.date - timedelta(days=1),
        channel=channel or reminder_channel(step.child),
        message="Rappel NUNYA KIDS : un rendez-vous est prévu demain. Ouvrez l'application pour les détails.",
    )


def close_reminders(reminders):
    """Le rendez-vous n'a plus lieu à cette date : un rappel pas encore parti est supprimé, un rappel parti est lu."""
    reminders.filter(remind_on__gt=date.today()).delete()
    reminders.filter(is_read=False).update(is_read=True, updated_at=timezone.now())


def sync_reminders(step: JourneyStep, create=True):
    """Aligne les rappels d'un rendez-vous sur sa date et son statut (déplacé, annulé, réalisé…)."""
    S = JourneyStep.Status
    if step.status not in (S.UPCOMING, S.CONFIRMED) or not step.date or step.date <= date.today():
        return close_reminders(step.reminders.all())
    if step.reminders.exists():
        on = step.date - timedelta(days=1)
        step.reminders.exclude(remind_on=on).update(remind_on=on, is_read=False, updated_at=timezone.now())
    elif create:
        schedule_reminder(step)


@transaction.atomic
def create_referral(*, child: Child, from_structure, to_structure, reason: str, user) -> Referral:
    referral = create_numbered(
        Referral, child=child, from_structure=from_structure,
        to_structure=to_structure, reason=reason, created_by=user, consent_recorded=True,
    )
    JourneyStep.objects.create(
        child=child, title=f"Orientation vers {to_structure.name}"[:120], category=Category.ORIENTATION,
        status=JourneyStep.Status.UPCOMING, place=to_structure.name,
        note="Fiche minimale partagée avec votre accord", confirmed_by_professional=True,
        created_by=user, referral=referral,
    )
    Reminder.objects.create(
        child=child, remind_on=date.today(), channel=Reminder.Channel.APP,
        # Une orientation vers la protection n'est annoncée qu'à la personne qui a créé le profil.
        recipient=child.parent if Structure.Kind.SOCIAL in (from_structure.kind, to_structure.kind) else None,
        message="Nouvelle orientation disponible dans NUNYA KIDS : consultez où vous rendre.",
    )
    log_access(user, "create", "referral", referral.reference)
    return referral


TRANSITIONS = {
    "receive": (Referral.Status.CREATED, Referral.Status.RECEIVED, "received_at"),
    "confirm": (Referral.Status.RECEIVED, Referral.Status.CONFIRMED, "confirmed_at"),
    "close": (Referral.Status.CONFIRMED, Referral.Status.CLOSED, "closed_at"),
}


@transaction.atomic
def advance_referral(referral: Referral, action: str, user) -> Referral:
    expected, new_status, stamp = TRANSITIONS[action]
    if action == "confirm" and referral.status == Referral.Status.CREATED:
        # Le service peut confirmer directement l'accueil : on enregistre aussi la réception.
        referral.received_at = timezone.now()
    elif referral.status != expected:
        raise ValueError(f"Transition impossible depuis le statut {referral.get_status_display()}")
    referral.status = new_status
    setattr(referral, stamp, timezone.now())
    referral.save()
    if action == "confirm":
        notify_family(parent=referral.child.parent, structure=referral.to_structure, child=referral.child,
                      subject="Prise en charge de votre orientation",
                      body=f"Votre orientation {referral.reference} est prise en charge par {taker(user)}.")
        remind(referral.child, "Une de vos démarches est prise en charge : consultez NUNYA KIDS.", to=referral.child.parent)
    step = getattr(referral, "step", None)
    if step and new_status in (Referral.Status.CONFIRMED, Referral.Status.CLOSED):
        step.status = JourneyStep.Status.DONE
        step.date = step.date or date.today()
        step.note = "Prise en charge confirmée par le service destinataire"
        step.save()
    log_access(user, action, "referral", referral.reference)
    return referral


JOURNEY_TEMPLATE = [
    {"n": 1, "title": "Grossesse", "desc": "Suivi et informations utiles aux futurs parents",
     "period": "Avant la naissance", "actors": "Parents · centre de santé", "min": -9, "max": 0},
    {"n": 2, "title": "Naissance et premiers jours", "desc": "Rendez-vous et conseils selon le calendrier officiel",
     "period": "0 – 1 mois", "actors": "Parents · centre de santé", "min": 0, "max": 1},
    {"n": 3, "title": "Première et deuxième années",
     "desc": "Consultations, vaccinations selon le calendrier officiel, nutrition, éveil",
     "period": "1 mois – 2 ans", "actors": "Parents · santé · agents communautaires", "min": 1, "max": 24},
    {"n": 4, "title": "Éveil et stimulation", "desc": "Activités d'éveil à la maison ou dans une structure",
     "period": "2 – 3 ans", "actors": "Parents · structures préscolaires", "min": 24, "max": 36},
    {"n": 5, "title": "Préscolaire",
     "desc": "Orientation et prise en charge confirmée par la structure",
     "period": "3 – 5 ans", "actors": "Parents · préscolaire · services sociaux", "min": 36, "max": 60},
    {"n": 6, "title": "Préparation à l'entrée au primaire",
     "desc": "Inscription à l'école primaire et passage de relais avec la structure préscolaire",
     "period": "5 – 6 ans", "actors": "Parents · préscolaire · école", "min": 60, "max": 72},
]


# --------------------------------------------------------------------------- historique
def add_history(obj, status, user=None, note="", at=None):
    obj.history = list(obj.history or []) + [{
        "status": status, "at": (at or timezone.now()).isoformat(),
        "by": (user.display_name or user.username) if user else "", "note": note[:240],
    }]


def taker(user) -> str:
    """« Nom (structure) » de la personne qui prend une demande en charge."""
    name = user.display_name or user.username
    return f"{name}, {user.structure.name}" if user.structure and user.structure.name not in name else name


def notify_family(*, parent, structure, child, subject, body):
    """Message d'information dans la messagerie privée de la famille. Les détails (nom, structure) restent dans
    l'application : le rappel qui l'accompagne, parfois envoyé par SMS, ne contient jamais ces informations."""
    conv = (Conversation.objects.filter(parent=parent, structure=structure, child=child).order_by("-updated_at").first()
            or Conversation.objects.create(parent=parent, structure=structure, child=child, subject=subject[:120]))
    Message.objects.create(conversation=conv, sender=None, from_family=False, kind=Message.Kind.SYSTEM, body=body[:1000])
    conv.updated_at = timezone.now()
    conv.save(update_fields=["updated_at"])
    return conv


def remind(child, message, step=None, on=None, to=None):
    """Rappel ou notification discrète : jamais de donnée sensible dans le texte. `to` : une seule personne."""
    return Reminder.objects.create(child=child, step=step, remind_on=on or date.today(), recipient=to,
                                   channel=reminder_channel(child, to), message=message)


def sync_channels(user):
    """La famille active ou coupe les SMS : les rappels déjà programmés suivent son choix."""
    for child in Child.objects.filter(Q(parent=user) | Q(second_parent=user)).select_related("parent", "second_parent"):
        child.reminders.filter(step__isnull=False, remind_on__gte=date.today(), is_read=False).update(
            channel=reminder_channel(child), updated_at=timezone.now())


# --------------------------------------------------------------------------- arrêt et reprise d'un suivi
@transaction.atomic
def close_followup(child: Child):
    """Grossesse interrompue, décès, départ… : les rendez-vous sont annulés et plus aucun rappel ne part.
    Aucune raison n'est demandée. Les orientations et les demandes en cours ne sont pas touchées."""
    S = JourneyStep.Status
    steps = list(child.steps.filter(status__in=[S.TO_PLAN, S.UPCOMING, S.CONFIRMED, S.LATER, S.POSTPONED],
                                    referral__isnull=True))
    child.closed_steps = {str(x.pk): [x.status, x.note] for x in steps}
    child.closed_at = timezone.now()
    child.save(update_fields=["closed_at", "closed_steps"])
    child.steps.filter(pk__in=[x.pk for x in steps]).update(status=S.CANCELLED, note="Suivi arrêté par la famille",
                                                            updated_at=timezone.now())
    close_reminders(child.reminders.all())


@transaction.atomic
def reopen_followup(child: Child):
    """Reprise après une erreur : les étapes reviennent ; un rendez-vous de professionnel est à fixer de nouveau."""
    S = JourneyStep.Status
    for step in child.steps.filter(pk__in=list(child.closed_steps), status=S.CANCELLED):
        step.status, step.note = child.closed_steps[str(step.pk)]
        if step.confirmed_by_professional and step.date:
            step.status, step.date, step.time, step.note = S.TO_PLAN, None, None, "À fixer de nouveau avec la structure"
        step.save()
        sync_reminders(step)
    child.closed_at, child.closed_steps = None, {}
    child.save(update_fields=["closed_at", "closed_steps"])


# --------------------------------------------------------------------------- naissance et état civil
# Écart accepté entre la date indiquée par la famille et celle du centre de santé (erreur de saisie de quelques jours).
BIRTH_DATE_TOLERANCE_DAYS = 7


def add_twin(child: Child, first_name: str, user) -> Child:
    """Jumeaux, triplés : chaque bébé a son profil, son parcours et son dossier d'état civil."""
    twin = Child.objects.create(
        parent=child.parent, second_parent=child.second_parent, code=Child.new_code(), stage=Child.Stage.NE,
        first_name=first_name, birth_date=child.birth_date, consent_sharing=child.consent_sharing,
        consent_date=child.consent_date)
    build_default_journey(twin, created_by=user, after_birth=True)
    JourneyStep.objects.create(child=twin, title="Enregistrement de la naissance à la mairie", category=Category.ETAT_CIVIL,
                               status=JourneyStep.Status.TO_PLAN, note="À préparer avec le centre de santé (fiche pour la mairie)",
                               created_by=user)
    return twin


@transaction.atomic
def record_birth(*, child: Child, birth_date, first_name: str, birth_place: str, user, mairie=None,
                 other_babies=()) -> BirthRecord:
    """Le centre de santé déclare la naissance : le profil de grossesse devient le profil de l'enfant
    (même dossier, parcours continu) et une fiche est préparée pour la mairie.
    Le prénom déjà choisi par la famille n'est jamais remplacé."""
    was_pregnancy = child.is_pregnancy
    if not was_pregnancy and child.birth_date and abs((child.birth_date - birth_date).days) > BIRTH_DATE_TOLERANCE_DAYS:
        raise ValueError("Cette date de naissance ne correspond pas à ce profil. Vérifiez le numéro avec la famille.")
    if other_babies and not was_pregnancy:
        raise ValueError("La famille a déjà déclaré cette naissance : enregistrez chaque bébé avec son propre numéro de profil.")
    child.stage = Child.Stage.NE
    child.birth_date = birth_date
    child.first_name = child.first_name or first_name
    place = user.structure
    if place and place.commune and not child.birth_commune:
        # Ville, quartier et commune de naissance reconnus : ceux de la structure qui déclare la naissance
        child.birth_country, child.birth_commune, child.birth_quartier = place.country, place.commune, place.area
        child.birth_ville = place.ville
    child.save()
    S = JourneyStep.Status
    if was_pregnancy:
        now = timezone.now()
        child.steps.filter(category=Category.NAISSANCE).update(title="Naissance", status=S.DONE, date=birth_date,
                                                                note="Naissance déclarée par le centre de santé",
                                                                updated_at=now)
        cancel_prenatal_steps(child)
        build_default_journey(child, created_by=user, after_birth=True)
    # Une seule étape « état civil » ouverte : celle que suit désormais le dossier transmis à la mairie
    child.steps.filter(category=Category.ETAT_CIVIL).exclude(status=S.DONE).delete()
    record = create_numbered(
        BirthRecord, child=child, health_structure=user.structure, mairie=mairie,
        birth_date=birth_date, birth_place=birth_place[:120], parent_name=str(child.parent)[:80], created_by=user,
        status=BirthRecord.Status.REGISTERED,
    )
    add_history(record, record.status, user, "Fiche créée par le centre de santé")
    record.save()
    JourneyStep.objects.create(child=child, title="Enregistrement de la naissance à la mairie", category=Category.ETAT_CIVIL,
                               status=S.UPCOMING, note="Démarche préparée par le centre de santé", priority=JourneyStep.Priority.HAUTE,
                               confirmed_by_professional=True, created_by=user, structure=mairie)
    if mairie:
        transmit_birth(record, user)
    log_access(user, "create", "birth", record.reference)
    for name in other_babies:
        record_birth(child=add_twin(child, name, user), birth_date=birth_date, first_name=name, birth_place=birth_place,
                     user=user, mairie=mairie)
    return record


def cancel_prenatal_steps(child: Child):
    """Après la naissance, les rendez-vous de grossesse restants sont clôturés et leurs rappels arrêtés."""
    S = JourneyStep.Status
    steps = child.steps.filter(category=Category.PRENATAL, status__in=[S.TO_PLAN, S.UPCOMING, S.CONFIRMED])
    close_reminders(Reminder.objects.filter(step__in=list(steps)))
    steps.update(status=S.CANCELLED, note="Clôturé à la naissance", updated_at=timezone.now())


def transmit_birth(record: BirthRecord, user, mairie=None):
    if mairie:
        record.mairie = mairie
    if not record.mairie:
        raise ValueError("Choisissez la mairie destinataire.")
    record.status = BirthRecord.Status.SENT
    add_history(record, record.status, user, f"Transmise à {record.mairie.name}")
    record.save()
    remind(record.child, "Votre démarche d'enregistrement de naissance a avancé : consultez NUNYA KIDS.")


# action mairie → (statuts de départ autorisés, nouveau statut)
BIRTH_TRANSITIONS = {
    # « Accepter le dossier » : un agent habilité le prend en charge ; il voit alors les détails, la famille voit
    # son nom et le statut « En cours de traitement ».
    "accept": ({"SENT", "RECEIVED"}, "PROCESSING"),
    "receive": ({"SENT"}, "RECEIVED"),
    "request_info": ({"SENT", "RECEIVED", "PROCESSING"}, "INCOMPLETE"),
    "process": ({"SENT", "RECEIVED", "INCOMPLETE"}, "PROCESSING"),
    "confirm": ({"RECEIVED", "PROCESSING"}, "CONFIRMED"),
    "close": ({"CONFIRMED"}, "CLOSED"),
}


@transaction.atomic
def advance_birth(record: BirthRecord, action: str, user, note=""):
    allowed, new = BIRTH_TRANSITIONS[action]
    if record.status not in allowed:
        raise ValueError(f"Action impossible depuis le statut « {record.get_status_display()} ».")
    if action == "request_info":
        if len(note.strip()) < 5:
            raise ValueError("Précisez les informations ou pièces à fournir.")
        record.missing_info = note.strip()
    if not record.handled_by_id:
        # Premier geste de la mairie sur ce dossier : la personne en devient responsable.
        record.handled_by = user
    record.status = new
    add_history(record, new, user, note or ("Dossier accepté" if action == "accept" else ""))
    record.save()
    if action == "accept":
        notify_family(parent=record.child.parent, structure=record.mairie, child=record.child,
                      subject="Enregistrement de la naissance",
                      body=f"{taker(user)} est en charge de votre dossier de naissance {record.reference}. "
                           "Statut : en cours de traitement. Ce suivi n'est pas un acte officiel d'état civil : "
                           "l'acte de naissance reste délivré par la mairie selon ses procédures.")
    elif action == "receive":
        notify_family(parent=record.child.parent, structure=record.mairie, child=record.child,
                      subject="Enregistrement de la naissance",
                      body=f"Le dossier de naissance {record.reference} est pris en charge par {taker(user)}. "
                           "Ce suivi n'est pas un acte officiel d'état civil.")
    step = record.child.steps.filter(category=Category.ETAT_CIVIL).first()
    if step:
        if new == "CONFIRMED":
            step.status, step.date, step.note = JourneyStep.Status.DONE, date.today(), "Enregistrement confirmé par la mairie"
        elif new == "INCOMPLETE":
            step.note = ("Informations demandées par la mairie : " + record.missing_info)[:200]
        step.save()
    if new in ("INCOMPLETE", "CONFIRMED"):
        remind(record.child, "Votre démarche d'enregistrement de naissance a avancé : consultez NUNYA KIDS.")
    log_access(user, action, "birth", record.reference)
    return record


def parent_completed_birth(record: BirthRecord, user, note=""):
    if record.status != BirthRecord.Status.INCOMPLETE:
        raise ValueError("Aucune information n'est demandée pour ce dossier.")
    record.status = BirthRecord.Status.PROCESSING
    add_history(record, record.status, user, "Informations fournies par la famille. " + note)
    record.save()


# --------------------------------------------------------------------------- demandes des familles
def create_request(*, parent, to_structure: Structure, kind, category, child=None, message="", contact="", step=None,
                   wants_new_appointment=False) -> ServiceRequest:
    req = create_numbered(
        ServiceRequest, kind=kind, parent=parent, child=child, to_structure=to_structure,
        step=step, category=category[:60], message=message, contact=contact, wants_new_appointment=wants_new_appointment,
    )
    add_history(req, req.status, parent, "Demande envoyée par la famille")
    req.save()
    return req


REQUEST_TRANSITIONS = {
    "receive": ({"NEW"}, "RECEIVED"),
    "progress": ({"NEW", "RECEIVED"}, "IN_PROGRESS"),
    "resolve": ({"NEW", "RECEIVED", "IN_PROGRESS"}, "RESOLVED"),
    "close": ({"RESOLVED"}, "CLOSED"),
}


def advance_request(req: ServiceRequest, action: str, user, reply=""):
    allowed, new = REQUEST_TRANSITIONS[action]
    if req.status not in allowed:
        raise ValueError(f"Action impossible depuis le statut « {req.get_status_display()} ».")
    if reply.strip():
        req.reply = reply.strip()[:400]
    taken = new in ("IN_PROGRESS", "RESOLVED") and not req.handled_by_id
    if taken:
        req.handled_by = user
    req.status = new
    add_history(req, new, user, reply)
    req.save()
    if taken:
        take_charge(req, user)
    if req.child and new in ("IN_PROGRESS", "RESOLVED"):
        remind(req.child, "Une de vos demandes est prise en charge : consultez NUNYA KIDS." if taken
               else "Une de vos demandes a avancé : consultez NUNYA KIDS.", to=req.parent)
    log_access(user, action, "request", req.reference)
    return req


def take_charge(req: ServiceRequest, user):
    """Première prise en charge d'une demande : la famille reçoit un message avec le nom de la personne.
    Pour une demande de suivi, la sage-femme devient la référente du profil et la retrouve dans sa liste."""
    body = f"Votre demande « {req.category} » ({req.reference}) est prise en charge par {taker(user)}."
    if req.kind == ServiceRequest.Kind.SUIVI and req.child:
        child = req.child
        child.midwife, child.midwife_since = user, timezone.now()
        child.followed_structure, child.followed_elsewhere = req.to_structure, ""
        child.save(update_fields=["midwife", "midwife_since", "followed_structure", "followed_elsewhere"])
        body += " Vos rendez-vous vous seront proposés dans cette conversation et ajoutés à votre agenda."
    notify_family(parent=req.parent, structure=req.to_structure, child=req.child, subject=req.category, body=body)


@transaction.atomic
def end_follow_up(child: Child, user, message="") -> None:
    """La sage-femme met fin au suivi (fin du suivi postnatal, relais après un déménagement…). La famille est
    prévenue avec le nom de la personne, et invitée à choisir une autre structure si elle le souhaite."""
    if child.midwife_id != user.id:
        raise ValueError("Vous ne suivez pas ce profil.")
    structure = user.structure
    body = f"Le suivi par {taker(user)} est terminé."
    if message:
        body += f" Message de la sage-femme : {message[:300]}"
    body += " Vous pouvez choisir une autre structure de suivi dans « Mon quartier et mon suivi »."
    child.midwife, child.midwife_since = None, None
    if child.followed_structure_id == getattr(structure, "id", None):
        child.followed_structure = None
    child.save(update_fields=["midwife", "midwife_since", "followed_structure"])
    if structure:
        notify_family(parent=child.parent, structure=structure, child=child, subject="Fin du suivi", body=body)
    remind(child, "Votre suivi a changé : consultez NUNYA KIDS.", to=child.parent)
    log_access(user, "update", "patient", child.code)


# --------------------------------------------------------------------------- déménagement
OPEN_REQUESTS = (ServiceRequest.Status.NEW, ServiceRequest.Status.RECEIVED, ServiceRequest.Status.IN_PROGRESS)
ACTIVE_REFERRALS = (Referral.Status.CREATED, Referral.Status.RECEIVED, Referral.Status.CONFIRMED)


def structures_in_charge(child: Child) -> list:
    """Structures qui suivent le profil : référente, demandes et orientations en cours, rendez-vous à venir, messagerie."""
    S = JourneyStep.Status
    ids = {child.followed_structure_id, child.midwife.structure_id if child.midwife else None}
    ids |= set(child.service_requests.filter(status__in=OPEN_REQUESTS).values_list("to_structure_id", flat=True))
    for r in child.referrals.filter(status__in=ACTIVE_REFERRALS):
        ids |= {r.to_structure_id, r.from_structure_id}
    ids |= set(child.steps.filter(status__in=[S.UPCOMING, S.CONFIRMED, S.TO_PLAN, S.POSTPONED], date__gte=date.today())
               .exclude(structure=None).values_list("structure_id", flat=True))
    ids |= set(child.conversations.values_list("structure_id", flat=True))
    return list(Structure.objects.filter(pk__in=ids - {None}).exclude(kind=Structure.Kind.COMMUNAUTAIRE).order_by("name"))


@transaction.atomic
def report_move(child: Child, user, *, country, commune, quartier, moved_on=None, note="", ville=None) -> list:
    """La famille signale un déménagement : l'adresse du profil change et chaque structure qui le suit reçoit un
    message pour décider de la suite (poursuite du suivi, ou relais vers une structure proche du nouveau domicile)."""
    if child.closed_at:
        raise ValueError("Ce suivi est arrêté.")
    ville = child.ville if ville is None else ville
    before = {"country": child.country, "ville": child.ville, "commune": child.commune, "quartier": child.quartier}
    after = {"country": country, "ville": ville, "commune": commune, "quartier": quartier}
    if before == after:
        raise ValueError("C'est déjà l'adresse enregistrée pour ce profil.")
    informed = structures_in_charge(child)
    child.country, child.ville, child.commune, child.quartier = country, ville, commune, quartier
    child.moves = list(child.moves or []) + [{
        "at": timezone.now().isoformat(), "on": moved_on.isoformat() if moved_on else None, "from": before, "to": after,
        "note": note[:200], "informed": [s.name for s in informed],
    }]
    child.save(update_fields=["country", "ville", "commune", "quartier", "moves"])
    when = f", à partir du {moved_on.strftime('%d/%m/%Y')}" if moved_on else ""
    where = ", ".join(x for x in (quartier, commune, ville, country) if x)
    body = (f"Déménagement signalé par la famille ({child.public_label}) : {where}{when}. "
            + (f"Précision de la famille : {note[:200]}. " if note else "")
            + "Merci d'indiquer à la famille la suite du suivi : poursuite dans votre structure, "
              "ou relais vers une structure proche du nouveau domicile.")
    for st in informed:
        conv = (Conversation.objects.filter(parent=child.parent, structure=st, child=child).order_by("-updated_at").first()
                or Conversation.objects.create(parent=child.parent, structure=st, child=child, subject="Déménagement"))
        Message.objects.create(conversation=conv, sender=user, from_family=True, kind=Message.Kind.SYSTEM, body=body[:1000])
        conv.updated_at = timezone.now()
        conv.save(update_fields=["updated_at"])
    return [s.name for s in informed]


# --------------------------------------------------------------------------- régularisation d'un événement
@transaction.atomic
def regularize_step(step: JourneyStep, outcome: str, user, reason="", want_new=False):
    """Réponse de la famille à un événement dont la date est passée sans confirmation.
    outcome : done | not_done | reschedule. Ton bienveillant, aucune pénalité."""
    S = JourneyStep.Status
    req = None
    if outcome == "done":
        step.status = S.DONE
        step.note = "Réalisé (confirmé par la famille)"
    elif outcome in ("not_done", "reschedule"):
        step.status = S.NOT_DONE if outcome == "not_done" else S.POSTPONED
        step.note = (("Non effectué" if outcome == "not_done" else "Nouveau rendez-vous demandé")
                     + (f" — {reason}" if reason else ""))[:200]
        if step.structure and (want_new or outcome == "reschedule"):
            req = create_request(parent=user, to_structure=step.structure, kind=ServiceRequest.Kind.REGULARISATION,
                                 category=step.title, child=step.child, step=step, message=reason,
                                 wants_new_appointment=True)
    else:
        raise ValueError("Choix inconnu.")
    step.save()
    close_reminders(step.reminders.all())
    return req


# --------------------------------------------------------------------------- planification
BUSY_STATUSES = ("UPCOMING", "CONFIRMED", "POSTPONED")


def occupied(user, day, child=None):
    """Horaires déjà pris ce jour-là : rendez-vous fixés par cette personne, et rendez-vous de la patiente
    (quelle que soit la structure). Liste de (début, fin, est_de_la_patiente)."""
    from .scheduling import DURATION, to_min, to_time
    q = Q(created_by=user)
    if child is not None:
        q |= Q(child=child)
    out = []
    for s in JourneyStep.objects.filter(q, date=day, time__isnull=False, status__in=BUSY_STATUSES):
        end = min(to_min(s.time) + (s.duration_minutes or DURATION), 24 * 60 - 1)
        out.append((s.time, to_time(end), child is not None and s.child_id == child.id))
    return sorted(out, key=lambda x: x[0])


# --------------------------------------------------------------------------- messagerie
def propose_appointment(conv: Conversation, user, *, title, category, date_, time_=None, place="",
                        duration=None) -> JourneyStep:
    """Le professionnel fixe un rendez-vous dans la conversation : il est ajouté à l'agenda de la famille."""
    if not conv.child:
        raise ValueError("Cette conversation n'est rattachée à aucun profil.")
    if conv.child.closed_at:
        raise ValueError("La famille a arrêté ce suivi : aucun rendez-vous ne peut être ajouté.")
    step = JourneyStep.objects.create(
        child=conv.child, title=title, category=category, status=JourneyStep.Status.UPCOMING, date=date_, time=time_,
        place=place or user.structure.name, note=f"Fixé par {user.structure.name} via la messagerie",
        confirmed_by_professional=True, created_by=user, structure=user.structure, priority=JourneyStep.Priority.HAUTE,
        duration_minutes=duration,
    )
    if date_ > date.today():
        schedule_reminder(step)
    when = date_.strftime("%d/%m/%Y") + (f" à {time_.strftime('%H:%M')}" if time_ else "")
    Message.objects.create(conversation=conv, sender=user, from_family=False, kind=Message.Kind.APPOINTMENT, step=step,
                           body=f"Rendez-vous ajouté à votre agenda : {title}, le {when}, lieu : {step.place}.")
    conv.updated_at = timezone.now()
    conv.save(update_fields=["updated_at"])
    log_access(user, "create", "appointment", conv.child.code)
    return step
