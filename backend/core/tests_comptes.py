"""Sécurité des comptes : mots de passe, appareils connectés, codes SMS, double vérification."""
import re
from datetime import timedelta
from unittest import mock

from django.conf import settings
from django.core.cache import cache
from django.core.management import call_command
from django.test import override_settings
from django.utils import timezone
from rest_framework.settings import api_settings
from rest_framework.test import APITestCase

from core.models import AccessLog, DeviceSession, OneTimeCode, Role, Structure, User
from core.sms import MemoryBackend, normalize_phone

PASSWORD = "Baobab-2026"
MEMORY = "core.sms.MemoryBackend"


@override_settings(SMS_BACKEND=MEMORY, TWO_FACTOR=False)
class ComptesTestCase(APITestCase):
    def setUp(self):
        cache.clear()
        MemoryBackend.outbox.clear()

    def make(self, name, role=Role.PARENT, phone="", verified=False, **kw):
        return User.objects.create_user(username=name, password=PASSWORD, role=role, display_name=name.title(), phone=phone,
                                        phone_verified_at=timezone.now() if verified else None,
                                        terms_version=settings.PRIVACY_VERSION, **kw)

    def post(self, path, **body):
        return self.client.post(f"/api/auth/{path}", body, format="json")

    def login(self, name, password=PASSWORD, **extra):
        self.client.credentials()
        return self.client.post("/api/auth/login/", {"username": name, "password": password}, format="json", **extra)

    def use(self, token):
        self.client.credentials(HTTP_AUTHORIZATION=f"Token {token}")

    def enter(self, name, password=PASSWORD):
        r = self.login(name, password)
        self.assertEqual(r.status_code, 200, r.data)
        self.use(r.data["token"])
        return r.data["token"]

    def last_code(self):
        return re.search(r"\b(\d{6})\b", MemoryBackend.outbox[-1][1]).group(1)

    def wrong_code(self):
        return "000000" if self.last_code() != "000000" else "111111"

    def later(self, **delta):
        return mock.patch("django.utils.timezone.now", return_value=timezone.now() + timedelta(**delta))


class MotDePasseTests(ComptesTestCase):
    def register(self, password, username="essi"):
        return self.post("register/", display_name="Essi", username=username, password=password, child_first_name="Yao",
                         child_birth_date="2026-01-10", consent_data=True)

    def test_weak_passwords_refused(self):
        for weak in ("123456", "12345678", "password", "essi2026", "90123456", "court1"):
            r = self.register(weak, "essi2026x")
            self.assertEqual(r.status_code, 400, weak)
            self.assertIn("password", r.data, weak)
        self.assertFalse(User.objects.exists())
        self.assertEqual(self.register(PASSWORD).status_code, 201)

    def test_phone_kept_in_one_form_and_any_writing_logs_in(self):
        self.assertEqual(self.register(PASSWORD, "90 12 34 56").status_code, 201)
        user = User.objects.get()
        self.assertEqual((user.username, user.phone, user.phone_verified_at), ("+22890123456", "+22890123456", None))
        for writing in ("90123456", "+228 90-12-34-56", "00228 90123456"):
            self.assertEqual(self.login(writing).status_code, 200, writing)
        self.assertEqual(self.register(PASSWORD, "90.12.34.56").status_code, 400)

    def test_normalize_phone(self):
        for raw in ("90123456", "+22890123456", "0022890123456", "228 90 12 34 56"):
            self.assertEqual(normalize_phone(raw), "+22890123456")
        for raw in ("akouvi", "", None, "1234", "22123456", "+33612345678", "901234567"):
            self.assertIsNone(normalize_phone(raw))

    def test_login_ignores_case(self):
        self.make("akossiwa")
        self.assertEqual(self.login("Akossiwa").status_code, 200)

    def test_change_password_closes_other_devices(self):
        self.make("afi")
        other = self.enter("afi")
        self.enter("afi")
        self.assertEqual(self.post("password/", current_password="faux", password="Kpalime-2027").status_code, 400)
        self.assertEqual(self.post("password/", current_password=PASSWORD, password="12345678").status_code, 400)
        r = self.post("password/", current_password=PASSWORD, password="Kpalime-2027")
        self.assertEqual(r.status_code, 200, r.data)
        self.use(other)
        self.assertEqual(self.client.get("/api/auth/me/").status_code, 401)
        self.use(r.data["token"])
        self.assertEqual(self.client.get("/api/auth/me/").status_code, 200)

    def test_current_password_cannot_be_guessed(self):
        self.make("afi")
        self.enter("afi")
        for _ in range(5):
            self.post("password/", current_password="faux", password="Kpalime-2027")
        self.assertEqual(self.post("password/", current_password=PASSWORD, password="Kpalime-2027").status_code, 429)

    def test_null_character_is_not_a_server_error(self):
        self.assertEqual(self.login("a\x00b").status_code, 400)


class SessionsTests(ComptesTestCase):
    def test_key_is_not_stored(self):
        self.make("afi")
        token = self.enter("afi")
        self.assertNotIn(token, str(list(DeviceSession.objects.values_list())))

    def test_expiry_depends_on_role_and_slides(self):
        self.make("afi")
        self.make("mairie", Role.MAIRIE)
        pro, parent = self.enter("mairie"), self.enter("afi")
        with self.later(hours=13):
            self.use(pro)
            self.assertEqual(self.client.get("/api/auth/me/").status_code, 401)
        with self.later(days=59):
            self.use(parent)
            self.assertEqual(self.client.get("/api/auth/me/").status_code, 200)
        with self.later(days=118):  # l'utilisation a prolongé la connexion
            self.assertEqual(self.client.get("/api/auth/me/").status_code, 200)
        with self.later(days=180):
            self.assertEqual(self.client.get("/api/auth/me/").status_code, 401)

    def test_list_and_close_devices(self):
        self.make("afi")
        self.make("efua")
        stranger = self.enter("efua")
        stranger_id = DeviceSession.objects.get(user__username="efua").id
        r = self.login("afi", HTTP_USER_AGENT="Mozilla/5.0 (Linux; Android 14) Chrome/120 Mobile Safari/537.36")
        phone = r.data["token"]
        self.enter("afi")
        rows = self.client.get("/api/auth/sessions/").data
        self.assertEqual(len(rows), 2)
        target = next(s for s in rows if not s["current"])
        self.assertEqual(target["device"], "Chrome · Android")
        self.client.delete(f"/api/auth/sessions/{stranger_id}/")
        self.assertEqual(self.client.delete(f"/api/auth/sessions/{target['id']}/").status_code, 204)
        self.assertEqual(self.client.get("/api/auth/me/").status_code, 200)
        self.use(phone)
        self.assertEqual(self.client.get("/api/auth/me/").status_code, 401)
        self.use(stranger)
        self.assertEqual(self.client.get("/api/auth/me/").status_code, 200)

    def test_logout_closes_this_device_only(self):
        self.make("afi")
        first = self.enter("afi")
        self.enter("afi")
        self.assertEqual(self.post("logout/").status_code, 204)
        self.assertEqual(self.client.get("/api/auth/me/").status_code, 401)
        self.use(first)
        self.assertEqual(self.client.get("/api/auth/me/").status_code, 200)

    def test_deactivated_account_is_disconnected(self):
        user = self.make("sante", Role.SANTE)
        self.make("chef", Role.ADMIN)
        token = self.enter("sante")
        self.enter("chef")
        self.client.post(f"/api/admin/users/{user.id}/toggle_active/")
        self.client.post(f"/api/admin/users/{user.id}/toggle_active/")
        self.use(token)
        self.assertEqual(self.client.get("/api/auth/me/").status_code, 401)

    def test_sync_batch_still_works(self):
        self.make("afi")
        self.enter("afi")
        r = self.client.post("/api/sync/batch/", {"actions": [
            {"client_id": "c1", "created_at": "2026-12-01", "method": "POST", "path": "/api/reminders/read_all/", "body": {}}]},
            format="json")
        self.assertEqual(r.data["results"][0]["status"], "applied", r.data)


class TelephoneTests(ComptesTestCase):
    def test_verify_phone(self):
        user = self.make("afi", phone="+22890123456")
        self.enter("afi")
        r = self.post("phone/", phone="90 12 34 56")
        self.assertEqual(r.status_code, 200, r.data)
        self.assertNotIn("1234", r.data["phone_hint"])
        self.assertEqual(MemoryBackend.outbox[-1][0], "+22890123456")
        self.assertEqual(self.post("phone/confirm/", challenge=r.data["challenge"], code=self.wrong_code()).status_code, 400)
        r = self.post("phone/confirm/", challenge=r.data["challenge"], code=self.last_code())
        self.assertTrue(r.data["phone_verified"])
        user.refresh_from_db()
        self.assertIsNotNone(user.phone_verified_at)

    def test_changing_number_needs_password(self):
        self.make("afi", phone="+22890123456", verified=True)
        self.enter("afi")
        self.assertEqual(self.post("phone/", phone="91000000").status_code, 400)
        self.assertEqual(self.post("phone/", phone="91000000", current_password=PASSWORD).status_code, 200)
        self.assertEqual(self.client.patch("/api/auth/me/", {"phone": "+22891000000"}, format="json").data["phone"], "+22890123456")

    def test_code_limits(self):
        self.make("afi", phone="+22890123456")
        self.enter("afi")
        ch = self.post("phone/", phone="90123456").data["challenge"]
        self.assertEqual(self.post("phone/", phone="90123456").data["challenge"], ch)  # pas de second SMS dans la minute
        self.assertEqual(len(MemoryBackend.outbox), 1)
        for _ in range(5):
            self.post("phone/confirm/", challenge=ch, code=self.wrong_code())
        self.assertEqual(self.post("phone/confirm/", challenge=ch, code=self.last_code()).status_code, 400)

    def test_expired_used_or_foreign_code(self):
        self.make("afi", phone="+22890123456")
        self.make("efua")
        token = self.enter("afi")
        ch = self.post("phone/", phone="90123456").data["challenge"]
        self.enter("efua")
        self.assertEqual(self.post("phone/confirm/", challenge=ch, code=self.last_code()).status_code, 400)
        self.use(token)
        with self.later(minutes=11):
            self.assertEqual(self.post("phone/confirm/", challenge=ch, code=self.last_code()).status_code, 400)
        self.assertEqual(self.post("phone/confirm/", challenge=ch, code=self.last_code()).status_code, 200)
        self.assertEqual(self.post("phone/confirm/", challenge=ch, code=self.last_code()).status_code, 400)
        self.assertEqual(self.post("phone/confirm/", challenge="abc", code="1").status_code, 400)

    def test_daily_limit(self):
        user = self.make("afi", phone="+22890123456")
        for _ in range(10):
            OneTimeCode.objects.create(user=user, purpose="PHONE", phone="+22890123456", code_hash="x", expires_at=timezone.now(),
                                       created_at=timezone.now() - timedelta(hours=2))
        self.enter("afi")
        self.assertEqual(self.post("phone/", phone="90123456").status_code, 429)

    def test_number_finds_only_the_last_verified_family(self):
        old = self.make("ancien", phone="+22890123456", verified=True)
        self.make("nouveau", phone="+22890123456")
        self.enter("nouveau")
        ch = self.post("phone/", phone="90123456").data["challenge"]
        self.post("phone/confirm/", challenge=ch, code=self.last_code())
        old.refresh_from_db()
        self.assertIsNone(old.phone_verified_at)

    def test_no_sms_provider(self):
        self.make("afi", phone="+22890123456")
        self.enter("afi")
        with override_settings(SMS_BACKEND=""):
            self.assertEqual(self.post("phone/", phone="90123456").status_code, 503)
            self.assertEqual(self.post("password/forgot/", username="afi").status_code, 503)

    def test_provider_failure_lets_retry(self):
        self.make("afi", phone="+22890123456")
        self.enter("afi")
        with mock.patch.object(MemoryBackend, "send", side_effect=OSError("réseau")), self.assertLogs("core.sms") as logs:
            self.assertEqual(self.post("phone/", phone="90123456").status_code, 503)
        self.assertNotIn("90123456", str(logs.output))
        self.assertEqual(self.post("phone/", phone="90123456").status_code, 200)


class MotDePasseOublieTests(ComptesTestCase):
    def test_reset(self):
        self.make("afi", phone="+22890123456", verified=True)
        old = self.enter("afi")
        self.client.credentials()
        for _ in range(5):
            self.login("afi", "faux")
        ch = self.post("password/forgot/", username="90 12 34 56").data["challenge"]
        code = self.last_code()
        self.assertEqual(self.post("password/reset/", challenge=ch, code=code, password="123").status_code, 400)
        r = self.post("password/reset/", challenge=ch, code=code, password="Kpalime-2027")
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(self.login("afi", "Kpalime-2027").status_code, 200)  # blocage levé
        self.use(old)
        self.assertEqual(self.client.get("/api/auth/me/").status_code, 401)

    def test_wrong_codes_are_counted(self):
        self.make("afi", phone="+22890123456", verified=True)
        ch = self.post("password/forgot/", username="afi").data["challenge"]
        for _ in range(5):
            self.post("password/reset/", challenge=ch, code=self.wrong_code(), password="Kpalime-2027")
        r = self.post("password/reset/", challenge=ch, code=self.last_code(), password="Kpalime-2027")
        self.assertEqual(r.status_code, 400)

    def test_same_answer_for_everyone(self):
        self.make("afi", phone="+22890123456", verified=True)
        self.make("efua", phone="+22891000000")  # numéro non vérifié
        self.make("sante", Role.SANTE, phone="+22892000000", verified=True)
        answers = [self.post("password/forgot/", username=u) for u in ("afi", "efua", "sante", "inconnu")]
        self.assertEqual({r.status_code for r in answers}, {200})
        self.assertEqual(len({r.data["detail"] for r in answers}), 1)
        self.assertEqual(len({r.data["challenge"] for r in answers}), 4)
        self.assertEqual([p for p, _ in MemoryBackend.outbox], ["+22890123456"])
        # même compte désigné autrement : la réponse ne relie pas l'identifiant au numéro
        self.assertNotIn(self.post("password/forgot/", username="90123456").data["challenge"],
                         [r.data["challenge"] for r in answers])


@override_settings(TWO_FACTOR=True)
class DoubleVerificationTests(ComptesTestCase):
    def test_pro_login_needs_code(self):
        self.make("mairie", Role.MAIRIE, phone="+22890123456", verified=True)
        r = self.login("mairie")
        self.assertTrue(r.data["code_required"])
        self.assertNotIn("token", r.data)
        self.assertFalse(DeviceSession.objects.exists())
        ch = r.data["challenge"]
        self.assertEqual(self.post("login/code/", challenge=ch, code=self.wrong_code()).status_code, 400)
        r = self.post("login/code/", challenge=ch, code=self.last_code())
        self.use(r.data["token"])
        self.assertEqual(self.client.get("/api/births/").status_code, 200)

    def test_code_of_another_purpose_is_refused(self):
        self.make("afi", phone="+22890123456", verified=True)
        ch = self.post("password/forgot/", username="afi").data["challenge"]
        self.assertEqual(self.post("login/code/", challenge=ch, code=self.last_code()).status_code, 400)

    def test_parent_logs_in_directly(self):
        self.make("afi", phone="+22890123456", verified=True)
        self.assertIn("token", self.login("afi").data)

    def test_first_login_must_secure_account(self):
        self.make("chef", Role.ADMIN, phone="+22899000000", verified=True)
        ch = self.login("chef").data["challenge"]
        self.use(self.post("login/code/", challenge=ch, code=self.last_code()).data["token"])
        mairie = Structure.objects.create(name="Mairie", kind="MAIRIE")
        temp = self.client.post("/api/admin/users/", {"display_name": "Mairie", "username": "mairie.b", "role": "MAIRIE",
                                                      "structure_id": mairie.id}, format="json").data["temporary_password"]
        r = self.login("mairie.b", temp)
        self.assertEqual(r.data["user"]["setup_required"], ["password", "phone", "terms"])
        self.use(r.data["token"])
        r = self.client.get("/api/births/")
        self.assertEqual((r.status_code, r.data["code"]), (403, "setup_required"))
        # la file hors connexion ne contourne pas la règle
        self.assertEqual(self.client.post("/api/sync/batch/", {"actions": []}, format="json").status_code, 403)
        self.use(self.post("password/", current_password=temp, password=PASSWORD).data["token"])
        self.assertEqual(self.client.get("/api/births/").status_code, 403)
        self.assertEqual(self.post("phone/", phone="90123456").status_code, 400)
        ch = self.post("phone/", phone="90123456", current_password=PASSWORD).data["challenge"]
        self.assertEqual(self.post("phone/confirm/", challenge=ch, code=self.last_code()).data["setup_required"], ["terms"])
        self.assertEqual(self.client.get("/api/births/").status_code, 403)
        self.assertEqual(self.post("terms/").data["setup_required"], [])
        self.assertEqual(self.client.get("/api/births/").status_code, 200)


class AdministrationTests(ComptesTestCase):
    def reset(self, user):
        return self.client.post(f"/api/admin/users/{user.id}/reset_password/")

    def test_reset_access(self):
        pro = self.make("sante", Role.SANTE, phone="+22890123456", verified=True)
        boss, other = self.make("chef", Role.ADMIN), self.make("chef2", Role.ADMIN)
        family, unverified = self.make("afi", phone="+22891000000", verified=True), self.make("efua")
        old = self.enter("sante")
        self.assertEqual(self.reset(boss).status_code, 403)
        self.enter("chef")
        self.assertEqual(self.reset(other).status_code, 400)
        self.assertEqual(self.reset(family).status_code, 400)
        self.assertEqual(self.reset(unverified).status_code, 200)
        r = self.reset(pro)
        temp = r.data["temporary_password"]
        self.assertFalse(AccessLog.objects.filter(object_ref__contains=temp).exists())
        self.use(old)
        self.assertEqual(self.client.get("/api/auth/me/").status_code, 401)
        self.assertEqual(self.login("sante", temp).data["user"]["setup_required"], ["password"])

    def test_family_phone_hidden_from_admin(self):
        self.make("afi", phone="+22891000000")
        self.make("chef", Role.ADMIN)
        self.enter("chef")
        self.assertNotIn("+22891000000", str(self.client.get("/api/admin/users/").data))

    def test_changepassword_command_disconnects(self):
        self.make("chef", Role.ADMIN)
        self.enter("chef")
        with mock.patch("getpass.getpass", return_value="Kpalime-2027"):
            call_command("changepassword", "chef", verbosity=0, stdout=mock.Mock())
        self.assertEqual(self.client.get("/api/auth/me/").status_code, 401)

    def test_first_admin_from_command_line(self):
        User.objects.create_superuser("racine", password=PASSWORD)
        self.enter("racine")
        self.post("terms/")
        self.assertEqual(self.client.get("/api/admin/users/").status_code, 200)


class LimiteParAdresseTests(ComptesTestCase):
    def test_fake_forwarded_address_does_not_bypass_limit(self):
        blocked = 0
        for i in range(30):
            r = self.client.post("/api/auth/login/", {"username": f"u{i}", "password": "x"}, format="json",
                                 HTTP_X_FORWARDED_FOR=f"10.0.0.{i}")
            blocked += r.status_code == 429
        self.assertEqual(api_settings.NUM_PROXIES, 0)
        self.assertEqual(blocked, 10)
