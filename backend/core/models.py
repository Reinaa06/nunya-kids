"""Modèle de données NUNYA KIDS.

Principes appliqués (cf. dossier, §2.3 et §3.5) :
- collecte minimale : l'enfant est décrit par un prénom, une date de naissance
  et un code de profil ; aucun champ médical ou de diagnostic ;
- les professionnels ne voient l'enfant que par son code et son âge ;
- toute consultation par un professionnel est journalisée (AccessLog).
"""
from datetime import date

from django.conf import settings
from django.contrib.auth.models import AbstractUser
from django.db import models
from django.utils import timezone


class Role(models.TextChoices):
    PARENT = "PARENT", "Parent ou tuteur"
    SANTE = "SANTE", "Centre de santé"
    AGENT = "AGENT", "Agent de santé communautaire"
    PRESCOLAIRE = "PRESCOLAIRE", "Structure préscolaire"
    SOCIAL = "SOCIAL", "Service social ou de protection"
    SAGE_FEMME = "SAGE_FEMME", "Sage-femme"
    MAIRIE = "MAIRIE", "Mairie / état civil"
    ADMIN = "ADMIN", "Administration"


PRO_ROLES = {Role.SANTE, Role.AGENT, Role.PRESCOLAIRE, Role.SOCIAL, Role.SAGE_FEMME, Role.MAIRIE}

# Langues de l'application : le français, puis l'éwé et le kabyè (contenus et voix à valider par des locuteurs natifs).
LANGUAGES = [("FR", "Français"), ("EWE", "Éwé"), ("KBP", "Kabyè")]


class Structure(models.Model):
    class Kind(models.TextChoices):
        SANTE = "SANTE", "Centre de santé"
        EVEIL = "EVEIL", "Service d'éveil"
        PRESCOLAIRE = "PRESCOLAIRE", "Préscolaire"
        SOCIAL = "SOCIAL", "Service social"
        NUTRITION = "NUTRITION", "Nutrition"
        COMMUNAUTAIRE = "COMMUNAUTAIRE", "Relais communautaire"
        MATERNITE = "MATERNITE", "Maternité / sages-femmes"
        MAIRIE = "MAIRIE", "Mairie / état civil"
        CRECHE = "CRECHE", "Crèche"

    name = models.CharField(max_length=120)
    kind = models.CharField(max_length=20, choices=Kind.choices)
    area = models.CharField("quartier / localité", max_length=80, blank=True)
    address_hint = models.CharField("indication pour s'y rendre", max_length=200, blank=True)
    # Répertoire préscolaire (crèches, jardins d'enfants) — données de démonstration
    in_directory = models.BooleanField(default=False)
    age_range = models.CharField("âges accueillis", max_length=60, blank=True)
    services = models.CharField(max_length=200, blank=True)
    conditions = models.CharField("conditions d'inscription", max_length=200, blank=True)
    hours = models.CharField("horaires", max_length=80, blank=True)

    class Meta:
        ordering = ["name"]

    def __str__(self):
        return self.name


class User(AbstractUser):
    role = models.CharField(max_length=20, choices=Role.choices, default=Role.PARENT)
    display_name = models.CharField(max_length=80, blank=True)
    phone = models.CharField(max_length=30, blank=True)
    structure = models.ForeignKey(
        Structure, null=True, blank=True, on_delete=models.SET_NULL, related_name="members"
    )
    preferred_language = models.CharField(max_length=3, choices=LANGUAGES, default="FR")
    sms_reminders = models.BooleanField(default=False)

    @property
    def is_pro(self):
        return self.role in PRO_ROLES

    def __str__(self):
        return self.display_name or self.username


class Child(models.Model):
    class Stage(models.TextChoices):
        GROSSESSE = "GROSSESSE", "Grossesse"
        NE = "NE", "Enfant né"

    parent = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="children")
    code = models.CharField("numéro de profil", max_length=6, unique=True)
    # Un même profil commence à la grossesse et continue après la naissance : le parcours ne se rompt pas.
    stage = models.CharField(max_length=10, choices=Stage.choices, default=Stage.NE)
    first_name = models.CharField(max_length=40, blank=True)
    birth_date = models.DateField(null=True, blank=True)
    expected_date = models.DateField("date prévue d'accouchement (déclarée)", null=True, blank=True)
    consent_sharing = models.BooleanField(
        "consentement au partage avec les services autorisés", default=False
    )
    consent_date = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["created_at"]

    def __str__(self):
        return f"{self.public_label}"

    @property
    def is_pregnancy(self):
        return self.stage == self.Stage.GROSSESSE

    @property
    def public_label(self):
        return f"Grossesse n° {self.code}" if self.is_pregnancy else f"Enfant n° {self.code}"

    @property
    def display_name(self):
        if self.is_pregnancy:
            return self.first_name or "Bébé à naître"
        return self.first_name or "Mon enfant"

    @property
    def pregnancy_month(self):
        """Mois de grossesse estimé à partir de la date prévue déclarée par la maman (pas une donnée médicale)."""
        if not self.is_pregnancy or not self.expected_date:
            return None
        days_left = (self.expected_date - date.today()).days
        return max(1, min(9, 9 - int(days_left // 30.44)))

    @property
    def age_months(self):
        if self.is_pregnancy or not self.birth_date:
            return 0
        today = date.today()
        months = (today.year - self.birth_date.year) * 12 + (today.month - self.birth_date.month)
        if today.day < self.birth_date.day:
            months -= 1
        return max(months, 0)

    @property
    def age_label(self):
        if self.is_pregnancy:
            m = self.pregnancy_month
            return f"{m}{'er' if m == 1 else 'e'} mois de grossesse" if m else "Grossesse"
        if not self.birth_date:
            return "Âge non renseigné"
        days = (date.today() - self.birth_date).days
        if days < 31:
            return f"{days} jour{'s' if days > 1 else ''}"
        m = self.age_months
        if m < 24:
            return f"{m} mois"
        years = m // 12
        return f"{years} an" if years == 1 else f"{years} ans"

    @staticmethod
    def next_code():
        last = Child.objects.order_by("-code").values_list("code", flat=True).first()
        return f"{(int(last) + 1) if last else 1:03d}"


class Category(models.TextChoices):
    PROFIL = "PROFIL", "Profil"
    CONSULTATION = "CONSULTATION", "Consultation"
    VACCINATION = "VACCINATION", "Vaccination"
    NUTRITION = "NUTRITION", "Nutrition"
    EVEIL = "EVEIL", "Éveil"
    ORIENTATION = "ORIENTATION", "Orientation"
    PRESCOLAIRE = "PRESCOLAIRE", "Préscolaire"
    PRENATAL = "PRENATAL", "Suivi de grossesse"
    NAISSANCE = "NAISSANCE", "Naissance"
    ETAT_CIVIL = "ETAT_CIVIL", "État civil"
    SOCIAL = "SOCIAL", "Services sociaux"


class JourneyStep(models.Model):
    class Status(models.TextChoices):
        DONE = "DONE", "Fait"
        UPCOMING = "UPCOMING", "À venir"
        CONFIRMED = "CONFIRMED", "Présence confirmée"
        TO_PLAN = "TO_PLAN", "À planifier"
        LATER = "LATER", "Plus tard"
        POSTPONED = "POSTPONED", "Report demandé"
        NOT_DONE = "NOT_DONE", "Non effectué"
        CANCELLED = "CANCELLED", "Annulé"

    class Priority(models.TextChoices):
        NORMALE = "NORMALE", "Normale"
        HAUTE = "HAUTE", "Importante"

    child = models.ForeignKey(Child, on_delete=models.CASCADE, related_name="steps")
    title = models.CharField(max_length=120)
    category = models.CharField(max_length=20, choices=Category.choices)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.TO_PLAN)
    date = models.DateField(null=True, blank=True)
    time = models.TimeField(null=True, blank=True)
    priority = models.CharField(max_length=8, choices=Priority.choices, default=Priority.NORMALE)
    # Structure responsable (celle qui a fixé le rendez-vous) : destinataire des demandes de régularisation
    structure = models.ForeignKey("Structure", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    place = models.CharField(max_length=120, blank=True)
    note = models.CharField(max_length=200, blank=True)
    confirmed_by_professional = models.BooleanField(default=False)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    referral = models.OneToOneField(
        "Referral", null=True, blank=True, on_delete=models.SET_NULL, related_name="step"
    )
    created_at = models.DateTimeField(auto_now_add=True)
    # Date de dernière modification : sert à la synchronisation après une période hors connexion.
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["date", "time", "created_at"]

    @property
    def needs_regularization(self):
        """Date passée sans confirmation de réalisation : « non confirmé », jamais « manqué » automatiquement."""
        return bool(self.date and self.date < date.today()
                    and self.status in (self.Status.UPCOMING, self.Status.CONFIRMED))


class Reminder(models.Model):
    class Channel(models.TextChoices):
        APP = "APP", "Application"
        SMS = "SMS", "SMS discret"

    child = models.ForeignKey(Child, on_delete=models.CASCADE, related_name="reminders")
    step = models.ForeignKey(JourneyStep, null=True, blank=True, on_delete=models.CASCADE, related_name="reminders")
    remind_on = models.DateField()
    channel = models.CharField(max_length=3, choices=Channel.choices, default=Channel.APP)
    # Message volontairement discret : jamais de donnée sensible (cf. §2.2-3)
    message = models.CharField(max_length=160)
    is_read = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["remind_on"]


class Content(models.Model):
    class Status(models.TextChoices):
        DRAFT = "DRAFT", "À valider"
        VALIDATED = "VALIDATED", "Validé"

    title = models.CharField(max_length=120)
    summary = models.CharField(max_length=200)
    body = models.TextField()
    category = models.CharField(
        max_length=20,
        choices=[
            ("NUTRITION", "Nutrition"),
            ("EVEIL", "Éveil"),
            ("HYGIENE", "Hygiène"),
            ("PROTECTION", "Protection"),
            ("SERVICES", "Services disponibles"),
        ],
    )
    language = models.CharField(max_length=3, choices=LANGUAGES, default="FR")
    audience = models.CharField(max_length=10, choices=[("ENFANT", "Enfant"), ("GROSSESSE", "Grossesse")], default="ENFANT")
    min_age_months = models.PositiveSmallIntegerField(default=0)
    max_age_months = models.PositiveSmallIntegerField(default=72)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.DRAFT)
    validated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    validated_at = models.DateTimeField(null=True, blank=True)
    has_audio = models.BooleanField(default=False)
    is_demo = models.BooleanField(default=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["title"]


class Referral(models.Model):
    class Status(models.TextChoices):
        CREATED = "CREATED", "Créée"
        RECEIVED = "RECEIVED", "Reçue"
        CONFIRMED = "CONFIRMED", "Prise en charge confirmée"
        CLOSED = "CLOSED", "Clôturée"

    reference = models.CharField(max_length=12, unique=True)
    child = models.ForeignKey(Child, on_delete=models.CASCADE, related_name="referrals")
    from_structure = models.ForeignKey(Structure, on_delete=models.PROTECT, related_name="sent_referrals")
    to_structure = models.ForeignKey(Structure, on_delete=models.PROTECT, related_name="received_referrals")
    # Motif court, sans donnée de diagnostic
    reason = models.CharField(max_length=160)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.CREATED)
    consent_recorded = models.BooleanField(default=True)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    created_at = models.DateTimeField(default=timezone.now)
    received_at = models.DateTimeField(null=True, blank=True)
    confirmed_at = models.DateTimeField(null=True, blank=True)
    closed_at = models.DateTimeField(null=True, blank=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]

    @staticmethod
    def next_reference():
        last = Referral.objects.order_by("-reference").values_list("reference", flat=True).first()
        n = int(last.split("-")[1]) + 1 if last else 1
        return f"ORI-{n:03d}"


class CommunityTask(models.Model):
    class Status(models.TextChoices):
        TODO = "TODO", "À faire"
        PLANNED = "PLANNED", "Planifiée"
        DONE = "DONE", "Terminée"

    agent = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="tasks")
    family_label = models.CharField(max_length=20)
    task = models.CharField(max_length=140)
    place = models.CharField(max_length=80)
    kind = models.CharField(
        max_length=10, choices=[("RAPPEL", "Rappel à relayer"), ("VISITE", "Visite"), ("AUDIO", "Conseil audio"), ("AIDE", "Aide")]
    )
    due_date = models.DateField(default=date.today)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.TODO)

    class Meta:
        ordering = ["status", "due_date"]


# Libellés lisibles du journal d'accès (les codes restent stables pour les exports).
ACCESS_ACTION_LABELS = {
    "login": "Connexion", "register": "Création de compte", "list": "Consultation de liste", "view": "Consultation",
    "create": "Création", "update": "Modification", "delete": "Suppression", "validate": "Validation",
    "transmit": "Transmission à la mairie", "receive": "Accusé de réception", "confirm": "Confirmation",
    "close": "Clôture", "request_info": "Demande de complément", "process": "Mise en traitement",
    "progress": "Prise en charge", "resolve": "Demande traitée", "toggle_active": "Activation / désactivation",
    "export": "Export des données", "sync": "Synchronisation hors connexion", "ussd": "Simulation USSD",
}
ACCESS_RESOURCE_LABELS = {
    "session": "session", "account": "compte", "referral": "orientation", "birth": "dossier de naissance",
    "request": "demande", "conversation": "conversation", "appointment": "rendez-vous", "child": "profil",
    "content": "contenu", "user": "utilisateur", "structure": "structure", "sync": "actions hors connexion",
    "ussd": "service USSD",
}


class AccessLog(models.Model):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="access_logs")
    action = models.CharField(max_length=40)
    resource = models.CharField(max_length=40)
    object_ref = models.CharField(max_length=40, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]

    @property
    def action_label(self):
        return ACCESS_ACTION_LABELS.get(self.action, self.action)

    @property
    def resource_label(self):
        return ACCESS_RESOURCE_LABELS.get(self.resource, self.resource)


class ProcessedAction(models.Model):
    """Action déjà appliquée, repérée par l'identifiant unique envoyé par l'application (en-tête X-Client-Id).

    Une action faite hors connexion peut être renvoyée plusieurs fois (réseau instable) :
    le serveur ne l'applique qu'une seule fois et renvoie la réponse déjà enregistrée.
    """
    client_id = models.CharField(max_length=64, unique=True)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="+")
    method = models.CharField(max_length=8)
    path = models.CharField(max_length=200)
    status_code = models.PositiveSmallIntegerField()
    response = models.JSONField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]


class BirthRecord(models.Model):
    """Liaison centre de santé → mairie pour l'enregistrement d'une naissance.

    N'EST PAS un acte d'état civil : l'application facilite et trace la démarche,
    les procédures légales restent celles de la mairie.
    """
    class Status(models.TextChoices):
        REGISTERED = "REGISTERED", "Naissance enregistrée dans NUNYA KIDS"
        SENT = "SENT", "Demande transmise à la mairie"
        RECEIVED = "RECEIVED", "Dossier reçu par la mairie"
        INCOMPLETE = "INCOMPLETE", "Informations à compléter"
        PROCESSING = "PROCESSING", "En cours de traitement"
        CONFIRMED = "CONFIRMED", "Enregistrement confirmé par la mairie"
        CLOSED = "CLOSED", "Demande clôturée"

    reference = models.CharField(max_length=12, unique=True)
    child = models.OneToOneField(Child, on_delete=models.CASCADE, related_name="birth_record")
    health_structure = models.ForeignKey(Structure, on_delete=models.PROTECT, related_name="declared_births")
    mairie = models.ForeignKey(Structure, null=True, blank=True, on_delete=models.PROTECT, related_name="received_births")
    birth_date = models.DateField()
    birth_place = models.CharField(max_length=120)
    parent_name = models.CharField(max_length=80)
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.REGISTERED)
    missing_info = models.CharField("informations ou pièces demandées", max_length=240, blank=True)
    history = models.JSONField(default=list)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    created_at = models.DateTimeField(default=timezone.now)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-updated_at"]

    @staticmethod
    def next_reference():
        last = BirthRecord.objects.order_by("-reference").values_list("reference", flat=True).first()
        n = int(last.split("-")[1]) + 1 if last else 1
        return f"NAI-{n:03d}"


class ServiceRequest(models.Model):
    """Demande d'une famille à une structure : accompagnement social, inscription préscolaire,
    régularisation d'un événement (non effectué, nouveau rendez-vous)."""
    class Kind(models.TextChoices):
        SOCIAL = "SOCIAL", "Demande d'accompagnement"
        PROTECTION = "PROTECTION", "Demande d'orientation (protection)"
        INSCRIPTION = "INSCRIPTION", "Demande d'inscription"
        REGULARISATION = "REGULARISATION", "Événement à régulariser"

    class Status(models.TextChoices):
        NEW = "NEW", "Nouvelle demande"
        RECEIVED = "RECEIVED", "Reçue par le service"
        IN_PROGRESS = "IN_PROGRESS", "En cours de traitement"
        RESOLVED = "RESOLVED", "Traitée"
        CLOSED = "CLOSED", "Clôturée"

    reference = models.CharField(max_length=12, unique=True)
    kind = models.CharField(max_length=14, choices=Kind.choices)
    parent = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="service_requests")
    child = models.ForeignKey(Child, null=True, blank=True, on_delete=models.CASCADE, related_name="service_requests")
    to_structure = models.ForeignKey(Structure, on_delete=models.PROTECT, related_name="service_requests")
    step = models.ForeignKey(JourneyStep, null=True, blank=True, on_delete=models.SET_NULL, related_name="service_requests")
    category = models.CharField("type de besoin", max_length=60)
    message = models.CharField(max_length=400, blank=True)
    contact = models.CharField("moyen de contact choisi par la famille", max_length=60, blank=True)
    wants_new_appointment = models.BooleanField(default=False)
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.NEW)
    reply = models.CharField("réponse du service", max_length=400, blank=True)
    history = models.JSONField(default=list)
    created_at = models.DateTimeField(default=timezone.now)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]

    @staticmethod
    def next_reference():
        last = ServiceRequest.objects.order_by("-reference").values_list("reference", flat=True).first()
        n = int(last.split("-")[1]) + 1 if last else 1
        return f"DEM-{n:03d}"


class Conversation(models.Model):
    """Échange privé entre une famille et une structure (sage-femme, centre de santé, mairie…)."""
    parent = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="conversations")
    structure = models.ForeignKey(Structure, on_delete=models.PROTECT, related_name="conversations")
    child = models.ForeignKey(Child, null=True, blank=True, on_delete=models.SET_NULL, related_name="conversations")
    subject = models.CharField(max_length=120)
    created_at = models.DateTimeField(default=timezone.now)
    updated_at = models.DateTimeField(default=timezone.now)

    class Meta:
        ordering = ["-updated_at"]


class Message(models.Model):
    class Kind(models.TextChoices):
        TEXT = "TEXT", "Message"
        APPOINTMENT = "APPOINTMENT", "Rendez-vous proposé"
        SYSTEM = "SYSTEM", "Information"

    conversation = models.ForeignKey(Conversation, on_delete=models.CASCADE, related_name="messages")
    sender = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+")
    from_family = models.BooleanField(default=True)
    kind = models.CharField(max_length=12, choices=Kind.choices, default=Kind.TEXT)
    body = models.CharField(max_length=1000)
    step = models.ForeignKey(JourneyStep, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    read_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        ordering = ["created_at"]
