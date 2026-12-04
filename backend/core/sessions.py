"""Connexions par appareil : une clé par appareil, gardée sous forme d'empreinte, qui expire sans activité."""
import hashlib
import secrets
from datetime import timedelta

from django.conf import settings
from django.utils import timezone
from rest_framework.authentication import TokenAuthentication
from rest_framework.exceptions import AuthenticationFailed, PermissionDenied

from .models import DeviceSession, Role

# Tant que le compte n'est pas finalisé (mot de passe provisoire, téléphone à vérifier), seules ces adresses répondent.
OPEN_DURING_SETUP = ("/api/auth/", "/api/health/", "/api/sync/ping/", "/api/journey-template/")
TOUCH_EVERY = timedelta(minutes=5)  # évite une écriture en base à chaque requête

SYSTEMS = (("Android", "Android"), ("iPhone", "iPhone"), ("iPad", "iPad"), ("Windows", "Windows"), ("Mac OS", "Mac"),
           ("Linux", "Linux"))
BROWSERS = (("Edg", "Edge"), ("OPR", "Opera"), ("SamsungBrowser", "Samsung Internet"), ("Firefox", "Firefox"),
            ("Chrome", "Chrome"), ("Safari", "Safari"))


def _hash(key: str) -> str:
    return hashlib.sha256(key.encode()).hexdigest()


def _idle(user):
    return settings.SESSION_IDLE_PARENT if user.role == Role.PARENT else settings.SESSION_IDLE_PRO


def device_label(request) -> str:
    """« Chrome · Android » : de quoi reconnaître son appareil, sans garder l'adresse IP ni l'en-tête complet."""
    agent = request.META.get("HTTP_USER_AGENT", "")
    names = [next((label for mark, label in table if mark in agent), None) for table in (BROWSERS, SYSTEMS)]
    return " · ".join(n for n in names if n) or "Appareil inconnu"


def mark_seen(user, now=None):
    """Le compte sert encore : il n'est pas effacé pour inactivité (privacy.py)."""
    type(user).objects.filter(pk=user.pk).update(last_seen_at=now or timezone.now(), deletion_notice_at=None)


def open_session(user, request) -> str:
    now = timezone.now()
    user.device_sessions.filter(expires_at__lte=now).delete()
    key = secrets.token_hex(32)
    mark_seen(user, now)
    DeviceSession.objects.create(user=user, key_hash=_hash(key), device=device_label(request), created_at=now,
                                 last_used_at=now, expires_at=now + _idle(user))
    return key


class DeviceAuthentication(TokenAuthentication):
    """En-tête « Authorization: Token <clé> ». `request.auth` est la DeviceSession de l'appareil."""

    def authenticate(self, request):
        found = super().authenticate(request)
        if found and found[0].setup_required and not request.path.startswith(OPEN_DURING_SETUP):
            raise PermissionDenied({"detail": "Terminez d'abord la sécurisation de votre compte (page « Mon compte »).",
                                    "code": "setup_required"})
        return found

    def authenticate_credentials(self, key):
        now = timezone.now()
        session = (DeviceSession.objects.select_related("user", "user__structure")
                   .filter(key_hash=_hash(key), expires_at__gt=now, user__is_active=True).first())
        if not session:
            raise AuthenticationFailed("Votre connexion a expiré. Reconnectez-vous.")
        if now - session.last_used_at > TOUCH_EVERY:
            session.last_used_at, session.expires_at = now, now + _idle(session.user)
            session.save(update_fields=["last_used_at", "expires_at"])
            mark_seen(session.user, now)
        return session.user, session
