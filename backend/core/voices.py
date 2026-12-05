"""Phrases de l'assistant en éwé et en kabyè, traduites et enregistrées par des personnes qui parlent la langue.

L'administration crée un lien par langue ; la personne l'ouvre sans compte et enregistre. Chaque envoi reste un essai
jusqu'à ce que l'administration le publie : seules les phrases publiées arrivent chez les familles.
"""
import base64
import re

from django.core import signing
from django.db import transaction
from django.http import Http404, HttpResponse
from rest_framework import permissions
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import Voice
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
