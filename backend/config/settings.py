"""Configuration Django — NUNYA KIDS (prototype Hack4Children 2026).

Les valeurs sensibles sont lues dans l'environnement (voir .env.example).
Base de données : PostgreSQL via DATABASE_URL ; repli SQLite si absent.
"""
import os
from datetime import timedelta
from pathlib import Path

import dj_database_url

BASE_DIR = Path(__file__).resolve().parent.parent

# Fichier backend/.env (facultatif) : une variable déjà définie dans l'environnement garde sa valeur.
if (BASE_DIR / ".env").exists():
    for line in (BASE_DIR / ".env").read_text(encoding="utf-8-sig").splitlines():
        if "=" in line and not line.lstrip().startswith("#"):
            name, value = line.split("=", 1)
            os.environ.setdefault(name.strip(), value.strip())

SECRET_KEY = os.environ.get("DJANGO_SECRET_KEY", "dev-only-change-me-nunya-kids")
DEBUG = os.environ.get("DJANGO_DEBUG", "1") == "1"
ALLOWED_HOSTS = os.environ.get("DJANGO_ALLOWED_HOSTS", "localhost,127.0.0.1").split(",")

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    "rest_framework",
    "corsheaders",
    "core",
]

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "corsheaders.middleware.CorsMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    # Actions hors connexion renvoyées plusieurs fois : appliquées une seule fois (en-tête X-Client-Id)
    "core.parsing.NullCharacterMiddleware",
    "core.sync.IdempotencyMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "config.urls"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

WSGI_APPLICATION = "config.wsgi.application"

DATABASES = {
    "default": dj_database_url.config(
        default=f"sqlite:///{BASE_DIR / 'db.sqlite3'}", conn_max_age=600
    )
}

AUTH_USER_MODEL = "core.User"

AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator", "OPTIONS": {"min_length": 8}},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator",
     "OPTIONS": {"user_attributes": ("username", "display_name", "phone")}},
]

LANGUAGE_CODE = "fr-fr"
TIME_ZONE = "Africa/Lome"
USE_I18N = True
USE_TZ = True

STATIC_URL = "static/"
STATIC_ROOT = BASE_DIR / "staticfiles"
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

REST_FRAMEWORK = {
    "DEFAULT_PARSER_CLASSES": ["core.parsing.ObjectJSONParser"],
    "DEFAULT_AUTHENTICATION_CLASSES": [
        "core.sessions.DeviceAuthentication",
    ],
    "DEFAULT_PERMISSION_CLASSES": ["rest_framework.permissions.IsAuthenticated"],
    "DEFAULT_PAGINATION_CLASS": None,
    # Limitation par adresse IP des points d'entrée d'authentification
    "DEFAULT_THROTTLE_RATES": {
        "auth": os.environ.get("AUTH_THROTTLE_RATE", "20/min"), "assistant": "10/min",
        # Page publique « Prêter ma voix » : par participant, par adresse (partagée par beaucoup de téléphones), inscriptions
        "collect": os.environ.get("COLLECT_THROTTLE_RATE", "60/min"),
        "collect_ip": os.environ.get("COLLECT_IP_THROTTLE_RATE", "600/min"),
        "collect_join": os.environ.get("COLLECT_JOIN_THROTTLE_RATE", "20/min"),
    },
    # Nombre de serveurs intermédiaires (proxy, équilibreur) devant l'API. Sans ce réglage, un faux en-tête
    # X-Forwarded-For suffirait à changer d'adresse et à contourner la limite. 0 = l'API est exposée directement.
    "NUM_PROXIES": int(os.environ.get("DJANGO_NUM_PROXIES", "0" if DEBUG else "1")),
}

# Blocage d'un identifiant après plusieurs échecs de connexion
LOGIN_MAX_FAILURES = int(os.environ.get("LOGIN_MAX_FAILURES", "5"))
LOGIN_LOCK_SECONDS = int(os.environ.get("LOGIN_LOCK_SECONDS", str(15 * 60)))

# Durée d'une connexion sans activité : longue pour les familles, une journée de travail pour les professionnels.
SESSION_IDLE_PARENT = timedelta(days=int(os.environ.get("SESSION_PARENT_DAYS", "60")))
SESSION_IDLE_PRO = timedelta(hours=int(os.environ.get("SESSION_PRO_HOURS", "12")))

# SMS : chemin de la classe d'envoi (core/sms.py). Vide = indisponible (valeur par défaut en production).
SMS_BACKEND = os.environ.get("SMS_BACKEND", "core.sms.ConsoleBackend" if DEBUG else "")
SMS_API_KEY = os.environ.get("SMS_API_KEY", "")
SMS_API_SECRET = os.environ.get("SMS_API_SECRET", "")
SMS_SENDER = os.environ.get("SMS_SENDER", "NUNYA KIDS")  # 11 caractères au plus, à faire valider par le fournisseur
SMS_DAILY_LIMIT = int(os.environ.get("SMS_DAILY_LIMIT", "1000"))
SMS_HOURS = tuple(int(h) for h in os.environ.get("SMS_HOURS", "8-20").split("-"))  # heures d'envoi des rappels
# Modèle de langage de l'assistant (core/assistant.py). Sans clé, l'assistant garde ses réponses habituelles.
LLM_API_KEY = os.environ.get("LLM_API_KEY", "")
LLM_URL = os.environ.get("LLM_URL") or "https://api.groq.com/openai/v1/chat/completions"
LLM_MODEL = os.environ.get("LLM_MODEL") or "openai/gpt-oss-120b"
# Passerelle USSD de l'opérateur : adresse /api/ussd/<secret>/, fermée tant que le secret est vide
USSD_SECRET = os.environ.get("USSD_SECRET", "")
# Code SMS à chaque connexion des professionnels et de l'administration : actif en production dès que les SMS partent.
TWO_FACTOR = os.environ.get("TWO_FACTOR", "1" if SMS_BACKEND and not DEBUG else "0") == "1"
# Site d'administration technique de Django : il ne demande pas de code SMS, donc fermé par défaut en production.
DJANGO_ADMIN_SITE = os.environ.get("DJANGO_ADMIN_SITE", "1" if DEBUG else "0") == "1"

# Données personnelles (loi n° 2019-014). Changer la version demande à chacun un nouvel accord à sa prochaine visite.
PRIVACY_VERSION = "2026-12"
PRIVACY_CONTROLLER = os.environ.get("PRIVACY_CONTROLLER", "")  # nom et adresse du responsable du traitement
PRIVACY_CONTACT = os.environ.get("PRIVACY_CONTACT", "")        # où exercer ses droits (téléphone, adresse électronique)
PRIVACY_HOSTING = os.environ.get("PRIVACY_HOSTING", "")        # hébergeur et pays

# Données de démonstration (seed_demo) : signalées comme fictives dans les indicateurs.
DEMO_DATA = os.environ.get("DEMO_DATA", "1" if DEBUG else "0") == "1"

# Les compteurs d'échecs doivent être communs à tous les processus du serveur : en production ils sont en base
# (table créée par « manage.py createcachetable »).
if DEBUG:
    CACHES = {"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache", "LOCATION": "nunya"}}
else:
    CACHES = {"default": {"BACKEND": "django.core.cache.backends.db.DatabaseCache", "LOCATION": "nunya_cache"}}

CORS_ALLOWED_ORIGINS = os.environ.get(
    "CORS_ALLOWED_ORIGINS", "http://localhost:4200,http://127.0.0.1:4200"
).split(",")
# L'application envoie un identifiant unique avec chaque action (synchronisation hors connexion).
from corsheaders.defaults import default_headers  # noqa: E402

CORS_ALLOW_HEADERS = (*default_headers, "x-client-id")
CORS_EXPOSE_HEADERS = ["X-Idempotent-Replay"]

# --------------------------------------------------------------------------- production
# DJANGO_DEBUG=0 active les protections ci-dessous (HTTPS obligatoire, cookies sécurisés, HSTS).
if not DEBUG:
    if SECRET_KEY.startswith("dev-only"):
        raise RuntimeError("DJANGO_SECRET_KEY doit être défini en production.")
    if SMS_BACKEND.endswith("ConsoleBackend"):
        raise RuntimeError("SMS_BACKEND=ConsoleBackend écrirait les codes dans les journaux du serveur : choisissez un fournisseur.")
    if SMS_BACKEND and not (SMS_API_KEY and SMS_API_SECRET):
        raise RuntimeError("SMS_BACKEND demande les identifiants du fournisseur : SMS_API_KEY et SMS_API_SECRET.")
    if TWO_FACTOR and not SMS_BACKEND:
        raise RuntimeError("TWO_FACTOR=1 demande un fournisseur de SMS (SMS_BACKEND).")
    SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
    SECURE_SSL_REDIRECT = os.environ.get("DJANGO_SSL_REDIRECT", "1") == "1"
    SESSION_COOKIE_SECURE = True
    CSRF_COOKIE_SECURE = True
    SECURE_HSTS_SECONDS = int(os.environ.get("DJANGO_HSTS_SECONDS", "31536000"))
    SECURE_HSTS_INCLUDE_SUBDOMAINS = True
    SECURE_HSTS_PRELOAD = True
    SECURE_CONTENT_TYPE_NOSNIFF = True
    SECURE_REFERRER_POLICY = "same-origin"
    X_FRAME_OPTIONS = "DENY"
    CSRF_TRUSTED_ORIGINS = [o for o in os.environ.get("CSRF_TRUSTED_ORIGINS", "").split(",") if o]
    REST_FRAMEWORK["DEFAULT_RENDERER_CLASSES"] = ["rest_framework.renderers.JSONRenderer"]
