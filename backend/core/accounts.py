"""Comptes : connexion, inscription, mot de passe, téléphone et appareils connectés."""
import hashlib
import secrets
import uuid
from datetime import timedelta

from django.conf import settings
from django.contrib.auth import authenticate, get_user_model
from django.core.cache import cache
from django.db import transaction
from django.db.models import F, Q
from django.utils import timezone
from django.utils.crypto import constant_time_compare, salted_hmac
from rest_framework import permissions
from rest_framework.exceptions import APIException, ValidationError
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from . import sms
from .models import OneTimeCode, Role
from .serializers import RegisterSerializer, UserSerializer, check_new_password
from .services import log_access, sync_channels
from .sessions import open_session

User = get_user_model()
Purpose = OneTimeCode.Purpose

CODE_LIFETIME = timedelta(minutes=10)
CODE_MAX_ATTEMPTS = 5
CODE_RESEND_SECONDS = 60
CODE_MAX_PER_DAY = 10  # par usage et par numéro

WRONG_CODE = "Code incorrect ou expiré."
LOCKED_MESSAGE = ("Trop de tentatives de connexion pour cet identifiant. "
                  "Par sécurité, réessayez dans 15 minutes.")
SMS_TEXT = {
    Purpose.PHONE: "pour verifier votre numero",
    Purpose.RESET: "pour changer votre mot de passe",
    Purpose.LOGIN: "pour vous connecter",
}


class TooMany(APIException):
    status_code = 429
    default_detail = "Trop de codes demandés. Réessayez plus tard."


def auth_payload(user, request):
    return {"token": open_session(user, request), "user": UserSerializer(user).data}


# --------------------------------------------------------------------------- échecs et blocage
def _key(prefix: str, identifier: str) -> str:
    # Clé neutre : on ne stocke pas l'identifiant en clair dans le cache.
    return f"{prefix}:" + hashlib.sha256(identifier.lower().encode()).hexdigest()


def _clean(identifier) -> str:
    return str(identifier or "").replace("\x00", "").strip()[:150]


def _canonical(identifier) -> str:
    """Un numéro écrit de plusieurs façons reste un seul identifiant."""
    text = _clean(identifier)
    return sms.normalize_phone(text) or text


def _is_locked(key) -> bool:
    return cache.get(key, 0) >= settings.LOGIN_MAX_FAILURES


def _count_failure(key) -> bool:
    """Compte un échec ; vrai si l'identifiant est maintenant bloqué."""
    failures = cache.get(key, 0) + 1
    cache.set(key, failures, settings.LOGIN_LOCK_SECONDS)
    return failures >= settings.LOGIN_MAX_FAILURES


def find_accounts(identifier) -> list:
    """Comptes désignés par un identifiant ou un numéro. Le numéro vérifié d'un parent passe en premier ;
    un téléphone peut être partagé, c'est alors le mot de passe qui départage."""
    text = _clean(identifier)
    phone = sms.normalize_phone(text)
    found = []
    if phone:
        found += User.objects.filter(role=Role.PARENT, phone=phone, phone_verified_at__isnull=False)
        found += User.objects.filter(username=phone)
    exact = list(User.objects.filter(username=text))
    found += exact or list(User.objects.filter(username__iexact=text)[:1])
    return list({u.pk: u for u in found}.values())


def check_credentials(identifier, password):
    names = [u.username for u in find_accounts(identifier)] or [_clean(identifier)]
    for name in names:  # compte inconnu : authenticate() prend le même temps, la durée ne révèle rien
        user = authenticate(username=name, password=password)
        if user:
            return user
    return None


# --------------------------------------------------------------------------- codes par SMS
def _code_hash(challenge, code) -> str:
    return salted_hmac("nunya.code", f"{challenge}:{code}", algorithm="sha256").hexdigest()


def issue_code(user, purpose, phone, challenge=None, background=False):
    """Envoie un code et renvoie son identifiant. Une deuxième demande dans la minute reprend le code déjà envoyé."""
    now = timezone.now()
    OneTimeCode.objects.filter(created_at__lt=now - timedelta(days=2)).delete()
    recent = user.one_time_codes.filter(purpose=purpose, phone=phone, created_at__gt=now - timedelta(seconds=CODE_RESEND_SECONDS), expires_at__gt=now,
                                        attempts__lt=CODE_MAX_ATTEMPTS).order_by("-created_at").first()
    if recent:
        return recent.id
    today = OneTimeCode.objects.filter(purpose=purpose, created_at__gt=now - timedelta(days=1))
    if today.filter(Q(phone=phone) | Q(user=user)).count() >= CODE_MAX_PER_DAY:
        raise TooMany()
    if not sms.available():
        raise sms.SmsUnavailable()
    user.one_time_codes.filter(purpose=purpose, expires_at__gt=now).update(expires_at=now)
    challenge = challenge or uuid.uuid4()
    code = f"{secrets.randbelow(10 ** 6):06d}"
    OneTimeCode.objects.create(id=challenge, user=user, purpose=purpose, phone=phone,
                               code_hash=_code_hash(challenge, code), expires_at=now + CODE_LIFETIME)
    text = f"NUNYA KIDS : {code} est votre code {SMS_TEXT[purpose]}. Valable 10 minutes. Ne le donnez a personne."
    try:
        (sms.send_in_background if background else sms.send)(phone, text)
    except sms.SmsUnavailable:
        OneTimeCode.objects.filter(pk=challenge).delete()  # rien n'est parti : la personne peut réessayer tout de suite
        raise
    return challenge


def use_code(challenge, code, purpose, user=None, check=None) -> OneTimeCode:
    """Vérifie et consomme un code. Même réponse pour un code faux, expiré, épuisé ou inexistant.

    `check(user)` est appelé quand le code est bon et avant de le consommer. Ne pas appeler dans une transaction :
    son annulation effacerait le compte des essais."""
    error = ValidationError({"code": WRONG_CODE})
    try:
        challenge = uuid.UUID(str(challenge))
    except ValueError:
        raise error
    now = timezone.now()
    live = OneTimeCode.objects.filter(pk=challenge, purpose=purpose, expires_at__gt=now, user__is_active=True)
    if user:
        live = live.filter(user=user)
    # L'essai est compté avant la comparaison : des envois simultanés ne donnent pas d'essais supplémentaires.
    if not live.filter(attempts__lt=CODE_MAX_ATTEMPTS).update(attempts=F("attempts") + 1):
        raise error
    found = OneTimeCode.objects.select_related("user").get(pk=challenge)
    digits = "".join(str(code or "").split())
    if not constant_time_compare(found.code_hash, _code_hash(challenge, digits)):
        raise error
    if check:
        check(found.user)
    if not live.update(expires_at=now):  # déjà utilisé au même instant
        raise error
    return found


# --------------------------------------------------------------------------- connexion
class PublicAuthView(APIView):
    """Points d'entrée sans connexion : limités par adresse IP, et un ancien jeton expiré n'y gêne pas."""
    authentication_classes = []
    permission_classes = [permissions.AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "auth"


def _finish_login(user, request):
    user.last_login = timezone.now()
    user.save(update_fields=["last_login"])
    log_access(user, "login", "session")
    return Response(auth_payload(user, request))


class LoginView(PublicAuthView):
    """Connexion par identifiant (ou numéro de téléphone) et mot de passe.

    Après LOGIN_MAX_FAILURES échecs pour un même identifiant, celui-ci est bloqué
    LOGIN_LOCK_SECONDS secondes (réponse 429), qu'il existe ou non : la réponse ne
    révèle pas si le compte existe. Un throttle par IP complète ce mécanisme.
    Les professionnels confirment ensuite avec un code reçu par SMS (réglage TWO_FACTOR).
    """

    def post(self, request):
        identifier = _canonical(request.data.get("username"))
        key = _key("login-fail", identifier)
        if _is_locked(key):
            return Response({"detail": LOCKED_MESSAGE}, status=429)
        user = check_credentials(request.data.get("username"), str(request.data.get("password") or ""))
        if not user:
            if _count_failure(key):
                return Response({"detail": LOCKED_MESSAGE}, status=429)
            return Response({"detail": "Identifiant ou mot de passe incorrect."}, status=400)
        cache.delete(key)
        expected_role = request.data.get("role")
        if expected_role and expected_role != user.role:
            return Response({"detail": f"Ce compte correspond au rôle « {user.get_role_display()} »."}, status=400)
        if user.needs_two_factor and user.phone_verified_at:
            challenge = issue_code(user, Purpose.LOGIN, user.phone)
            return Response({"code_required": True, "challenge": challenge, "phone_hint": sms.phone_hint(user.phone)})
        return _finish_login(user, request)


class LoginCodeView(PublicAuthView):
    def post(self, request):
        found = use_code(request.data.get("challenge"), request.data.get("code"), Purpose.LOGIN)
        return _finish_login(found.user, request)


class LogoutView(APIView):
    """Déconnecte cet appareil seulement."""

    def post(self, request):
        request.auth.delete()
        return Response(status=204)


class RegisterView(PublicAuthView):
    def post(self, request):
        ser = RegisterSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        user = ser.save()
        log_access(user, "register", "account")
        return Response(auth_payload(user, request), status=201)


class MeView(APIView):
    def get(self, request):
        return Response(UserSerializer(request.user).data)

    def patch(self, request):
        ser = UserSerializer(request.user, data=request.data, partial=True)
        ser.is_valid(raise_exception=True)
        ser.save()
        if "sms_reminders" in ser.validated_data:
            sync_channels(request.user)
        if "ai_answers" in ser.validated_data:  # trace de l'accord ou de son retrait
            log_access(request.user, "ai_on" if request.user.ai_answers else "ai_off", "account")
        return Response(ser.data)


# --------------------------------------------------------------------------- mot de passe
def confirm_password(request, field="current_password"):
    """Redemande le mot de passe avant un changement sensible (téléphone resté ouvert, appareil emprunté)."""
    key = _key("password-fail", str(request.user.pk))
    if _is_locked(key):
        raise TooMany("Trop de tentatives. Par sécurité, réessayez dans 15 minutes.")
    if not request.user.check_password(str(request.data.get(field) or "")):
        _count_failure(key)
        raise ValidationError({field: "Mot de passe actuel incorrect."})
    cache.delete(key)


class PasswordView(APIView):
    """Changer son mot de passe : les autres appareils sont déconnectés, celui-ci reçoit une nouvelle clé."""

    def post(self, request):
        confirm_password(request)
        user, password = request.user, str(request.data.get("password") or "")
        if user.check_password(password):
            raise ValidationError({"password": "Choisissez un mot de passe différent de l'actuel."})
        check_new_password(password, user)
        user.set_password(password)
        user.must_change_password = False
        user.save()
        log_access(user, "password", "account")
        return Response(auth_payload(user, request))


class ForgotPasswordView(PublicAuthView):
    """Envoie un code au téléphone vérifié d'un parent. La réponse est la même si le compte n'existe pas.

    Un professionnel passe par l'administration : un SMS seul ne doit pas ouvrir les dossiers de plusieurs familles.
    """

    def post(self, request):
        if not sms.available():
            raise sms.SmsUnavailable("La récupération par SMS n'est pas disponible pour le moment. "
                                     "Adressez-vous à l'équipe NUNYA KIDS.")
        identifier = _canonical(request.data.get("username"))
        if not identifier:
            raise ValidationError({"username": "Indiquez votre identifiant ou votre numéro de téléphone."})
        # Identifiant de demande et quota sont tenus par identifiant saisi, qu'un compte existe ou non.
        key, quota = _key("forgot", identifier), _key("forgot-day", identifier)
        challenge = cache.get(key)
        if not challenge:
            count = cache.get(quota, 0)
            if count >= CODE_MAX_PER_DAY:
                raise TooMany()
            cache.set(quota, count + 1, 24 * 3600)
            challenge = str(uuid.uuid4())
            user = next((u for u in find_accounts(request.data.get("username"))
                         if u.role == Role.PARENT and u.is_active and u.phone_verified_at), None)
            if user:
                try:
                    issue_code(user, Purpose.RESET, user.phone, challenge=challenge, background=True)
                except TooMany:
                    pass  # silencieux : sinon la réponse révélerait que le compte existe
            cache.set(key, challenge, CODE_RESEND_SECONDS)
        return Response({"challenge": challenge, "detail": "Si un compte famille avec un téléphone vérifié correspond, "
                                                           "un code vient d'être envoyé par SMS."})


class ResetPasswordView(PublicAuthView):
    def post(self, request):
        password = str(request.data.get("password") or "")
        check_new_password(password, None)  # avant le code : un mot de passe trop simple ne compte pas comme un essai
        user = use_code(request.data.get("challenge"), request.data.get("code"), Purpose.RESET,
                        check=lambda u: check_new_password(password, u)).user
        user.set_password(password)
        user.must_change_password = False
        user.save()
        for name in {_canonical(user.username), user.phone}:
            cache.delete(_key("login-fail", name))
        log_access(user, "password_reset", "account")
        return _finish_login(user, request)


# --------------------------------------------------------------------------- téléphone
class PhoneView(APIView):
    """Ajouter ou changer son numéro : un code est envoyé au nouveau numéro."""
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "auth"

    def post(self, request):
        user = request.user
        phone = sms.normalize_phone(request.data.get("phone"))
        if not phone:
            raise ValidationError({"phone": "Indiquez un numéro mobile togolais à 8 chiffres, par exemple 90 12 34 56."})
        # Le numéro sert à récupérer le compte : le remplacer demande le mot de passe.
        if user.phone_verified_at or phone != sms.normalize_phone(user.phone):
            confirm_password(request)
        challenge = issue_code(user, Purpose.PHONE, phone)
        return Response({"challenge": challenge, "phone_hint": sms.phone_hint(phone)})


class PhoneConfirmView(APIView):
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "auth"

    @transaction.atomic
    def _save(self, user, phone):
        if user.role == Role.PARENT:
            # Numéro réattribué ou partagé : il ne retrouve qu'un seul compte famille, le dernier vérifié.
            User.objects.filter(role=Role.PARENT, phone=phone).exclude(pk=user.pk).update(phone_verified_at=None)
        user.phone, user.phone_verified_at = phone, timezone.now()
        user.save(update_fields=["phone", "phone_verified_at"])

    def post(self, request):
        found = use_code(request.data.get("challenge"), request.data.get("code"), Purpose.PHONE, request.user)
        self._save(request.user, found.phone)
        log_access(request.user, "phone", "account")
        return Response(UserSerializer(request.user).data)


# --------------------------------------------------------------------------- appareils
class SessionsView(APIView):
    """GET : appareils connectés. DELETE : déconnecte un appareil, ou tous les autres sans numéro."""

    def get(self, request):
        return Response([{"id": s.id, "device": s.device, "created_at": s.created_at, "last_used_at": s.last_used_at,
                          "current": s.id == request.auth.id}
                         for s in request.user.device_sessions.filter(expires_at__gt=timezone.now())])

    def delete(self, request, pk=None):
        others = request.user.device_sessions.exclude(pk=request.auth.pk)
        (others.filter(pk=pk) if pk else others).delete()
        return Response(status=204)
