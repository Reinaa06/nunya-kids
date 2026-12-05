"""« Prêter ma voix » : page publique, sans compte, pour réunir des phrases et des voix en éwé et en kabyè.

Chacun peut écrire des phrases dans sa langue, lire à voix haute celles des autres et vérifier leurs envois.
Un élément est validé après deux avis favorables d'autres participants (et plus d'avis favorables que défavorables) ;
il est écarté après deux avis défavorables. Rien n'est traduit par une machine.

Deux accords distincts :
- obligatoire : les envois sont écoutés par les participants et l'équipe, et les phrases de l'assistant validées
  peuvent être reprises dans l'assistant des familles (après écoute par l'administration) ;
- facultatif et retirable : servir plus tard à entraîner une intelligence artificielle. Seuls les éléments validés
  des participants qui l'ont accepté entrent dans l'export.

Le navigateur garde un code secret (en-tête X-Contributor) ; le serveur n'en garde que l'empreinte. Le participant
peut effacer à tout moment tout ce qu'il a envoyé.
"""
import csv
import hashlib
import io
import re
import secrets
import zipfile

from django.core import signing
from django.db import IntegrityError, transaction
from django.db.models import Count, Exists, F, OuterRef, Q
from django.http import Http404, HttpResponse
from django.utils import timezone
from rest_framework import permissions
from rest_framework.exceptions import NotAuthenticated, NotFound, ValidationError
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle, SimpleRateThrottle
from rest_framework.views import APIView

from .models import Contributor, Recording, Review, Sentence, Voice
from .services import log_access
from .views import IsAdminRole
from .voices import KEYS, LANGUAGES, check_language, read_sound

AUDIO_SALT = "nunya.collect.audio"
NEEDED = 2  # avis nécessaires pour valider ou écarter
LINK = re.compile(r"https?:|www\.|@|\.(com|org|net|tg)\b", re.I)


def votes(qs):
    return qs.annotate(ok=Count("reviews", filter=Q(reviews__agree=True), distinct=True),
                       ko=Count("reviews", filter=Q(reviews__agree=False), distinct=True))


def status(item) -> str:
    if item.ok >= NEEDED and item.ok > item.ko:
        return "valide"
    if item.ko >= NEEDED and item.ko > item.ok:
        return "ecarte"
    return "attente"


def validated(qs):
    return votes(qs).filter(ok__gte=NEEDED, ok__gt=F("ko"))


def not_rejected(qs):
    return votes(qs).exclude(ko__gte=NEEDED, ko__gt=F("ok"))


def undecided(qs):
    return not_rejected(qs).exclude(ok__gte=NEEDED, ok__gt=F("ko"))


def audio_url(rec) -> str:
    return f"collect/audio/{signing.Signer(salt=AUDIO_SALT).sign(str(rec.pk))}/"


def sentence_data(s) -> dict:
    return {"id": s.pk, "text": s.text, "french": s.french, "key": s.key}


def text_field(data, name, required=True, size=200) -> str:
    value = data.get(name, "")
    if not isinstance(value, str):
        raise ValidationError({name: "Texte attendu."})
    value = " ".join(value.split())
    if required and len(value) < 2:
        raise ValidationError({name: "Écrivez au moins quelques mots."})
    if len(value) > size:
        raise ValidationError({name: f"{size} caractères au plus."})
    if LINK.search(value):
        raise ValidationError({name: "Pas d'adresse internet ni de courriel."})
    return value


class PerContributorThrottle(SimpleRateThrottle):
    """Limite par participant : beaucoup de téléphones partagent la même adresse chez l'opérateur."""
    scope = "collect"

    def get_cache_key(self, request, view):
        secret = request.headers.get("X-Contributor", "")
        ident = hashlib.sha256(secret.encode()).hexdigest() if secret else self.get_ident(request)
        return self.cache_format % {"scope": self.scope, "ident": ident}


class PerAddressThrottle(SimpleRateThrottle):
    """Plafond large par adresse, contre les envois automatiques."""
    scope = "collect_ip"

    def get_cache_key(self, request, view):
        return self.cache_format % {"scope": self.scope, "ident": self.get_ident(request)}


class Public(APIView):
    """Sans compte : le code secret du navigateur désigne le participant."""
    authentication_classes = []
    permission_classes = [permissions.AllowAny]
    throttle_classes = [PerContributorThrottle, PerAddressThrottle]

    def me(self, request) -> Contributor:
        secret = request.headers.get("X-Contributor", "")
        found = Contributor.objects.filter(secret_hash=hashlib.sha256(secret.encode()).hexdigest()).first() if secret else None
        if not found:
            raise NotAuthenticated("Ouvrez à nouveau la page « Prêter ma voix » pour participer.")
        return found


def profile(c: Contributor) -> dict:
    recordings = votes(c.recordings.all())
    return {"language": c.language, "name": c.name, "training": c.consent_training,
            "recordings": recordings.count(), "sentences": c.sentences.count(), "reviews": c.reviews.count(),
            "validated": sum(status(r) == "valide" for r in recordings.defer("audio"))}


class JoinView(Public):
    throttle_classes = [ScopedRateThrottle, PerAddressThrottle]
    throttle_scope = "collect_join"

    def post(self, request):
        data = request.data
        if data.get("adult") is not True:
            raise ValidationError({"adult": "Cette page est réservée aux personnes de 18 ans ou plus."})
        if data.get("consent") is not True:
            raise ValidationError({"consent": "Votre accord est nécessaire pour participer."})
        secret = secrets.token_urlsafe(32)
        c = Contributor.objects.create(
            secret_hash=hashlib.sha256(secret.encode()).hexdigest(), language=check_language(data.get("language")),
            name=text_field(data, "name", required=False, size=40), consent_training=data.get("training") is True)
        return Response({"secret": secret, **profile(c)}, status=201)


class MeView(Public):
    def get(self, request):
        return Response(profile(self.me(request)))

    def patch(self, request):
        c, data = self.me(request), request.data
        if "training" in data:
            if not isinstance(data["training"], bool):
                raise ValidationError({"training": "Oui ou non."})
            c.consent_training = data["training"]
        if "language" in data:
            c.language = check_language(data["language"])
        if "name" in data:
            c.name = text_field(data, "name", required=False, size=40)
        c.save()
        return Response(profile(c))

    def delete(self, request):
        """Efface le participant et tout ce qu'il a envoyé (phrases, voix, avis)."""
        self.me(request).delete()
        return Response(status=204)


class NextView(Public):
    def get(self, request):
        c, task = self.me(request), request.query_params.get("task")
        mine = Q(contributor=c)
        if task == "read":
            # Phrase d'un autre participant, non écartée, pas encore lue par moi ; la moins lue d'abord.
            qs = not_rejected(Sentence.objects.filter(language=c.language).exclude(mine)).exclude(recordings__contributor=c)
            found = qs.annotate(read=Count("recordings", distinct=True)).order_by("read", "?").first()
            return Response({"sentence": sentence_data(found) if found else None})
        if task == "review":
            done = Review.objects.filter(contributor=c)
            rec = undecided(Recording.objects.filter(language=c.language).exclude(mine).exclude(
                pk__in=done.exclude(recording=None).values("recording"))).select_related("sentence").defer("audio").order_by("?").first()
            if rec:
                return Response({"type": "recording", "id": rec.pk, "audio": audio_url(rec), "sentence": sentence_data(rec.sentence)})
            s = undecided(Sentence.objects.filter(language=c.language).exclude(mine).exclude(
                pk__in=done.exclude(sentence=None).values("sentence"))).order_by("?").first()
            return Response({"type": "sentence", "id": s.pk, "sentence": sentence_data(s)} if s else {"type": None})
        if task == "write":
            # Phrases de l'assistant pas encore traduites dans cette langue (ou dont la traduction a été écartée).
            done = set(not_rejected(Sentence.objects.filter(language=c.language).exclude(key="")).values_list("key", flat=True))
            return Response({"keys": [k for k in KEYS if k not in done]})
        raise ValidationError({"task": "Tâche inconnue."})


class ContributeView(Public):
    def post(self, request, kind):
        c, data = self.me(request), request.data
        if kind == "sentences":
            key = data.get("key") or ""
            if key and key not in KEYS:
                raise ValidationError({"key": "Phrase inconnue."})
            text = text_field(data, "text")
            if Sentence.objects.filter(language=c.language, text__iexact=text).exists():
                raise ValidationError({"text": "Cette phrase a déjà été proposée. Merci, essayez-en une autre."})
            s = Sentence.objects.create(language=c.language, contributor=c, text=text, key=key,
                                        french=text_field(data, "french", required=False))
            return Response(sentence_data(s), status=201)
        if kind == "recordings":
            s = Sentence.objects.filter(pk=data.get("sentence"), language=c.language).first()
            if not s:
                raise ValidationError({"sentence": "Phrase introuvable."})
            mime, audio = read_sound(data.get("audio"))
            rec, _ = Recording.objects.update_or_create(contributor=c, sentence=s, defaults={
                "language": c.language, "mime": mime, "audio": audio, "created_at": timezone.now()})
            rec.reviews.all().delete()  # nouvel enregistrement : nouveaux avis
            return Response({"id": rec.pk}, status=201)
        if kind == "reviews":
            if not isinstance(data.get("agree"), bool):
                raise ValidationError({"agree": "Oui ou non."})
            target = {}
            if data.get("recording"):
                target["recording"] = Recording.objects.filter(pk=data["recording"], language=c.language).exclude(contributor=c).defer("audio").first()
            elif data.get("sentence"):
                target["sentence"] = Sentence.objects.filter(pk=data["sentence"], language=c.language).exclude(contributor=c).first()
            if not target or not all(target.values()):
                raise ValidationError("Élément introuvable.")
            try:
                with transaction.atomic():
                    Review.objects.create(contributor=c, agree=data["agree"], **target)
            except IntegrityError:
                raise ValidationError("Vous avez déjà donné votre avis.")
            return Response(status=201)
        raise Http404


class AudioView(APIView):
    """Le lecteur audio n'envoie pas d'en-tête : la signature de l'adresse donne l'accès."""
    authentication_classes = []
    permission_classes = [permissions.AllowAny]

    def get(self, request, signed):
        try:
            pk = signing.Signer(salt=AUDIO_SALT).unsign(signed)
        except signing.BadSignature:
            raise Http404
        rec = Recording.objects.filter(pk=pk).first()
        if not rec:
            raise Http404
        response = HttpResponse(bytes(rec.audio), content_type=rec.mime)
        response["Cache-Control"] = "private, max-age=86400"
        return response


def stats() -> dict:
    out = {}
    for lang in LANGUAGES:
        out[lang] = {
            "contributors": Contributor.objects.filter(language=lang).count(),
            "sentences": Sentence.objects.filter(language=lang).count(),
            "recordings": Recording.objects.filter(language=lang).count(),
            "validated": validated(Recording.objects.filter(language=lang)).count(),
        }
    return out


class StatsView(APIView):
    authentication_classes = []
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        return Response(stats())


class AdminCollectView(APIView):
    permission_classes = [IsAdminRole]

    def get(self, request):
        language = check_language(request.query_params.get("language"))
        recs = votes(Recording.objects.filter(language=language)).select_related("sentence", "contributor").defer("audio")[:60]
        sents = votes(Sentence.objects.filter(language=language)).select_related("contributor")[:60]
        log_access(request.user, "list", "collect", language)
        return Response({
            "stats": stats(),
            "recordings": [{"id": r.pk, "audio": audio_url(r), "sentence": sentence_data(r.sentence), "status": status(r),
                            "ok": r.ok, "ko": r.ko, "speaker": r.contributor.name, "training": r.contributor.consent_training,
                            "created_at": r.created_at} for r in recs],
            "sentences": [{**sentence_data(s), "status": status(s), "ok": s.ok, "ko": s.ko, "author": s.contributor.name,
                           "created_at": s.created_at} for s in sents],
        })

    def post(self, request, action):
        data = request.data
        if action == "delete":
            model = {"recording": Recording, "sentence": Sentence}.get(data.get("type"))
            if not model:
                raise ValidationError({"type": "Type inconnu."})
            deleted, _ = model.objects.filter(pk=data.get("id")).delete()
            if not deleted:
                raise NotFound()
            log_access(request.user, "delete", "collect", f"{data['type']} {data.get('id')}")
            return Response(status=204)
        if action == "use":
            # Reprend dans l'assistant une phrase de l'assistant traduite et lue par des participants, toutes deux validées.
            rec = votes(Recording.objects.select_related("sentence", "contributor")).filter(pk=data.get("recording")).first()
            if not rec or not rec.sentence.key:
                raise ValidationError({"recording": "Seule une phrase de l'assistant peut être reprise."})
            sentence = votes(Sentence.objects.filter(pk=rec.sentence_id)).first()
            if status(rec) != "valide" or status(sentence) != "valide":
                raise ValidationError({"recording": "La phrase et la voix doivent d'abord être validées par les participants."})
            Voice.objects.update_or_create(language=rec.language, key=rec.sentence.key, published=False, defaults={
                "text": rec.sentence.text, "audio": bytes(rec.audio), "mime": rec.mime,
                "speaker": rec.contributor.name or "Participant à la collecte"})
            log_access(request.user, "update", "voice", f"{rec.language} {rec.sentence.key}")
            return Response({"key": rec.sentence.key})
        raise Http404


class ExportView(APIView):
    """Archive pour un futur entraînement : uniquement les éléments validés des participants qui l'ont accepté."""
    permission_classes = [IsAdminRole]

    def get(self, request):
        language = check_language(request.query_params.get("language"))
        consenting = Q(contributor__consent_training=True)
        sents = validated(Sentence.objects.filter(consenting, language=language))
        recs = validated(Recording.objects.filter(consenting, language=language).filter(
            Exists(validated(Sentence.objects.filter(pk=OuterRef("sentence"))))
        )).select_related("sentence")
        buffer = io.BytesIO()
        ext = {"audio/webm": "webm", "audio/ogg": "ogg", "audio/mp4": "m4a", "audio/x-m4a": "m4a", "audio/mpeg": "mp3",
               "audio/aac": "aac", "audio/wav": "wav", "audio/x-wav": "wav", "audio/3gpp": "3gp"}
        with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as z:
            rows = io.StringIO()
            w = csv.writer(rows)
            w.writerow(["fichier", "phrase", "sens_en_francais", "cle_assistant", "participant", "avis_favorables", "avis_defavorables", "date"])
            for r in recs:
                name = f"audio/{r.pk}.{ext.get(r.mime, 'audio')}"
                z.writestr(name, bytes(r.audio))
                w.writerow([name, r.sentence.text, r.sentence.french, r.sentence.key, f"P{r.contributor_id}", r.ok, r.ko, r.created_at.date()])
            z.writestr("enregistrements.csv", rows.getvalue())
            rows = io.StringIO()
            w = csv.writer(rows)
            w.writerow(["phrase", "sens_en_francais", "cle_assistant", "participant", "avis_favorables", "avis_defavorables"])
            for s in sents:
                w.writerow([s.text, s.french, s.key, f"P{s.contributor_id}", s.ok, s.ko])
            z.writestr("phrases.csv", rows.getvalue())
            z.writestr("LISEZMOI.txt", "Collecte NUNYA KIDS « Prêter ma voix ».\nSeuls figurent les éléments validés par au moins deux "
                       "participants, envoyés par des personnes majeures qui ont accepté l'usage pour l'entraînement d'une IA.\n"
                       "Les participants sont désignés par un numéro (P…), jamais par leur nom.\nUn participant peut retirer son "
                       "accord à tout moment : refaites l'export avant chaque usage et effacez les anciennes copies.\n")
        log_access(request.user, "export", "collect", language)
        response = HttpResponse(buffer.getvalue(), content_type="application/zip")
        response["Content-Disposition"] = f'attachment; filename="collecte-{language.lower()}-{timezone.localdate()}.zip"'
        return response
