"""Envoi de SMS et numéros de téléphone.

Le fournisseur se choisit avec le réglage SMS_BACKEND (chemin Python d'une classe dérivée de SmsBackend).
Sans fournisseur, l'envoi est « indisponible » : l'application le dit clairement au lieu de faire semblant.
"""
import json
import logging
import re
import threading
import unicodedata
import urllib.request
import uuid

from django.conf import settings
from django.core.cache import cache
from django.utils import timezone
from django.utils.module_loading import import_string
from rest_framework.exceptions import APIException

logger = logging.getLogger(__name__)


class SmsUnavailable(APIException):
    status_code = 503
    default_detail = "L'envoi de SMS n'est pas disponible pour le moment. Réessayez plus tard."
    default_code = "sms_unavailable"


class SmsBackend:
    #: vrai si l'envoi passe par le réseau (il peut alors être fait en arrière-plan)
    network = True

    def send(self, phone: str, text: str) -> None:
        raise NotImplementedError


class ConsoleBackend(SmsBackend):
    """Développement : le SMS s'affiche dans le terminal du serveur."""
    network = False

    def send(self, phone, text):
        print(f"[SMS simulé] {phone} : {text}", flush=True)


class MemoryBackend(SmsBackend):
    """Tests : les SMS sont gardés dans `outbox`."""
    network = False
    outbox: list[tuple[str, str]] = []

    def send(self, phone, text):
        self.outbox.append((phone, text))


class HttpBackend(SmsBackend):
    """Fournisseur appelé par une requête JSON. Identifiants : SMS_API_KEY, SMS_API_SECRET ; expéditeur : SMS_SENDER."""
    url = ""
    timeout = 15

    def payload(self, phone, text) -> tuple[dict, dict]:
        """Corps et en-têtes de la requête."""
        raise NotImplementedError

    def accepted(self, data) -> bool:
        raise NotImplementedError

    def send(self, phone, text):
        body, headers = self.payload(phone.lstrip("+"), text)
        request = urllib.request.Request(self.url, data=json.dumps(body).encode(), method="POST",
                                         headers={"Content-Type": "application/json", "Accept": "application/json", **headers})
        with urllib.request.urlopen(request, timeout=self.timeout) as response:
            data = json.load(response)
        if not isinstance(data, dict) or not self.accepted(data):
            raise SmsRejected(str(data.get("status", "")) if isinstance(data, dict) else "")


class SmsRejected(Exception):
    """Le fournisseur a répondu mais refuse le message (crédit épuisé, expéditeur non autorisé…)."""


class KingSmsBackend(HttpBackend):
    """KING SMS PRO (Lomé) : https://kingsmspro.com/doc/index.html"""
    url = "https://edok-api.kingsmspro.com/api/v1/sms/send"

    def payload(self, phone, text):
        return ({"from": settings.SMS_SENDER, "to": phone, "message": text, "type": 0},
                {"APIKEY": settings.SMS_API_KEY, "CLIENTID": settings.SMS_API_SECRET})

    def accepted(self, data):
        return bool(data.get("messageId"))


class ZedekaaBackend(HttpBackend):
    """SMS Zedekaa, NGH CORP (Lomé) : https://extranet.nghcorp.net/api"""
    url = "https://extranet.nghcorp.net/api/send-sms"

    def payload(self, phone, text):
        return ({"from": settings.SMS_SENDER, "to": phone, "text": text, "reference": uuid.uuid4().hex,
                 "api_key": settings.SMS_API_KEY, "api_secret": settings.SMS_API_SECRET}, {})

    def accepted(self, data):
        return str(data.get("status")) == "200"


# Caractères acceptés dans un SMS ordinaire de 160 signes. Un seul autre (« ê », « ’ ») ferait payer deux ou trois SMS.
GSM = set("@£$¥èéùìòÇ\nØøÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿"
          "abcdefghijklmnopqrstuvwxyzäöñüà")
REPLACED = str.maketrans({"’": "'", "‘": "'", "“": '"', "”": '"', "«": '"', "»": '"', "–": "-", "—": "-", "…": "...",
                          "\u00a0": " ", "\u202f": " ", "œ": "oe", "Œ": "OE"})


def to_gsm(text: str) -> str:
    out = []
    for c in text.translate(REPLACED):
        if c not in GSM:
            c = "".join(x for x in unicodedata.normalize("NFD", c) if x in GSM) or "?"
        out.append(c)
    return "".join(out)


def _count_today() -> bool:
    """Plafond quotidien : une erreur ou un abus ne peut pas vider le crédit. Faux quand il est atteint."""
    key = f"sms-day:{timezone.localdate()}"
    sent = cache.get(key, 0)
    if sent >= settings.SMS_DAILY_LIMIT:
        return False
    cache.set(key, sent + 1, 2 * 24 * 3600)
    return True


def available() -> bool:
    return bool(settings.SMS_BACKEND)


def _backend() -> SmsBackend:
    if not available():
        raise SmsUnavailable()
    return import_string(settings.SMS_BACKEND)()


def send(phone: str, text: str) -> None:
    backend = _backend()
    if not _count_today():
        logger.error("Plafond quotidien de SMS atteint (SMS_DAILY_LIMIT)")
        raise SmsUnavailable()
    try:
        backend.send(phone, to_gsm(text))
    except Exception as exc:  # panne du fournisseur : ni le numéro ni le texte (il contient un code) ne sont journalisés
        # (type d'erreur, code HTTP ou statut renvoyé par le fournisseur seulement)
        logger.error("Envoi de SMS impossible (%s %s)", type(exc).__name__,
                     getattr(exc, "code", "") or (exc if isinstance(exc, SmsRejected) else ""))
        raise SmsUnavailable() from exc


def send_in_background(phone: str, text: str) -> None:
    """La durée de la réponse ne révèle pas si un SMS est parti (mot de passe oublié)."""
    def run():
        try:
            send(phone, text)
        except SmsUnavailable:
            pass  # déjà journalisé

    if _backend().network:
        threading.Thread(target=run, daemon=True).start()
    else:
        run()


def normalize_phone(raw) -> str | None:
    """Numéro mobile togolais au format +228XXXXXXXX, ou None. Accepte « 90 12 34 56 », « 00228… », « +228 … »."""
    text = str(raw or "").strip()
    if not re.fullmatch(r"\+?[\d\s.\-()]{8,24}", text):
        return None
    digits = re.sub(r"\D", "", text)
    m = re.fullmatch(r"(?:(?:00)?228)?([79]\d{7})", digits)
    return f"+228{m.group(1)}" if m else None


def phone_hint(phone: str) -> str:
    """Numéro masqué : seuls les deux derniers chiffres restent lisibles."""
    return f"•• •• •• {phone[-2:]}" if phone else ""
