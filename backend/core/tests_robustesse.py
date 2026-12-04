"""Une demande mal formée reçoit une réponse claire (400, 403, 404…), jamais une erreur du serveur."""
from unittest import mock

from django.core.cache import cache
from django.core.management import call_command
from django.db import transaction
from django.test import override_settings
from rest_framework.test import APITestCase

from core.models import BirthRecord, Child, Conversation, JourneyStep, Referral, ServiceRequest, Structure, User

BAD = ["abc", None, 10 ** 30, [1], {"a": 1}, chr(0), "é" * 3000]
FIELDS = {
    "children": ["stage", "first_name", "birth_date", "expected_date", "pregnancy_month_input", "consent_sharing"],
    "children/join": ["code"], "children/{child}/declare_birth": ["birth_date", "first_name", "other_babies"],
    "children/{child}/unshare": [], "steps": ["child", "title", "category", "date", "time", "structure"],
    "steps/{step}/confirm_presence": ["expected_date"], "steps/{step}/regularize": ["outcome", "reason", "want_new"],
    "steps/{step}/request_postpone": ["reason"], "reminders/read_all": [],
    "referrals": ["child_code", "to_structure_id", "reason"], "referrals/{referral}/receive": [],
    "pro/appointments": ["child_code", "category", "title", "date", "time"],
    "births": ["child_code", "birth_date", "first_name", "birth_place", "mairie_id", "other_babies"],
    "births/{birth}/transmit": ["mairie_id"], "births/{birth}/advance/receive": ["note"], "births/{birth}/provided": ["note"],
    "requests": ["kind", "to_structure_id", "child", "category", "message", "contact"],
    "requests/{request}/advance/receive": ["reply"],
    "conversations": ["structure_id", "child", "subject", "body"], "conversations/{conv}/send": ["body"],
    "conversations/{conv}/propose": ["title", "category", "date", "time", "place"],
    "structures": ["name", "kind"], "videos": ["title", "youtube_id", "category", "language"], "admin/users": ["username", "role", "display_name", "structure_id"],
    "assistant": ["question", "child", "history"], "admin/voices/publish": ["language", "versions"], "admin/voices/delete": ["language", "key"], "ussd/simulate": ["input", "phone"], "sync/batch": ["actions"],
    "auth/login": ["username", "password", "role"], "auth/login/code": ["challenge", "code"],
    "auth/register": ["display_name", "username", "password", "child_first_name", "child_birth_date", "consent_data"],
    "auth/password": ["current_password", "password"], "auth/password/forgot": ["username"],
    "auth/password/reset": ["challenge", "code", "password"], "auth/phone": ["phone", "current_password"],
    "auth/phone/confirm": ["challenge", "code"], "auth/delete": ["password"],
}
# Valeurs correctes, pour que la demande aille assez loin avant de rencontrer la mauvaise.
GOOD = {
    "stage": "NE", "first_name": "Yao", "birth_date": "2026-11-01", "title": "Pesée", "category": "CONSULTATION", "date": "2027-01-15",
    "child_code": "014", "reason": "Appui", "kind": "SOCIAL", "subject": "Question", "body": "Bonjour", "username": "essi",
    "display_name": "Essi", "password": "Baobab-2026", "child_first_name": "Yao", "child_birth_date": "2026-11-01", "consent_data": True,
    "outcome": "DONE", "input": "1", "role": "SANTE", "name": "Centre", "question": "Bonjour",
    "youtube_id": "https://youtu.be/abcdefghijk", "versions": {},
}
LISTS = ["videos", "children", "steps", "reminders", "contents", "referrals", "pro/appointments", "tasks", "births", "requests", "conversations",
         "structures", "admin/users", "admin/access-logs", "dashboard", "sync/changes", "admin/impact", "auth/me", "journey-template"]
PARAMS = ["child", "status", "kind", "since", "category", "q", "language", "closed", "scope", "direction", "audience", "page"]


@override_settings(SMS_BACKEND="core.sms.MemoryBackend", LOGIN_MAX_FAILURES=10 ** 6)
class RobustesseTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        call_command("seed_demo", "--reset", verbosity=0)
        cls.users = list(User.objects.filter(username__in=["efua", "sante", "sagefemme", "admin"]))
        cls.ids = {"child": Child.objects.get(code="025").pk, "step": JourneyStep.objects.filter(child__code="014").last().pk,
                   "referral": Referral.objects.first().pk, "birth": BirthRecord.objects.first().pk,
                   "request": ServiceRequest.objects.first().pk, "conv": Conversation.objects.first().pk}
        cls.good = {**GOOD, "to_structure_id": Structure.objects.get(kind="SOCIAL").pk, "child": Child.objects.get(code="014").pk,
                    "structure_id": Structure.objects.filter(kind="SANTE").first().pk,
                    "mairie_id": Structure.objects.filter(kind="MAIRIE").first().pk}

    maxDiff = None

    def setUp(self):
        cache.clear()
        self.client.raise_request_exception = False
        self.broken = set()
        patcher = mock.patch("rest_framework.throttling.ScopedRateThrottle.allow_request", return_value=True)
        patcher.start()
        self.addCleanup(patcher.stop)

    def send(self, user, method, path, data, what):
        with transaction.atomic():
            self.client.force_authenticate(user)
            r = getattr(self.client, method)(f"/api/{path}/", data, **({} if method == "get" else {"format": "json"}))
            if r.status_code >= 500 and r.status_code != 503:  # 503 : SMS indisponible, réponse voulue
                self.broken.add(f"{method} {path} {what}")
            transaction.set_rollback(True)

    def test_bad_bodies(self):
        for template, fields in FIELDS.items():
            path = template.format(**self.ids)
            base = {f: self.good[f] for f in fields if f in self.good}
            if template == "births":
                base["child_code"] = "025"  # une grossesse
            for user in [None] if template in ("auth/login", "auth/register") else self.users:
                for body in ([], [1], "texte", 5, None):
                    self.send(user, "post", path, body, f"corps {type(body).__name__}")
                for field in fields:
                    for bad in BAD:
                        self.send(user, "post", path, {**base, field: bad}, f"{field}={str(bad)[:12]!r}")
        self.assertEqual(sorted(self.broken), [])

    def test_bad_filters(self):
        for path in LISTS:
            for user in self.users:
                for param in PARAMS:
                    for bad in ("abc", "9" * 30, chr(0)):
                        self.send(user, "get", path, {param: bad}, f"{param}={bad[:8]!r}")
        self.assertEqual(sorted(self.broken), [])
