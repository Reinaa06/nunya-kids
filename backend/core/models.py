"""Modèle de données NUNYA KIDS.

Principes appliqués (cf. dossier, §2.3 et §3.5) :
- collecte minimale : l'enfant est décrit par un prénom, une date de naissance
  et un code de profil ; aucun champ médical ou de diagnostic ;
- les professionnels ne voient l'enfant que par son code et son âge ;
- toute consultation par un professionnel est journalisée (AccessLog).
"""
import re
import secrets
import uuid
from datetime import date

from django.conf import settings
from django.contrib.auth.models import AbstractUser, UserManager
from django.db import models
from django.db.models.functions import Length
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


# Table de Damm : le dernier chiffre d'un numéro de profil détecte toute erreur sur un chiffre et toute inversion
# de deux chiffres voisins. Un numéro mal recopié ne désigne donc jamais un autre enfant.
_DAMM = ("0317598642", "7092154863", "4206871359", "1750983426", "6123045978",
         "3674209581", "5869720134", "8945362017", "9438617205", "2581436790")


def check_digit(digits: str) -> str:
    c = 0
    for d in digits:
        c = int(_DAMM[c][int(d)])
    return str(c)


def next_reference(model, prefix: str) -> str:
    """Référence suivante. Le tri tient compte de la longueur : ORI-1000 vient bien après ORI-999."""
    last = (model.objects.filter(reference__startswith=prefix + "-").order_by(Length("reference").desc(), "-reference")
            .values_list("reference", flat=True).first())
    return f"{prefix}-{(int(last.split('-')[1]) if last else 0) + 1:03d}"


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

    class Facility(models.TextChoices):
        """Lieu où exercent les sages-femmes : la famille sait dans quel type d'établissement elle est suivie."""
        CMS = "CMS", "Centre médico-social (CMS)"
        HOPITAL = "HOPITAL", "Hôpital"
        CLINIQUE = "CLINIQUE", "Clinique privée"

    name = models.CharField(max_length=120)
    kind = models.CharField(max_length=20, choices=Kind.choices)
    area = models.CharField("quartier / localité", max_length=80, blank=True)
    # Localisation : le répertoire des structures sert aussi de référentiel des villes, quartiers et communes connus
    # (ville → quartier → commune).
    ville = models.CharField(max_length=80, blank=True)
    commune = models.CharField(max_length=80, blank=True)
    country = models.CharField("pays", max_length=60, default="Togo")
    facility = models.CharField("type d'établissement", max_length=10, choices=Facility.choices, blank=True)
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


class NunyaUserManager(UserManager):
    def create_superuser(self, username, email=None, password=None, **extra):
        # « manage.py createsuperuser » crée le premier compte d'administration du site.
        extra.setdefault("role", Role.ADMIN)
        return super().create_superuser(username, email, password, **extra)


class User(AbstractUser):
    objects = NunyaUserManager()

    role = models.CharField(max_length=20, choices=Role.choices, default=Role.PARENT)
    display_name = models.CharField(max_length=80, blank=True)
    phone = models.CharField(max_length=30, blank=True)
    structure = models.ForeignKey(
        Structure, null=True, blank=True, on_delete=models.SET_NULL, related_name="members"
    )
    preferred_language = models.CharField(max_length=3, choices=LANGUAGES, default="FR")
    sms_reminders = models.BooleanField(default=False)
    # Accord pour envoyer les questions de l'assistant à un modèle de langage (assistant.py)
    ai_answers = models.BooleanField(default=False)
    # Le numéro n'est utilisé pour retrouver un compte ou confirmer une connexion qu'une fois vérifié par SMS.
    phone_verified_at = models.DateTimeField(null=True, blank=True)
    must_change_password = models.BooleanField("mot de passe provisoire à changer", default=False)
    # Preuve de l'accord de la famille, ou de l'engagement de confidentialité du professionnel
    terms_version = models.CharField(max_length=10, blank=True)
    terms_at = models.DateTimeField(null=True, blank=True)
    # Durée de conservation (privacy.py)
    last_seen_at = models.DateTimeField("dernière utilisation", null=True, blank=True)
    deletion_notice_at = models.DateTimeField("prévenue de l'effacement du compte", null=True, blank=True)

    @property
    def is_pro(self):
        return self.role in PRO_ROLES

    @property
    def needs_two_factor(self):
        return settings.TWO_FACTOR and self.role != Role.PARENT

    @property
    def setup_required(self):
        """Ce que la personne doit terminer avant d'accéder aux données."""
        steps = []
        if self.must_change_password:
            steps.append("password")
        if self.needs_two_factor and not self.phone_verified_at:
            steps.append("phone")
        if self.terms_version != settings.PRIVACY_VERSION:
            steps.append("terms")
        return steps

    def save(self, *args, **kwargs):
        # Nouveau mot de passe, quel que soit le chemin (page du compte, administration, ligne de commande) :
        # tous les appareils sont déconnectés et les codes en cours ne valent plus rien.
        password_changed = self.pk is not None and self._password is not None
        super().save(*args, **kwargs)
        if password_changed:
            self.device_sessions.all().delete()
            self.one_time_codes.filter(expires_at__gt=timezone.now()).update(expires_at=timezone.now())

    def __str__(self):
        return self.display_name or self.username


class DeviceSession(models.Model):
    """Appareil connecté. La clé n'est jamais enregistrée en clair : une copie de la base ne permet pas d'entrer."""
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="device_sessions")
    key_hash = models.CharField(max_length=64, unique=True)
    device = models.CharField(max_length=60, blank=True)
    created_at = models.DateTimeField(default=timezone.now)
    last_used_at = models.DateTimeField(default=timezone.now)
    expires_at = models.DateTimeField()

    class Meta:
        ordering = ["-last_used_at"]


class OneTimeCode(models.Model):
    """Code à usage unique envoyé par SMS (seule son empreinte est enregistrée)."""
    class Purpose(models.TextChoices):
        PHONE = "PHONE", "Vérification du téléphone"
        RESET = "RESET", "Mot de passe oublié"
        LOGIN = "LOGIN", "Confirmation de connexion"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="one_time_codes")
    purpose = models.CharField(max_length=5, choices=Purpose.choices)
    phone = models.CharField(max_length=30)
    code_hash = models.CharField(max_length=64)
    attempts = models.PositiveSmallIntegerField(default=0)
    created_at = models.DateTimeField(default=timezone.now, db_index=True)
    expires_at = models.DateTimeField()


class Child(models.Model):
    class Stage(models.TextChoices):
        GROSSESSE = "GROSSESSE", "Grossesse"
        NE = "NE", "Enfant né"

    parent = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="children")
    code = models.CharField("numéro de profil", max_length=10, unique=True)
    # Un même profil commence à la grossesse et continue après la naissance : le parcours ne se rompt pas.
    stage = models.CharField(max_length=10, choices=Stage.choices, default=Stage.NE)
    first_name = models.CharField(max_length=40, blank=True)
    birth_date = models.DateField(null=True, blank=True)
    expected_date = models.DateField("date prévue d'accouchement (déclarée)", null=True, blank=True)
    consent_sharing = models.BooleanField(
        "consentement au partage avec les services autorisés", default=False
    )
    consent_date = models.DateTimeField(null=True, blank=True)
    # Deuxième parent, invité par la personne qui a créé le profil (règles de partage : family.py)
    second_parent = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL,
                                      related_name="shared_children")
    invite_hash = models.CharField(max_length=64, blank=True)
    invite_expires_at = models.DateTimeField(null=True, blank=True)
    # Suivi arrêté par la famille (grossesse interrompue, décès…) : plus aucun rappel, aucune raison demandée.
    closed_at = models.DateTimeField(null=True, blank=True)
    closed_steps = models.JSONField("étapes annulées à l'arrêt, pour pouvoir reprendre", default=dict, blank=True)
    deletion_notice_at = models.DateTimeField("famille prévenue de l'effacement", null=True, blank=True)
    # Où vit l'enfant aujourd'hui (déclaré par la famille ; un changement passe par « Signaler un déménagement »)
    country = models.CharField("pays", max_length=60, default="Togo")
    ville = models.CharField(max_length=80, blank=True)
    commune = models.CharField(max_length=80, blank=True)
    quartier = models.CharField(max_length=80, blank=True)
    # Où l'enfant est né : reconnu à la déclaration de naissance (commune de la structure qui déclare) ou saisi
    birth_country = models.CharField("pays de naissance", max_length=60, blank=True)
    birth_ville = models.CharField("ville de naissance", max_length=80, blank=True)
    birth_commune = models.CharField("commune de naissance", max_length=80, blank=True)
    birth_quartier = models.CharField("quartier de naissance", max_length=80, blank=True)
    # Structure de suivi : choisie dans le répertoire (et acceptée par une sage-femme) ou indiquée par la famille
    followed_structure = models.ForeignKey(Structure, null=True, blank=True, on_delete=models.SET_NULL, related_name="followed_children")
    followed_elsewhere = models.CharField("structure de suivi hors répertoire", max_length=160, blank=True)
    midwife = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL,
                                related_name="midwife_of", verbose_name="sage-femme référente")
    midwife_since = models.DateTimeField(null=True, blank=True)
    moves = models.JSONField("déménagements signalés", default=list, blank=True)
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
    def new_code():
        """Numéro tiré au hasard (7 chiffres + 1 chiffre de contrôle) : ni devinable, ni confondu avec un autre."""
        while True:
            base = str(1_000_000 + secrets.randbelow(9_000_000))
            code = base + check_digit(base)
            if not Child.objects.filter(code=code).exists():
                return code

    @staticmethod
    def find_by_code(raw):
        """Profil correspondant au numéro saisi (« n° 014 », « 14 », « 4821 7364 »…), ou None."""
        digits = re.sub(r"\D", "", str(raw or ""))
        return Child.objects.filter(code=digits.zfill(3), closed_at__isnull=True).first() if digits else None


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
    # Durée prévue (minutes) : sert à la planification des créneaux (core/scheduling.py). Vide = durée par défaut.
    duration_minutes = models.PositiveSmallIntegerField(null=True, blank=True)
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
    # Vide : toute la famille du profil. Sinon, une seule personne (réponse à son message, à sa demande).
    recipient = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.CASCADE, related_name="+")
    remind_on = models.DateField()
    channel = models.CharField(max_length=3, choices=Channel.choices, default=Channel.APP)
    # Message volontairement discret : jamais de donnée sensible (cf. §2.2-3)
    message = models.CharField(max_length=160)
    is_read = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["remind_on"]


class SmsDelivery(models.Model):
    """Envoi d'un rappel par SMS à une personne : un rappel ne part jamais deux fois."""
    class Status(models.TextChoices):
        PENDING = "PENDING", "À envoyer"
        SENDING = "SENDING", "Envoi en cours"
        SENT = "SENT", "Envoyé"
        GROUPED = "GROUPED", "Regroupé avec un message identique"
        FAILED = "FAILED", "Échec"

    reminder = models.ForeignKey(Reminder, on_delete=models.CASCADE, related_name="deliveries")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="+")
    status = models.CharField(max_length=8, choices=Status.choices, default=Status.PENDING)
    attempts = models.PositiveSmallIntegerField(default=0)
    updated_at = models.DateTimeField(default=timezone.now)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["reminder", "user"], name="un_sms_par_rappel_et_personne")]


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


class Video(models.Model):
    """Vidéo éducative pour les enfants : lue par YouTube (internet nécessaire), ou fichier vidéo hébergé
    que la famille peut garder sur son téléphone pour la regarder sans internet."""
    title = models.CharField(max_length=80)
    youtube_id = models.CharField(max_length=11, unique=True, null=True, blank=True)
    file_url = models.CharField("adresse du fichier vidéo (MP4 ou WebM)", max_length=300, blank=True)
    category = models.CharField(max_length=10, default="CHANSON", choices=[
        ("CHANSON", "Chansons"), ("CHIFFRES", "Chiffres"), ("LETTRES", "Lettres"),
        ("COULEURS", "Couleurs"), ("CORPS", "Corps et hygiène"), ("ANIMAUX", "Animaux"), ("GROSSESSE", "Grossesse")])
    language = models.CharField(max_length=3, choices=[*LANGUAGES, ("GEJ", "Mina")], default="FR")
    # Public : vidéos pour les enfants, ou conseils pour les femmes enceintes donnés par des médecins ou des
    # sages-femmes (information générale : ne remplace jamais une consultation).
    audience = models.CharField(max_length=10, default="ENFANT", choices=[("ENFANT", "Enfants"), ("GROSSESSE", "Femmes enceintes")])
    speaker = models.CharField("intervenant (médecin, sage-femme…)", max_length=120, blank=True)
    source = models.CharField("source (chaîne, institution)", max_length=120, blank=True)
    theme = models.CharField("thème", max_length=80, blank=True)

    class Meta:
        ordering = ["id"]


class Voice(models.Model):
    """Phrase de l'assistant dans une langue locale : au plus un essai à vérifier et une version publiée (core/voices.py)."""
    language = models.CharField(max_length=3, choices=LANGUAGES)
    key = models.CharField(max_length=40)
    published = models.BooleanField(default=False)
    text = models.CharField(max_length=400, blank=True)
    audio = models.BinaryField(default=bytes)
    mime = models.CharField(max_length=20, blank=True)
    speaker = models.CharField(max_length=80, blank=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["language", "key", "published"], name="une_voix_par_phrase")]


class Contributor(models.Model):
    """Personne qui prête sa voix sur la page publique, sans compte. Son navigateur garde un code secret ; on n'en garde que l'empreinte."""
    secret_hash = models.CharField(max_length=64, unique=True)
    language = models.CharField(max_length=3, choices=LANGUAGES)
    name = models.CharField("pseudonyme facultatif", max_length=40, blank=True)
    # Accord obligatoire : écoute par les participants et l'équipe, puis usage dans l'assistant après vérification.
    consented_at = models.DateTimeField(default=timezone.now)
    # Accord facultatif et retirable : servir plus tard à entraîner une intelligence artificielle.
    consent_training = models.BooleanField(default=False)
    created_at = models.DateTimeField(default=timezone.now)


class Sentence(models.Model):
    """Phrase écrite en éwé ou en kabyè par un participant, à lire par d'autres. Avec une clé, c'est la traduction
    humaine d'une phrase de l'assistant (core/voices.py). Validée par deux avis favorables d'autres participants."""
    language = models.CharField(max_length=3, choices=LANGUAGES)
    text = models.CharField(max_length=200)
    french = models.CharField("sens en français", max_length=200, blank=True)
    key = models.CharField(max_length=40, blank=True)
    contributor = models.ForeignKey(Contributor, on_delete=models.CASCADE, related_name="sentences")
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        ordering = ["-created_at"]


class Recording(models.Model):
    """Phrase lue à voix haute par un participant. Validée par deux avis favorables d'autres participants."""
    language = models.CharField(max_length=3, choices=LANGUAGES)
    contributor = models.ForeignKey(Contributor, on_delete=models.CASCADE, related_name="recordings")
    sentence = models.ForeignKey(Sentence, on_delete=models.CASCADE, related_name="recordings")
    audio = models.BinaryField(default=bytes)
    mime = models.CharField(max_length=20)
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        ordering = ["-created_at"]
        constraints = [models.UniqueConstraint(fields=["contributor", "sentence"], name="une_lecture_par_phrase")]


class VoiceGift(models.Model):
    """Voix donnée depuis l'assistant par un parent connecté : une phrase de l'assistant, dite dans sa langue.

    Enregistrée seulement après un accord explicite. Écoutée par l'administration avant tout usage : jamais
    publiée telle quelle (core/voices.py). Effacée avec le compte."""
    class Status(models.TextChoices):
        NEW = "NEW", "À écouter"
        KEPT = "KEPT", "Retenue"
        REJECTED = "REJECTED", "Écartée"

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="voice_gifts")
    # Identifiant créé par le téléphone : un envoi rejoué après une coupure ne crée jamais de doublon.
    client_id = models.CharField(max_length=64)
    language = models.CharField(max_length=3, choices=LANGUAGES)
    key = models.CharField("phrase de l'assistant", max_length=40)
    text = models.CharField("phrase écrite dans la langue (facultative)", max_length=400, blank=True)
    audio = models.BinaryField(default=bytes)
    mime = models.CharField(max_length=20)
    duration_ms = models.PositiveIntegerField(null=True, blank=True)
    consented_at = models.DateTimeField()
    consent_training = models.BooleanField(default=False)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.NEW)
    recorded_at = models.DateTimeField()
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        ordering = ["-created_at"]
        constraints = [models.UniqueConstraint(fields=["user", "client_id"], name="un_don_par_envoi")]


class StructureReview(models.Model):
    """Note (1 à 5) et avis d'un parent sur un établissement de santé : un avis par parent et par établissement,
    modifiable. L'administration peut masquer un avis (donnée personnelle, propos déplacé)."""
    structure = models.ForeignKey(Structure, on_delete=models.CASCADE, related_name="reviews")
    author = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="structure_reviews")
    rating = models.PositiveSmallIntegerField()
    comment = models.CharField(max_length=500, blank=True)
    hidden = models.BooleanField(default=False)
    created_at = models.DateTimeField(default=timezone.now)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-updated_at"]
        constraints = [models.UniqueConstraint(fields=["structure", "author"], name="un_avis_par_parent_et_structure")]


class Review(models.Model):
    """Avis d'un participant sur l'enregistrement ou la phrase d'un autre : une seule fois par élément."""
    contributor = models.ForeignKey(Contributor, on_delete=models.CASCADE, related_name="reviews")
    recording = models.ForeignKey(Recording, null=True, blank=True, on_delete=models.CASCADE, related_name="reviews")
    sentence = models.ForeignKey(Sentence, null=True, blank=True, on_delete=models.CASCADE, related_name="reviews")
    agree = models.BooleanField()
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["contributor", "recording"], name="un_avis_par_enregistrement"),
            models.UniqueConstraint(fields=["contributor", "sentence"], name="un_avis_par_phrase"),
        ]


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
        return next_reference(Referral, "ORI")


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
    # Rempli seulement quand la famille demande elle-même à être rappelée.
    contact = models.CharField("numéro à rappeler", max_length=30, blank=True)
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
    "password": "Changement de mot de passe", "password_reset": "Mot de passe oublié", "phone": "Téléphone vérifié",
    "reset_access": "Mot de passe provisoire", "invite": "Invitation d'un deuxième parent",
    "join": "Deuxième parent ajouté", "unshare": "Deuxième parent retiré", "stop": "Suivi arrêté", "resume": "Suivi repris",
    "terms": "Accord sur les données personnelles", "accept": "Dossier accepté", "hide": "Avis masqué",
    "show": "Avis rendu visible",
}
ACCESS_RESOURCE_LABELS = {
    "session": "session", "account": "compte", "referral": "orientation", "birth": "dossier de naissance",
    "request": "demande", "conversation": "conversation", "appointment": "rendez-vous", "child": "profil",
    "content": "contenu", "user": "utilisateur", "structure": "structure", "sync": "actions hors connexion",
    "ussd": "service USSD", "task": "tâches", "voice": "voix en langue locale", "collect": "collecte des voix",
    "patient": "patientes suivies", "move": "déménagement", "review": "avis sur un établissement",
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
    # Agent de la mairie qui a accepté le dossier : avant, la mairie ne voit qu'une demande minimale.
    handled_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    created_at = models.DateTimeField(default=timezone.now)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-updated_at"]

    @staticmethod
    def next_reference():
        return next_reference(BirthRecord, "NAI")

    @property
    def details_hidden(self) -> bool:
        """Dossier transmis mais pas encore accepté par un agent : la mairie ne voit que la référence et la structure."""
        return self.status == self.Status.SENT and not self.handled_by_id


class ServiceRequest(models.Model):
    """Demande d'une famille à une structure : accompagnement social, inscription préscolaire,
    régularisation d'un événement (non effectué, nouveau rendez-vous)."""
    class Kind(models.TextChoices):
        SOCIAL = "SOCIAL", "Demande d'accompagnement"
        PROTECTION = "PROTECTION", "Demande d'orientation (protection)"
        INSCRIPTION = "INSCRIPTION", "Demande d'inscription"
        REGULARISATION = "REGULARISATION", "Événement à régulariser"
        SUIVI = "SUIVI", "Demande de suivi par une sage-femme"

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
    handled_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL,
                                   related_name="handled_requests", verbose_name="pris en charge par")
    history = models.JSONField(default=list)
    created_at = models.DateTimeField(default=timezone.now)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]

    @staticmethod
    def next_reference():
        return next_reference(ServiceRequest, "DEM")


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
