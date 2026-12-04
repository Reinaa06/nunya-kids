"""Premier filtre des demandes : ce qui est mal formé est refusé avant d'atteindre les vues."""
from django.http import JsonResponse
from rest_framework.exceptions import ParseError
from rest_framework.parsers import JSONParser


class ObjectJSONParser(JSONParser):
    """L'API attend toujours un objet JSON. Le caractère nul n'existe pas dans PostgreSQL."""

    def parse(self, stream, media_type=None, parser_context=None):
        data = super().parse(stream, media_type, parser_context)
        if not isinstance(data, dict) or _has_null(data):
            raise ParseError("Demande mal formée.")
        return data


def _has_null(value) -> bool:
    if isinstance(value, str):
        return "\x00" in value
    if isinstance(value, dict):
        return any(_has_null(k) or _has_null(v) for k, v in value.items())
    return isinstance(value, list) and any(_has_null(v) for v in value)


class NullCharacterMiddleware:
    """Même règle pour les filtres placés dans l'adresse."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        if "%00" in request.META.get("QUERY_STRING", "") or "\x00" in request.path:
            return JsonResponse({"detail": "Demande mal formée."}, status=400)
        return self.get_response(request)
