"""Fonctionnement sans internet : actions rejouées au retour du réseau, sans doublon.

- Chaque action modifiante envoyée par l'application porte un identifiant unique (en-tête X-Client-Id).
  IdempotencyMiddleware garde la réponse des actions réussies : si la même action revient
  (réseau instable, nouvel envoi), elle n'est pas appliquée deux fois.
- POST /api/sync/batch/  rejoue, dans l'ordre où elles ont été faites, les actions mises en attente
  hors connexion. Chaque action passe par la vue habituelle : mêmes règles, mêmes permissions.
- GET  /api/sync/changes/?since=<date ISO>  renvoie ce qui a changé pour l'utilisateur connecté.
"""
import json
from datetime import datetime

from django.db import transaction
from django.http import HttpResponse, JsonResponse
from django.test.client import RequestFactory
from django.urls import Resolver404, resolve
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from rest_framework import permissions
from rest_framework.authentication import TokenAuthentication
from rest_framework.exceptions import APIException, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import ProcessedAction
from .services import log_access

MUTATING = {"POST", "PATCH", "PUT", "DELETE"}
# Ces actions demandent une connexion : elles ne sont jamais rejouées depuis une file d'attente.
NOT_REPLAYABLE = ("/api/auth/", "/api/sync/", "/api/admin/")
MAX_ACTIONS = 100


class Conflict(APIException):
    """La situation a changé depuis l'action faite hors connexion (rendez-vous déplacé, dossier clôturé…)."""
    status_code = 409
    default_detail = "La situation a changé depuis votre action : vérifiez les informations à jour."
    default_code = "conflict"


def _token_user(request):
    header = request.META.get("HTTP_AUTHORIZATION", "")
    if not header.startswith("Token "):
        return None
    try:
        user, _ = TokenAuthentication().authenticate_credentials(header.split(" ", 1)[1].strip())
        return user
    except Exception:  # jeton invalide : la vue renverra elle-même 401
        return None


def _json(response):
    if response.status_code == 204 or not getattr(response, "content", b""):
        return None
    try:
        return json.loads(response.content)
    except (ValueError, TypeError):
        return None


def _replay(done: ProcessedAction):
    if done.response is None:
        resp = HttpResponse(status=done.status_code)
    else:
        resp = JsonResponse(done.response, status=done.status_code, safe=False)
    resp["X-Idempotent-Replay"] = "true"
    return resp


def _remember(client_id, user, method, path, response):
    ProcessedAction.objects.get_or_create(client_id=client_id, defaults={
        "user": user, "method": method, "path": path[:200], "status_code": response.status_code, "response": _json(response),
    })


class IdempotencyMiddleware:
    """Une action portant un X-Client-Id déjà traité renvoie la réponse enregistrée au lieu d'être rejouée."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        client_id = request.META.get("HTTP_X_CLIENT_ID", "").strip()[:64]
        if (not client_id or request.method not in MUTATING or not request.path.startswith("/api/")
                or request.path.startswith(NOT_REPLAYABLE)):
            return self.get_response(request)
        user = _token_user(request)
        if user:
            done = ProcessedAction.objects.filter(client_id=client_id).first()
            if done:
                if done.user_id != user.id:
                    return JsonResponse({"detail": "Identifiant d'action déjà utilisé."}, status=409)
                return _replay(done)
        response = self.get_response(request)
        if user and 200 <= response.status_code < 300:
            _remember(client_id, user, request.method, request.get_full_path(), response)
        return response


def _message(data, status_code):
    if isinstance(data, dict):
        if "detail" in data:
            return str(data["detail"])
        parts = []
        for v in data.values():
            parts.extend(str(x) for x in v) if isinstance(v, list) else parts.append(str(v))
        if parts:
            return " ".join(parts)
    if isinstance(data, list) and data:
        return " ".join(str(x) for x in data)
    return "Action refusée par le serveur." if status_code < 500 else "Erreur du serveur : l'action sera renvoyée plus tard."


class SyncBatchView(APIView):
    """Rejoue un lot d'actions faites hors connexion. Réponse : applied | duplicate | rejected | error par action."""
    factory = RequestFactory()

    def post(self, request):
        actions = request.data.get("actions")
        if not isinstance(actions, list):
            raise ValidationError({"actions": "Liste d'actions attendue."})
        if len(actions) > MAX_ACTIONS:
            raise ValidationError({"actions": f"{MAX_ACTIONS} actions au maximum par envoi."})
        ordered = sorted(actions, key=lambda a: str((a or {}).get("created_at", "")))
        results = [self._apply(request, a) for a in ordered]
        applied = sum(1 for r in results if r["status"] == "applied")
        if applied:
            log_access(request.user, "sync", "sync", f"{applied} action(s)")
        return Response({"results": results, "server_time": timezone.now().isoformat()})

    def _apply(self, request, a):
        a = a if isinstance(a, dict) else {}
        client_id = str(a.get("client_id", "")).strip()[:64]
        method = str(a.get("method", "")).upper()
        path = str(a.get("path", ""))
        result = {"client_id": client_id, "status": "rejected", "http_status": 400, "data": None, "message": ""}
        if not client_id or method not in MUTATING or not path.startswith("/api/") or path.startswith(NOT_REPLAYABLE):
            result["message"] = "Action invalide ou non autorisée hors connexion."
            return result
        done = ProcessedAction.objects.filter(client_id=client_id).first()
        if done:
            if done.user_id != request.user.id:
                result.update(http_status=409, message="Identifiant d'action déjà utilisé.")
                return result
            result.update(status="duplicate", http_status=done.status_code, data=done.response,
                          message="Action déjà reçue : elle n'a pas été appliquée une deuxième fois.")
            return result
        try:
            match = resolve(path.split("?", 1)[0])
        except Resolver404:
            result.update(http_status=404, message="Adresse inconnue.")
            return result
        sub = self.factory.generic(method, path, data=json.dumps(a.get("body") or {}), content_type="application/json",
                                   HTTP_AUTHORIZATION=request.META.get("HTTP_AUTHORIZATION", ""),
                                   HTTP_X_CLIENT_ID=client_id)
        try:
            with transaction.atomic():
                response = match.func(sub, *match.args, **match.kwargs)
                if hasattr(response, "render"):
                    response.render()
                if not 200 <= response.status_code < 300:
                    raise _Rollback(response)
                _remember(client_id, request.user, method, path, response)
        except _Rollback as rb:
            response = rb.response
        except Exception:  # erreur inattendue : l'action reste en attente côté application
            result.update(status="error", http_status=500, message="Erreur du serveur : l'action sera renvoyée plus tard.")
            return result
        data = _json(response)
        if 200 <= response.status_code < 300:
            result.update(status="applied", http_status=response.status_code, data=data, message="")
        elif response.status_code >= 500:
            result.update(status="error", http_status=response.status_code, message=_message(data, response.status_code))
        else:
            result.update(status="rejected", http_status=response.status_code, data=data,
                          message=_message(data, response.status_code))
        return result


class _Rollback(Exception):
    def __init__(self, response):
        self.response = response


def _scoped(viewset_cls, request):
    """Ce que l'utilisateur verrait en liste dans la vue habituelle (mêmes règles de cloisonnement)."""
    view = viewset_cls()
    view.request, view.format_kwarg, view.kwargs, view.args, view.action = request, None, {}, (), "list"
    for perm in view.get_permissions():
        if not perm.has_permission(request, view):
            return None, None
    return view, view.get_queryset()


class SyncChangesView(APIView):
    """Ce qui a changé depuis la dernière synchronisation, limité à ce que l'utilisateur peut voir."""

    def get(self, request):
        from .views import (BirthRecordViewSet, ConversationViewSet, ProAppointmentViewSet, ReferralViewSet,
                            ReminderViewSet, ServiceRequestViewSet, StepViewSet, TaskViewSet)
        since_raw = request.query_params.get("since")
        since = parse_datetime(since_raw) if since_raw else None
        if since_raw and not since:
            raise ValidationError({"since": "Date invalide (format ISO attendu)."})
        if since and timezone.is_naive(since):
            since = timezone.make_aware(since)
        resources = {
            "steps": StepViewSet, "reminders": ReminderViewSet, "referrals": ReferralViewSet, "births": BirthRecordViewSet,
            "requests": ServiceRequestViewSet, "conversations": ConversationViewSet, "appointments": ProAppointmentViewSet,
            "tasks": TaskViewSet,
        }
        out = {}
        for name, cls in resources.items():
            view, qs = _scoped(cls, request)
            if view is None:
                continue
            if since is not None:
                model = qs.model
                field = "updated_at" if any(f.name == "updated_at" for f in model._meta.fields) else None
                if field:
                    qs = qs.filter(**{f"{field}__gte": since})
            out[name] = view.get_serializer(qs, many=True).data
        out["server_time"] = timezone.now().isoformat()
        return Response(out)


class SyncPingView(APIView):
    """Permet à l'application de vérifier que le serveur répond avant de vider sa file d'attente."""
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        return Response({"status": "ok", "server_time": datetime.now(timezone.get_current_timezone()).isoformat()})
