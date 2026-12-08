"""Phrases de l'assistant en éwé et en kabyè, traduites et enregistrées par des personnes qui parlent la langue.

L'administration crée un lien par langue ; la personne l'ouvre sans compte et enregistre. Chaque envoi reste un essai
jusqu'à ce que l'administration le publie : seules les phrases publiées arrivent chez les familles.

Un parent peut aussi donner sa voix depuis l'assistant, quand il choisit l'éwé ou le kabyè (VoiceGift) : après son
accord explicite, il dit une phrase de l'assistant ; l'administration l'écoute, puis peut en faire un essai à publier.
"""
import base64
import re
from datetime import timedelta

from django.core import signing
from django.db import IntegrityError, transaction
from django.http import Http404, HttpResponse
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from rest_framework import permissions
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import Role, Voice, VoiceGift
from .services import log_access
from .views import IsAdminRole

# Mêmes clés que PHRASES dans frontend/src/app/core/assistant/local-voice.ts (vérifié par les tests de l'assistant).
KEYS = """
bienvenue prochaine_etape prochaine_etape_aucune rdv_demain rdv_demain_aucun vaccin_date vaccin_aucune naissance_en_cours
naissance_document naissance_terminee messages_nouveaux messages_aucun regulariser orientation orientation_aucune conseils
rappel_veille presence_confirmee alerte_malade protection avertissement pas_compris hors_connexion carte_prochaine_etape
carte_demain carte_vaccin carte_naissance carte_messages carte_regulariser carte_orientation carte_conseils carte_malade carte_danger
""".split()
LANGUAGES = ("EWE", "KBP")
LINK_SALT, AUDIO_SALT = "nunya.voice.link", "nunya.voice.audio"
LINK_DAYS = 30
MAX_AUDIO = 1_000_000  # une phrase de 10 secondes pèse environ 40 000 octets
AUDIO = re.compile(r"data:(audio/(?:webm|mp4|mpeg|ogg|aac|wav|x-wav|x-m4a|3gpp))(?:;[^,;]+)*;base64,(.+)", re.S)


def read_sound(value):
    """Son envoyé en « data URL » : renvoie (type, octets) ou refuse."""
    found = AUDIO.fullmatch(value) if isinstance(value, str) and len(value) < MAX_AUDIO * 1.4 else None
    if not found:
        raise ValidationError({"audio": "Ce son n'est pas accepté. Il doit être court (30 secondes au plus)."})
    try:
        sound = base64.b64decode(found[2], validate=True)
    except ValueError:
        sound = b""
    if not 0 < len(sound) <= MAX_AUDIO:
        raise ValidationError({"audio": "Ce son est illisible ou trop long."})
    return found[1], sound


def check_language(value) -> str:
    if value not in LANGUAGES:
        raise ValidationError({"language": "Langue inconnue."})
    return value


def version(voice) -> str:
    return str(int(voice.updated_at.timestamp() * 1_000_000))


def describe(voice) -> dict:
    """L'adresse du son est signée et change à chaque enregistrement : elle peut être gardée hors connexion."""
    audio = signing.Signer(salt=AUDIO_SALT).sign(f"{voice.pk}.{version(voice)}") if voice.mime else ""
    return {"key": voice.key, "text": voice.text, "audio": f"voices/audio/{audio}/" if audio else "",
            "speaker": voice.speaker, "published": voice.published, "version": version(voice)}


def latest(language) -> list:
    """Pour chaque phrase : l'essai en attente s'il existe, sinon la version publiée."""
    rows = Voice.objects.filter(language=language).defer("audio").order_by("-published")
    return [describe(v) for v in {v.key: v for v in rows}.values()]


class VoicesView(APIView):
    """Phrases publiées, lues par l'assistant des familles."""
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, language):
        rows = Voice.objects.filter(language=check_language(language), published=True).defer("audio")
        return Response([{k: d[k] for k in ("key", "text", "audio")} for d in map(describe, rows)])


class VoiceAudioView(APIView):
    """Le lecteur audio n'envoie pas de jeton de connexion : la signature de l'adresse donne l'accès."""
    authentication_classes = []
    permission_classes = [permissions.AllowAny]

    def get(self, request, signed):
        try:
            pk = signing.Signer(salt=AUDIO_SALT).unsign(signed).split(".")[0]
        except signing.BadSignature:
            raise Http404
        voice = Voice.objects.filter(pk=pk).exclude(mime="").first()
        if not voice:
            raise Http404
        response = HttpResponse(bytes(voice.audio), content_type=voice.mime)
        response["Cache-Control"] = "private, max-age=31536000, immutable"
        return response


class VoiceStudioView(APIView):
    """Page d'enregistrement, ouverte avec le lien reçu."""
    authentication_classes = []
    permission_classes = [permissions.AllowAny]

    def language(self, token) -> str:
        try:
            return signing.loads(token, salt=LINK_SALT, max_age=LINK_DAYS * 86400)
        except signing.BadSignature:
            raise NotFound("Ce lien n'est plus valable. Demandez-en un nouveau.")

    def get(self, request, token):
        language = self.language(token)
        return Response({"language": language, "phrases": latest(language)})

    def post(self, request, token):
        language, data = self.language(token), request.data
        key, speaker, text, audio = (data.get(k) for k in ("key", "speaker", "text", "audio"))
        if not isinstance(key, str) or key not in KEYS:
            raise ValidationError({"key": "Phrase inconnue."})
        if not isinstance(speaker, str) or not 2 <= len(speaker.strip()) <= 80:
            raise ValidationError({"speaker": "Écrivez votre nom."})
        if data.get("consent") is not True:
            raise ValidationError({"consent": "Votre accord est nécessaire pour enregistrer."})
        changes = {}
        if text is not None:
            if not isinstance(text, str) or len(text) > 400:
                raise ValidationError({"text": "Texte trop long."})
            changes["text"] = text.strip()
        if audio is not None:
            changes["mime"], changes["audio"] = read_sound(audio)
        if not changes:
            raise ValidationError("Rien à enregistrer.")

        with transaction.atomic():
            old = Voice.objects.filter(language=language, key=key, published=True).first()
            start = {"text": old.text, "audio": old.audio, "mime": old.mime, "speaker": old.speaker} if old else {}
            draft, _ = Voice.objects.select_for_update().get_or_create(language=language, key=key, published=False, defaults=start)
            if audio is not None or not draft.speaker:
                changes["speaker"] = speaker.strip()
            for field, value in changes.items():
                setattr(draft, field, value)
            draft.save()
        return Response(describe(draft))


class AdminVoicesView(APIView):
    permission_classes = [IsAdminRole]

    def post(self, request, action):
        language = check_language(request.data.get("language"))
        if action == "link":
            return Response({"token": signing.dumps(language, salt=LINK_SALT)})
        if action == "publish":
            # On ne publie que la version écoutée : un nouvel enregistrement arrivé entre-temps reste à vérifier.
            heard = request.data.get("versions")
            if not isinstance(heard, dict):
                raise ValidationError({"versions": "Choisissez les phrases à publier."})
            with transaction.atomic():
                drafts = Voice.objects.select_for_update().filter(language=language, published=False).defer("audio")
                ready = [v for v in drafts if heard.get(v.key) == version(v)]
                Voice.objects.filter(language=language, published=True, key__in=[v.key for v in ready]).delete()
                Voice.objects.filter(pk__in=[v.pk for v in ready]).update(published=True)
            log_access(request.user, "validate", "voice", f"{language} ({len(ready)})")
            return Response({"published": len(ready)})
        if action == "delete":
            key = request.data.get("key")
            if not isinstance(key, str) or key not in KEYS:
                raise ValidationError({"key": "Phrase inconnue."})
            Voice.objects.filter(language=language, key=key).delete()
            log_access(request.user, "delete", "voice", f"{language} {key}")
            return Response(status=204)
        raise Http404


# --------------------------------------------------------------------------- dons de voix depuis l'assistant
GIFT_SALT = "nunya.voice.gift"
GIFTS_PER_DAY = 40
CLIENT_ID = re.compile(r"[A-Za-z0-9_-]{8,64}")


def gift_data(gift, admin=False) -> dict:
    data = {"id": gift.pk, "client_id": gift.client_id, "language": gift.language, "key": gift.key, "text": gift.text,
            "duration_ms": gift.duration_ms, "status": gift.status, "status_label": gift.get_status_display(),
            "training": gift.consent_training, "recorded_at": gift.recorded_at, "created_at": gift.created_at}
    if admin:  # adresse signée : le lecteur audio n'envoie pas de jeton. Jamais le nom de la famille.
        data["audio"] = f"voices/gifts/audio/{signing.Signer(salt=GIFT_SALT).sign(str(gift.pk))}/"
    return data


def _parent(request):
    if request.user.role != Role.PARENT:
        raise PermissionDenied("Le don de voix depuis l'assistant est réservé aux familles.")
    return request.user


class VoiceGiftsView(APIView):
    """Un parent donne sa voix, après un accord explicite. Le même envoi rejoué (client_id) n'est enregistré qu'une fois."""

    def get(self, request):
        return Response([gift_data(g) for g in _parent(request).voice_gifts.defer("audio")])

    def post(self, request):
        user, data = _parent(request), request.data
        client_id = data.get("client_id")
        if not isinstance(client_id, str) or not CLIENT_ID.fullmatch(client_id):
            raise ValidationError({"client_id": "Identifiant d'envoi invalide."})
        found = user.voice_gifts.filter(client_id=client_id).defer("audio").first()
        if found:
            return Response(gift_data(found))
        if data.get("adult") is not True:
            raise ValidationError({"adult": "Le don de voix est réservé aux personnes de 18 ans ou plus."})
        if data.get("consent") is not True:
            raise ValidationError({"consent": "Votre accord est nécessaire pour donner votre voix."})
        language = check_language(data.get("language"))
        key = data.get("key")
        if not isinstance(key, str) or key not in KEYS:
            raise ValidationError({"key": "Phrase inconnue."})
        text = data.get("text") or ""
        if not isinstance(text, str) or len(text) > 400:
            raise ValidationError({"text": "Texte trop long."})
        duration = data.get("duration_ms")
        duration = duration if isinstance(duration, int) and 0 < duration <= 120_000 else None
        mime, audio = read_sound(data.get("audio"))
        now = timezone.now()
        recorded = parse_datetime(str(data.get("recorded_at") or "")) or now
        if timezone.is_naive(recorded):
            recorded = timezone.make_aware(recorded)
        if user.voice_gifts.filter(created_at__gte=now - timedelta(days=1)).count() >= GIFTS_PER_DAY:
            raise ValidationError("Merci ! Vous avez déjà donné beaucoup de phrases aujourd'hui. Revenez demain.")
        try:
            with transaction.atomic():
                gift = VoiceGift.objects.create(
                    user=user, client_id=client_id, language=language, key=key, text=" ".join(text.split()), audio=audio,
                    mime=mime, duration_ms=duration, consented_at=now, consent_training=data.get("training") is True,
                    recorded_at=min(recorded, now))
        except IntegrityError:  # le même envoi est arrivé deux fois en même temps
            return Response(gift_data(user.voice_gifts.defer("audio").get(client_id=client_id)))
        log_access(user, "create", "voice", f"don {language} {key}")
        return Response(gift_data(gift), status=201)


class VoiceGiftView(APIView):
    """Le parent retire un don : il est effacé tout de suite."""

    def delete(self, request, pk):
        deleted, _ = _parent(request).voice_gifts.filter(pk=pk).delete()
        if not deleted:
            raise NotFound()
        return Response(status=204)


class VoiceGiftAudioView(APIView):
    authentication_classes = []
    permission_classes = [permissions.AllowAny]

    def get(self, request, signed):
        try:
            pk = signing.Signer(salt=GIFT_SALT).unsign(signed)
        except signing.BadSignature:
            raise Http404
        gift = VoiceGift.objects.filter(pk=pk).first()
        if not gift:
            raise Http404
        response = HttpResponse(bytes(gift.audio), content_type=gift.mime)
        response["Cache-Control"] = "private, max-age=3600"
        return response


class AdminVoiceGiftsView(APIView):
    """L'administration écoute les dons, les retient ou les écarte, et peut en faire un essai à publier."""
    permission_classes = [IsAdminRole]

    def get(self, request):
        language = check_language(request.query_params.get("language"))
        gifts = VoiceGift.objects.filter(language=language).defer("audio")[:100]
        log_access(request.user, "list", "voice", f"dons {language}")
        return Response([gift_data(g, admin=True) for g in gifts])

    def post(self, request, pk, action):
        gift = VoiceGift.objects.filter(pk=pk).first()
        if not gift:
            raise NotFound()
        if action == "delete":
            gift.delete()
            log_access(request.user, "delete", "voice", f"don {pk}")
            return Response(status=204)
        if action in ("keep", "reject"):
            gift.status = VoiceGift.Status.KEPT if action == "keep" else VoiceGift.Status.REJECTED
            gift.save(update_fields=["status"])
            log_access(request.user, "update", "voice", f"don {pk}")
            return Response(gift_data(gift, admin=True))
        if action == "use":
            # Devient l'essai à vérifier de cette phrase : il ne part chez les familles qu'après « Publier ».
            if gift.status == VoiceGift.Status.REJECTED:
                raise ValidationError("Ce don a été écarté.")
            with transaction.atomic():
                Voice.objects.update_or_create(language=gift.language, key=gift.key, published=False, defaults={
                    "text": gift.text, "audio": bytes(gift.audio), "mime": gift.mime, "speaker": "Don d'une famille"})
                gift.status = VoiceGift.Status.KEPT
                gift.save(update_fields=["status"])
            log_access(request.user, "update", "voice", f"{gift.language} {gift.key}")
            return Response({"key": gift.key})
        raise Http404
