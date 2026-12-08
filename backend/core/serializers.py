import re
from datetime import date, timedelta

from django.conf import settings
from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from django.utils import timezone
from rest_framework import serializers

from .models import (PRO_ROLES, AccessLog, BirthRecord, Category, Child, CommunityTask, Content, Conversation, JourneyStep,
                     Message, Referral, Reminder, Role, ServiceRequest, Structure, StructureReview, Video)
from .services import build_default_journey
from .sms import available as sms_available, normalize_phone

User = get_user_model()


def check_new_password(password, user, field="password"):
    """Règles de settings.AUTH_PASSWORD_VALIDATORS : longueur, mots de passe courants, ressemblance avec le compte."""
    try:
        validate_password(password, user)
    except DjangoValidationError as exc:
        raise serializers.ValidationError({field: exc.messages})


class AdminMetadataMixin:
    """L'administration suit l'activité, pas les familles : elle ne reçoit que les champs de `admin_fields`
    (références, structures, statuts, dates). Tout le reste est masqué, y compris un champ ajouté plus tard."""
    admin_fields = frozenset()

    def to_representation(self, obj):
        data = super().to_representation(obj)
        request = self.context.get("request")
        if getattr(getattr(request, "user", None), "role", None) != Role.ADMIN:
            return data
        data = {k: (v if k in self.admin_fields else None) for k, v in data.items()}
        if data.get("history"):
            data["history"] = [{"status": h["status"], "at": h["at"]} for h in data["history"]]
        return data


class StructureSerializer(serializers.ModelSerializer):
    kind_label = serializers.CharField(source="get_kind_display", read_only=True)
    facility_label = serializers.CharField(source="get_facility_display", read_only=True)

    class Meta:
        model = Structure
        fields = ["id", "name", "kind", "kind_label", "ville", "area", "commune", "country", "facility", "facility_label",
                  "address_hint", "in_directory", "age_range", "services", "conditions", "hours"]

    def validate(self, data):
        """Ville, quartier, commune et pays forment le référentiel des lieux proposé aux familles : ils sont nettoyés ici.
        Le type d'établissement (CMS, hôpital, clinique) ne concerne que les lieux où exercent des sages-femmes."""
        for field in ("ville", "area", "commune", "country"):
            if field in data:
                data[field] = clean_place(data[field], field)
        if "country" in data and not data["country"]:
            data["country"] = "Togo"
        kind = data.get("kind", getattr(self.instance, "kind", ""))
        if data.get("facility") and kind not in (Structure.Kind.MATERNITE, Structure.Kind.SANTE):
            raise serializers.ValidationError({"facility": "Le type d'établissement concerne les centres de santé et les maternités."})
        return data


class StructureListSerializer(StructureSerializer):
    """Répertoire : la structure, avec la note moyenne et le nombre d'avis visibles des familles."""
    rating_avg = serializers.SerializerMethodField()
    rating_count = serializers.SerializerMethodField()

    class Meta(StructureSerializer.Meta):
        fields = StructureSerializer.Meta.fields + ["rating_avg", "rating_count"]

    def get_rating_avg(self, obj):
        avg = getattr(obj, "rating_avg", None)
        return round(avg, 1) if avg is not None else None

    def get_rating_count(self, obj):
        return getattr(obj, "rating_count", 0) or 0


# Numéro de téléphone, adresse e-mail : jamais dans un avis public.
PERSONAL_DATA = re.compile(r"(?:\+?\d[\d .-]{6,}\d)|(?:[\w.+-]+@[\w-]+\.[\w.]+)")


class StructureReviewSerializer(serializers.ModelSerializer):
    """Avis d'un parent : visible des autres familles sans son nom (« Un parent »), seulement la date."""
    mine = serializers.SerializerMethodField()
    author_label = serializers.SerializerMethodField()

    class Meta:
        model = StructureReview
        fields = ["id", "rating", "comment", "mine", "author_label", "hidden", "created_at", "updated_at"]
        read_only_fields = ["id", "mine", "author_label", "hidden", "created_at", "updated_at"]

    def get_mine(self, obj):
        req = self.context.get("request")
        return bool(req and obj.author_id == req.user.id)

    def get_author_label(self, obj):
        return "Votre avis" if self.get_mine(obj) else "Un parent"

    def validate_rating(self, value):
        if value is None or not 1 <= int(value) <= 5:
            raise serializers.ValidationError("Choisissez une note de 1 à 5 étoiles.")
        return int(value)

    def validate_comment(self, value):
        value = " ".join(str(value or "").split())
        if len(value) > 500:
            raise serializers.ValidationError("500 caractères au maximum.")
        if PERSONAL_DATA.search(value):
            raise serializers.ValidationError("Retirez les numéros de téléphone et adresses e-mail : un avis est lu par d'autres familles.")
        return value


def clean_place(value: str, field: str, required=False) -> str:
    """Pays, commune ou quartier : texte court, sans chiffre isolé ni adresse précise (minimisation)."""
    value = " ".join(str(value or "").split())[:80]
    if required and len(value) < 2:
        raise serializers.ValidationError({field: "Ce champ est obligatoire."})
    if value and not re.fullmatch(r"[\w' ().,·-]+", value):
        raise serializers.ValidationError({field: "Utilisez seulement des lettres, des chiffres et des tirets."})
    return value


class UserSerializer(serializers.ModelSerializer):
    role_label = serializers.CharField(source="get_role_display", read_only=True)
    structure = StructureSerializer(read_only=True)
    phone_verified = serializers.SerializerMethodField()
    setup_required = serializers.ListField(read_only=True)
    sms_available = serializers.SerializerMethodField()
    ai_available = serializers.SerializerMethodField()

    def get_phone_verified(self, obj) -> bool:
        return obj.phone_verified_at is not None

    def get_sms_available(self, obj) -> bool:
        return sms_available()

    def get_ai_available(self, obj) -> bool:
        return bool(settings.LLM_API_KEY)

    class Meta:
        model = User
        fields = ["id", "username", "display_name", "role", "role_label", "structure", "phone",
                  "preferred_language", "sms_reminders", "last_login", "is_active", "phone_verified", "setup_required",
                  "sms_available", "ai_answers", "ai_available"]
        # Le numéro ne change que par un code SMS (voir accounts.PhoneView).
        read_only_fields = ["id", "username", "role", "role_label", "structure", "phone", "last_login", "is_active"]


class AdminUserSerializer(UserSerializer):
    """L'administration gère les comptes : elle n'a pas besoin du numéro de téléphone des familles."""

    def to_representation(self, obj):
        data = super().to_representation(obj)
        if obj.role == Role.PARENT:
            data["phone"] = ""
        return data


# Types de structure autorisés pour chaque rôle professionnel
ROLE_STRUCTURE_KINDS = {
    Role.SANTE: {Structure.Kind.SANTE, Structure.Kind.NUTRITION},
    Role.AGENT: {Structure.Kind.COMMUNAUTAIRE},
    Role.PRESCOLAIRE: {Structure.Kind.PRESCOLAIRE, Structure.Kind.EVEIL},
    Role.SOCIAL: {Structure.Kind.SOCIAL},
    Role.SAGE_FEMME: {Structure.Kind.MATERNITE, Structure.Kind.SANTE},
    Role.MAIRIE: {Structure.Kind.MAIRIE},
}
ROLE_STRUCTURE_KINDS[Role.PRESCOLAIRE] = {Structure.Kind.PRESCOLAIRE, Structure.Kind.EVEIL, Structure.Kind.CRECHE}


class ProAccountCreateSerializer(serializers.Serializer):
    """Création d'un compte par l'administration. Les parents s'inscrivent eux-mêmes."""
    display_name = serializers.CharField(max_length=80)
    username = serializers.RegexField(r"^[a-zA-Z0-9._-]{3,40}$", error_messages={
        "invalid": "Identifiant : 3 à 40 caractères (lettres sans accent, chiffres, point, tiret)."})
    role = serializers.ChoiceField(choices=[r for r in Role.choices if r[0] != Role.PARENT],
                                   error_messages={"invalid_choice": "Rôle non autorisé : les parents s'inscrivent eux-mêmes."})
    structure_id = serializers.PrimaryKeyRelatedField(queryset=Structure.objects.all(), required=False, allow_null=True)

    def validate_username(self, value):
        if User.objects.filter(username__iexact=value).exists():
            raise serializers.ValidationError("Cet identifiant est déjà utilisé.")
        return value

    def validate(self, data):
        role, structure = data["role"], data.get("structure_id")
        if role in PRO_ROLES:
            if not structure:
                raise serializers.ValidationError({"structure_id": "Choisissez la structure de rattachement."})
            if structure.kind not in ROLE_STRUCTURE_KINDS[role]:
                raise serializers.ValidationError({"structure_id": "Cette structure ne correspond pas au rôle choisi."})
        else:
            data["structure_id"] = None
        return data


def expected_from_month(month: int) -> date:
    """Date prévue estimée à partir du mois de grossesse déclaré (approximation affichée comme telle)."""
    return date.today() + timedelta(days=round((9 - month) * 30.44 + 15))


class ChildSerializer(serializers.ModelSerializer):
    """Vue complète du profil (grossesse puis enfant), réservée au parent."""
    age_label = serializers.CharField(read_only=True)
    age_months = serializers.IntegerField(read_only=True)
    pregnancy_month = serializers.IntegerField(read_only=True)
    public_label = serializers.CharField(read_only=True)
    display_name = serializers.CharField(read_only=True)
    pregnancy_month_input = serializers.IntegerField(write_only=True, required=False, min_value=1, max_value=9)
    birth_status = serializers.SerializerMethodField()
    is_owner = serializers.SerializerMethodField()
    owner_name = serializers.CharField(source="parent.__str__", read_only=True)
    second_parent_name = serializers.SerializerMethodField()
    closed = serializers.SerializerMethodField()
    deletion_on = serializers.SerializerMethodField()
    followed_structure = StructureSerializer(read_only=True)
    followed_structure_id = serializers.IntegerField(write_only=True, required=False, allow_null=True)
    midwife_name = serializers.SerializerMethodField()

    class Meta:
        model = Child
        fields = ["id", "code", "stage", "first_name", "display_name", "birth_date", "expected_date", "pregnancy_month",
                  "pregnancy_month_input", "age_label", "age_months", "public_label", "consent_sharing", "consent_date",
                  "birth_status", "is_owner", "owner_name", "second_parent_name", "closed", "deletion_on",
                  "country", "ville", "commune", "quartier", "birth_country", "birth_ville", "birth_commune", "birth_quartier",
                  "followed_structure", "followed_structure_id", "followed_elsewhere", "midwife_name", "midwife_since",
                  "moves", "created_at"]
        read_only_fields = ["id", "code", "consent_date", "created_at", "midwife_since", "moves"]

    def get_midwife_name(self, obj):
        return str(obj.midwife) if obj.midwife else None

    def validate_followed_elsewhere(self, value):
        return " ".join(str(value or "").split())[:160]

    def validate_followed_structure_id(self, value):
        """La famille indique la structure de santé où elle est déjà suivie (sans passer par une demande)."""
        if value is None:
            return None
        if not Structure.objects.filter(pk=value, kind__in=[Structure.Kind.MATERNITE, Structure.Kind.SANTE]).exists():
            raise serializers.ValidationError("Choisissez un centre de santé, un hôpital ou une clinique de la liste.")
        return value

    def get_is_owner(self, obj) -> bool:
        request = self.context.get("request")
        return not request or obj.parent_id == request.user.id

    def get_second_parent_name(self, obj):
        return str(obj.second_parent) if obj.second_parent else None

    def get_closed(self, obj) -> bool:
        return obj.closed_at is not None

    def get_deletion_on(self, obj):
        """Date d'effacement annoncée à la famille (durées de conservation : privacy.py)."""
        return obj.deletion_notice_at and timezone.localdate(obj.deletion_notice_at + timedelta(days=30))

    def get_birth_status(self, obj):
        rec = getattr(obj, "birth_record", None)
        return {"reference": rec.reference, "status": rec.status, "status_label": rec.get_status_display()} if rec else None

    def validate_birth_date(self, value):
        if value is None:
            return value
        today = date.today()
        if value > today:
            raise serializers.ValidationError("La date de naissance ne peut pas être dans le futur.")
        if (today - value).days > 6 * 366:
            raise serializers.ValidationError("NUNYA KIDS concerne les enfants de 0 à 6 ans.")
        return value

    def validate(self, data):
        if self.instance and data.get("stage", self.instance.stage) != self.instance.stage:
            raise serializers.ValidationError({"stage": "Le passage de la grossesse à la naissance se fait en déclarant la naissance."})
        if (self.instance and data.get("birth_date", self.instance.birth_date) != self.instance.birth_date
                and hasattr(self.instance, "birth_record")):
            raise serializers.ValidationError({"birth_date": "Un dossier de naissance existe : demandez la correction au centre de santé."})
        for f in ("country", "ville", "commune", "quartier", "birth_country", "birth_ville", "birth_commune", "birth_quartier"):
            if f in data:
                data[f] = clean_place(data[f], f, required=f == "country")
        if "followed_structure_id" in data:
            data["followed_structure"] = Structure.objects.filter(pk=data.pop("followed_structure_id")).first()
            if data["followed_structure"]:
                data["followed_elsewhere"] = ""
        stage = data.get("stage", getattr(self.instance, "stage", Child.Stage.NE))
        month = data.pop("pregnancy_month_input", None)
        if stage == Child.Stage.GROSSESSE:
            if month and not data.get("expected_date"):
                data["expected_date"] = expected_from_month(month)
            exp = data.get("expected_date", getattr(self.instance, "expected_date", None))
            if not exp:
                raise serializers.ValidationError({"expected_date": "Indiquez le mois de grossesse ou la date prévue d'accouchement."})
            if not (date.today() - timedelta(days=30) <= exp <= date.today() + timedelta(days=290)):
                raise serializers.ValidationError({"expected_date": "La date prévue doit se situer dans les 9 prochains mois."})
            data["birth_date"] = None
        elif not self.instance and not data.get("birth_date"):
            raise serializers.ValidationError({"birth_date": "Indiquez la date de naissance."})
        if not self.instance and stage == Child.Stage.NE and not (data.get("first_name") or "").strip():
            raise serializers.ValidationError({"first_name": "Indiquez le prénom de l'enfant."})
        return data

    def create(self, validated):
        if validated.get("consent_sharing"):
            validated["consent_date"] = timezone.now()
        child = Child.objects.create(code=Child.new_code(), **validated)
        build_default_journey(child, created_by=validated.get("parent"))
        return child

    def update(self, instance, validated):
        if "consent_sharing" in validated and validated["consent_sharing"] != instance.consent_sharing:
            instance.consent_date = timezone.now() if validated["consent_sharing"] else None
        born = validated.get("birth_date")
        if born and born != instance.birth_date:
            instance.steps.filter(category=Category.NAISSANCE, date=instance.birth_date).update(date=born, updated_at=timezone.now())
        return super().update(instance, validated)


class ChildMinimalSerializer(serializers.ModelSerializer):
    """Ce que voit un professionnel : un code et un âge (ou un mois de grossesse), rien d'autre."""
    label = serializers.CharField(source="public_label", read_only=True)
    age_label = serializers.CharField(read_only=True)

    class Meta:
        model = Child
        fields = ["code", "label", "age_label", "stage"]


class RegisterSerializer(serializers.Serializer):
    display_name = serializers.CharField(max_length=80)
    username = serializers.CharField(max_length=150, help_text="Identifiant ou numéro de téléphone")
    password = serializers.CharField(write_only=True, trim_whitespace=False)
    preferred_language = serializers.ChoiceField(choices=["FR", "EWE", "KBP"], default="FR")
    sms_reminders = serializers.BooleanField(default=False)
    profile_type = serializers.ChoiceField(choices=["ENFANT", "GROSSESSE"], default="ENFANT")
    child_first_name = serializers.CharField(max_length=40, required=False, allow_blank=True)
    child_birth_date = serializers.DateField(required=False, allow_null=True)
    expected_date = serializers.DateField(required=False, allow_null=True)
    pregnancy_month = serializers.IntegerField(required=False, allow_null=True, min_value=1, max_value=9)
    consent_data = serializers.BooleanField()
    consent_sharing = serializers.BooleanField(default=False)

    def validate_username(self, value):
        # Un numéro de téléphone est enregistré sous une seule forme, quelle que soit la façon de l'écrire.
        value = normalize_phone(value) or value
        if User.objects.filter(username__iexact=value).exists():
            raise serializers.ValidationError("Cet identifiant est déjà utilisé.")
        return value

    def validate(self, data):
        check_new_password(data["password"], User(username=data["username"], display_name=data["display_name"]))
        return data

    def validate_consent_data(self, value):
        if not value:
            raise serializers.ValidationError("Le consentement du parent ou tuteur est nécessaire.")
        return value

    @transaction.atomic
    def create(self, data):
        user = User.objects.create_user(
            username=data["username"], password=data["password"], role=Role.PARENT,
            display_name=data["display_name"], preferred_language=data["preferred_language"],
            phone=normalize_phone(data["username"]) or "", sms_reminders=data["sms_reminders"],
            terms_version=settings.PRIVACY_VERSION, terms_at=timezone.now(),
        )
        if data["profile_type"] == "GROSSESSE":
            payload = {"stage": Child.Stage.GROSSESSE, "first_name": data.get("child_first_name") or "",
                       "expected_date": data.get("expected_date"), "consent_sharing": data["consent_sharing"]}
            if data.get("pregnancy_month"):
                payload["pregnancy_month_input"] = data["pregnancy_month"]
        else:
            payload = {"stage": Child.Stage.NE, "first_name": data.get("child_first_name") or "",
                       "birth_date": data.get("child_birth_date"), "consent_sharing": data["consent_sharing"]}
        child_ser = ChildSerializer(data=payload)
        if not child_ser.is_valid():
            raise serializers.ValidationError(child_ser.errors)
        child_ser.save(parent=user)
        return user


class ReminderSerializer(serializers.ModelSerializer):
    channel_label = serializers.CharField(source="get_channel_display", read_only=True)
    step_title = serializers.CharField(source="step.title", read_only=True, default=None)

    class Meta:
        model = Reminder
        fields = ["id", "child", "step", "step_title", "remind_on", "channel", "channel_label", "message",
                  "is_read", "created_at"]
        read_only_fields = ["id", "child", "message", "created_at", "step_title"]


class ReferralSerializer(AdminMetadataMixin, serializers.ModelSerializer):
    admin_fields = frozenset({"id", "reference", "from_structure", "to_structure", "status", "status_label",
                              "consent_recorded", "created_at", "received_at", "confirmed_at", "closed_at"})
    child = ChildMinimalSerializer(read_only=True)
    child_code = serializers.CharField(write_only=True)
    from_structure = StructureSerializer(read_only=True)
    to_structure = StructureSerializer(read_only=True)
    to_structure_id = serializers.PrimaryKeyRelatedField(
        queryset=Structure.objects.all(), source="to_structure", write_only=True
    )
    status_label = serializers.CharField(source="get_status_display", read_only=True)
    created_by_name = serializers.CharField(source="created_by.__str__", read_only=True)

    class Meta:
        model = Referral
        fields = ["id", "reference", "child", "child_code", "from_structure", "to_structure", "to_structure_id",
                  "reason", "status", "status_label", "consent_recorded", "created_by_name", "created_at",
                  "received_at", "confirmed_at", "closed_at"]
        read_only_fields = ["id", "reference", "status", "consent_recorded", "created_at", "received_at",
                            "confirmed_at", "closed_at"]

    def validate_reason(self, value):
        if len(value.strip()) < 5:
            raise serializers.ValidationError("Indiquez un motif court (sans donnée de diagnostic).")
        return value.strip()


class StepSerializer(serializers.ModelSerializer):
    status_label = serializers.CharField(source="get_status_display", read_only=True)
    category_label = serializers.CharField(source="get_category_display", read_only=True)
    priority_label = serializers.CharField(source="get_priority_display", read_only=True)
    referral = ReferralSerializer(read_only=True)
    has_reminder = serializers.SerializerMethodField()
    needs_regularization = serializers.BooleanField(read_only=True)
    structure_name = serializers.CharField(source="structure.name", read_only=True, default=None)
    child_code = serializers.CharField(write_only=True, required=False)
    with_reminder = serializers.BooleanField(write_only=True, required=False, default=True)

    class Meta:
        model = JourneyStep
        fields = ["id", "child", "child_code", "title", "category", "category_label", "status", "status_label",
                  "date", "time", "duration_minutes", "priority", "priority_label", "place", "note", "confirmed_by_professional", "referral",
                  "has_reminder", "needs_regularization", "structure_name", "with_reminder", "created_at"]
        read_only_fields = ["id", "confirmed_by_professional", "referral", "created_at"]
        extra_kwargs = {"child": {"required": False}}

    def get_has_reminder(self, obj):
        return obj.reminders.exists()


class ProStepSerializer(StepSerializer):
    """Rendez-vous vu par un professionnel : l'enfant n'apparaît que par son code."""
    child_info = ChildMinimalSerializer(source="child", read_only=True)

    class Meta(StepSerializer.Meta):
        fields = [f for f in StepSerializer.Meta.fields if f != "child"] + ["child_info"]


class ContentSerializer(serializers.ModelSerializer):
    category_label = serializers.CharField(source="get_category_display", read_only=True)
    status_label = serializers.CharField(source="get_status_display", read_only=True)
    validated_by_name = serializers.SerializerMethodField()

    class Meta:
        model = Content
        fields = ["id", "title", "summary", "body", "category", "category_label", "language", "audience", "min_age_months",
                  "max_age_months", "status", "status_label", "validated_by_name", "validated_at", "has_audio",
                  "is_demo", "updated_at"]
        read_only_fields = ["status", "validated_at", "is_demo", "updated_at"]

    def get_validated_by_name(self, obj):
        return str(obj.validated_by) if obj.validated_by else None


VIDEO_FILE = re.compile(r"^(https://[^\s?#]+|/[^\s?#]+)\.(mp4|webm|m4v)$", re.I)


class VideoSerializer(serializers.ModelSerializer):
    # À l'ajout, on colle le lien : une vidéo YouTube, ou un fichier vidéo (MP4, WebM) que les familles pourront
    # garder sur leur téléphone pour le regarder sans internet.
    youtube_id = serializers.CharField(max_length=300, allow_null=True, required=False)
    link = serializers.CharField(max_length=300, write_only=True, required=False)

    class Meta:
        model = Video
        fields = ["id", "title", "youtube_id", "file_url", "link", "category", "language", "audience", "speaker", "source", "theme"]
        read_only_fields = ["file_url"]

    def validate(self, data):
        for f in ("speaker", "source", "theme"):
            if f in data:
                data[f] = " ".join(str(data[f] or "").split())
        if data.get("audience") == "GROSSESSE":
            # Conseils aux femmes enceintes : on sait toujours qui parle (médecin, sage-femme) et d'où vient la vidéo.
            if not (data.get("speaker") or data.get("source")):
                raise serializers.ValidationError({"speaker": "Indiquez l'intervenant (médecin, sage-femme) ou la source de la vidéo."})
            if not data.get("theme"):
                raise serializers.ValidationError({"theme": "Indiquez le thème (ex. : alimentation pendant la grossesse)."})
            data["category"] = "GROSSESSE"
        value = str(data.pop("link", None) or data.get("youtube_id") or "").strip()
        found = re.search(r"^https?://(?:(?:www|m|music)\.)?(?:youtube(?:-nocookie)?\.com/(?:watch\?(?:.*&)?v=|embed/|shorts/|live/)"
                          r"|youtu\.be/)([\w-]{11})(?![\w-])", value, re.ASCII)
        if found:
            if Video.objects.filter(youtube_id=found[1]).exists():
                raise serializers.ValidationError({"youtube_id": "Cette vidéo est déjà dans la liste."})
            return {**data, "youtube_id": found[1], "file_url": ""}
        if VIDEO_FILE.match(value):
            if Video.objects.filter(file_url=value).exists():
                raise serializers.ValidationError({"youtube_id": "Cette vidéo est déjà dans la liste."})
            return {**data, "youtube_id": None, "file_url": value}
        raise serializers.ValidationError({"youtube_id": "Collez le lien d'une vidéo YouTube, ou l'adresse d'un fichier vidéo (.mp4 ou .webm)."})


class TaskSerializer(serializers.ModelSerializer):
    status_label = serializers.CharField(source="get_status_display", read_only=True)
    kind_label = serializers.CharField(source="get_kind_display", read_only=True)

    class Meta:
        model = CommunityTask
        fields = ["id", "family_label", "task", "place", "contact", "kind", "kind_label", "due_date", "status",
                  "status_label"]
        read_only_fields = ["id", "family_label", "task", "place", "contact", "kind", "due_date"]


class AccessLogSerializer(serializers.ModelSerializer):
    user_name = serializers.CharField(source="user.__str__", read_only=True)
    user_role = serializers.CharField(source="user.get_role_display", read_only=True)
    action_label = serializers.CharField(read_only=True)
    resource_label = serializers.CharField(read_only=True)

    class Meta:
        model = AccessLog
        fields = ["id", "user_name", "user_role", "action", "action_label", "resource", "resource_label", "object_ref",
                  "created_at"]


class BirthRecordSerializer(AdminMetadataMixin, serializers.ModelSerializer):
    """Fiche de naissance : uniquement ce qui est nécessaire à la démarche d'état civil."""
    admin_fields = frozenset({"id", "reference", "health_structure", "mairie", "status", "status_label", "history",
                              "created_at", "updated_at", "details_hidden"})
    child = ChildMinimalSerializer(read_only=True)
    child_first_name = serializers.CharField(source="child.first_name", read_only=True)
    health_structure = StructureSerializer(read_only=True)
    mairie = StructureSerializer(read_only=True)
    status_label = serializers.CharField(source="get_status_display", read_only=True)
    handled_by_name = serializers.SerializerMethodField()
    details_hidden = serializers.SerializerMethodField()

    class Meta:
        model = BirthRecord
        fields = ["id", "reference", "child", "child_first_name", "health_structure", "mairie", "birth_date", "birth_place",
                  "parent_name", "status", "status_label", "missing_info", "handled_by_name", "details_hidden", "history",
                  "created_at", "updated_at"]

    def get_handled_by_name(self, obj):
        return str(obj.handled_by) if obj.handled_by_id else None

    def get_details_hidden(self, obj):
        """La mairie reçoit d'abord une demande minimale : les détails s'affichent quand un agent l'accepte."""
        req = self.context.get("request")
        return bool(req and req.user.role == Role.MAIRIE and obj.details_hidden)

    def to_representation(self, obj):
        data = super().to_representation(obj)
        if data.get("details_hidden"):
            for k in ("child", "child_first_name", "birth_date", "birth_place", "parent_name", "missing_info"):
                data[k] = None
            data["history"] = [{"status": h["status"], "at": h["at"], "by": h.get("by", ""), "note": ""} for h in data["history"]]
        return data


class ServiceRequestSerializer(AdminMetadataMixin, serializers.ModelSerializer):
    admin_fields = frozenset({"id", "reference", "kind", "kind_label", "to_structure", "wants_new_appointment",
                              "status", "status_label", "history", "created_at", "updated_at"})
    child = ChildMinimalSerializer(read_only=True)
    child_first_name = serializers.SerializerMethodField()
    parent_name = serializers.SerializerMethodField()
    contact = serializers.SerializerMethodField()
    to_structure = StructureSerializer(read_only=True)
    kind_label = serializers.CharField(source="get_kind_display", read_only=True)
    status_label = serializers.CharField(source="get_status_display", read_only=True)
    step_info = serializers.SerializerMethodField()

    class Meta:
        model = ServiceRequest
        fields = ["id", "reference", "kind", "kind_label", "child", "child_first_name", "parent_name", "contact",
                  "to_structure", "category", "message", "wants_new_appointment", "status", "status_label", "reply",
                  "handled_by_name", "child_place", "identity_hidden", "history", "step_info", "created_at", "updated_at"]

    handled_by_name = serializers.SerializerMethodField()
    child_place = serializers.SerializerMethodField()
    identity_hidden = serializers.SerializerMethodField()

    def get_handled_by_name(self, obj):
        return str(obj.handled_by) if obj.handled_by else None

    def get_child_place(self, obj):
        """Quartier, commune et ville, utiles à la sage-femme pour une demande de suivi."""
        c = obj.child
        if obj.kind == ServiceRequest.Kind.SUIVI and c and c.quartier:
            return ", ".join(x for x in (c.quartier, c.commune, c.ville) if x)
        return None

    def get_identity_hidden(self, obj):
        """Demande de suivi : le centre sait d'abord seulement qu'un parent a écrit. Le nom, le contact, le message
        et le profil n'apparaissent qu'à la sage-femme qui accepte la demande."""
        req = self.context.get("request")
        if obj.kind != ServiceRequest.Kind.SUIVI or not req or req.user.role == Role.PARENT:
            return False
        return obj.handled_by_id != req.user.id

    def to_representation(self, obj):
        data = super().to_representation(obj)
        if data.get("identity_hidden"):
            for k in ("child", "child_first_name", "parent_name", "contact", "message", "child_place"):
                data[k] = None
            parent = str(obj.parent)
            data["history"] = [{**h, "by": "Un parent" if h.get("by") == parent else h.get("by", "")}
                               for h in data["history"] or []]
        return data

    def _viewer_is_family(self):
        req = self.context.get("request")
        return bool(req and req.user.role == Role.PARENT)

    # Le service ne voit le prénom et le contact que lorsque la famille a choisi de les transmettre
    def get_child_first_name(self, obj):
        if obj.child and (self._viewer_is_family() or obj.kind == ServiceRequest.Kind.INSCRIPTION):
            return obj.child.first_name
        return None

    def get_parent_name(self, obj):
        if self._viewer_is_family() or obj.kind != ServiceRequest.Kind.REGULARISATION:
            return str(obj.parent)
        return None

    def get_contact(self, obj):
        return obj.contact or None

    def get_step_info(self, obj):
        if not obj.step:
            return None
        return {"title": obj.step.title, "date": obj.step.date, "status": obj.step.status,
                "status_label": obj.step.get_status_display()}


class MessageSerializer(serializers.ModelSerializer):
    sender_name = serializers.SerializerMethodField()
    kind_label = serializers.CharField(source="get_kind_display", read_only=True)

    class Meta:
        model = Message
        fields = ["id", "from_family", "kind", "kind_label", "body", "step", "sender_name", "read_at", "created_at"]

    def get_sender_name(self, obj):
        return str(obj.sender) if obj.sender else "NUNYA KIDS"


class ConversationSerializer(serializers.ModelSerializer):
    structure = StructureSerializer(read_only=True)
    child = ChildMinimalSerializer(read_only=True)
    family_name = serializers.CharField(source="parent.__str__", read_only=True)
    last_message = serializers.SerializerMethodField()
    unread = serializers.SerializerMethodField()

    class Meta:
        model = Conversation
        fields = ["id", "subject", "structure", "child", "family_name", "last_message", "unread", "created_at", "updated_at"]

    def get_last_message(self, obj):
        m = obj.messages.order_by("-created_at").first()
        return MessageSerializer(m).data if m else None

    def get_unread(self, obj):
        req = self.context.get("request")
        family = bool(req and req.user.role == Role.PARENT)
        # non lus = messages venant de l'autre partie, sans date de lecture
        return obj.messages.filter(from_family=not family, read_at__isnull=True).count()
