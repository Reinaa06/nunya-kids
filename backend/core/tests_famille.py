"""Bloc « services réels » : SMS, rappels automatiques, USSD, jumeaux, deuxième parent, arrêt d'un suivi."""
import io
import json
import urllib.error
from datetime import date, datetime, timedelta
from unittest import mock

from django.core.cache import cache
from django.test import SimpleTestCase, override_settings
from django.utils import timezone
from rest_framework.test import APITestCase

from core import sms
from core.models import (BirthRecord, Category, Child, CommunityTask, JourneyStep, Reminder, Role, SmsDelivery,
                         Structure, User)
from core.reminders import send_due
from core.services import build_default_journey, create_referral, remind, schedule_reminder
from core.sms import MemoryBackend, to_gsm

TODAY = date.today()
TOMORROW = TODAY + timedelta(days=1)


def at(hour, day=TODAY):
    return timezone.make_aware(datetime(day.year, day.month, day.day, hour))


@override_settings(SMS_BACKEND="core.sms.MemoryBackend", SMS_DAILY_LIMIT=1000, SMS_HOURS=(8, 20))
class FamilleTestCase(APITestCase):
    def setUp(self):
        cache.clear()
        MemoryBackend.outbox.clear()
        self.centre = Structure.objects.create(name="Centre", kind="SANTE")
        self.social = Structure.objects.create(name="Protection", kind="SOCIAL")
        self.town = Structure.objects.create(name="Mairie", kind="MAIRIE")
        self.pro = self.user("sante", Role.SANTE, structure=self.centre)
        self.mum = self.user("maman", phone="+22890000001")
        self.dad = self.user("papa", phone="+22890000002")
        self.child = self.profile(first_name="Ama", birth_date=TODAY - timedelta(days=200))

    def user(self, name, role=Role.PARENT, **kw):
        return User.objects.create_user(username=name, role=role, display_name=name.title(), sms_reminders=True,
                                        phone_verified_at=timezone.now(), **kw)

    def profile(self, **kw):
        child = Child.objects.create(parent=self.mum, code=Child.new_code(), consent_sharing=True, **kw)
        build_default_journey(child, self.mum)
        return child

    def pregnancy(self):
        return self.profile(stage="GROSSESSE", expected_date=TODAY + timedelta(days=20))

    def appointment(self, child=None, day=TOMORROW, **kw):
        kw = {"title": "Pesée", "category": Category.CONSULTATION, "status": "UPCOMING", "structure": self.centre,
              "confirmed_by_professional": True, "created_by": self.pro, "place": "Centre", **kw}
        step = JourneyStep.objects.create(child=child or self.child, date=day, **kw)
        schedule_reminder(step)
        return step

    def call(self, user, method, path, body=None):
        self.client.force_authenticate(user)
        return getattr(self.client, method)(f"/api/{path}", body, format="json")

    def share(self, child=None):
        child = child or self.child
        code = self.call(self.mum, "post", f"children/{child.id}/invite/").data["code"]
        return self.call(self.dad, "post", "children/join/", {"code": code.lower()})


class FournisseursTests(SimpleTestCase):
    def call(self, backend, answer):
        with mock.patch("urllib.request.urlopen", return_value=io.BytesIO(json.dumps(answer).encode())) as opened:
            backend().send("+22890123456", "Bonjour")
        request = opened.call_args[0][0]
        return request, json.loads(request.data)

    @override_settings(SMS_API_KEY="cle", SMS_API_SECRET="secret", SMS_SENDER="NUNYA KIDS")
    def test_king_sms(self):
        request, body = self.call(sms.KingSmsBackend, {"messageId": "587854667", "status": "ACT"})
        self.assertEqual(body, {"from": "NUNYA KIDS", "to": "22890123456", "message": "Bonjour", "type": 0})
        self.assertEqual((request.get_header("Apikey"), request.get_header("Clientid")), ("cle", "secret"))
        with self.assertRaises(sms.SmsRejected):
            self.call(sms.KingSmsBackend, {"error": "Validation failed", "code": "MISSING_PARAMETER"})

    @override_settings(SMS_API_KEY="cle", SMS_API_SECRET="secret", SMS_SENDER="NUNYA KIDS")
    def test_zedekaa(self):
        _, body = self.call(sms.ZedekaaBackend, {"status": 200, "status_desc": "Success", "messageid": "1"})
        self.assertEqual((body["to"], body["text"], body["api_key"], body["api_secret"]), ("22890123456", "Bonjour", "cle", "secret"))
        with self.assertRaises(sms.SmsRejected):
            self.call(sms.ZedekaaBackend, {"status": 111, "status_desc": "Insufficient credit"})

    @override_settings(SMS_BACKEND="core.sms.KingSmsBackend", SMS_API_KEY="cle", SMS_API_SECRET="secret", SMS_DAILY_LIMIT=10)
    def test_provider_error_is_reported_without_private_data(self):
        error = urllib.error.HTTPError("u", 401, "non", {}, None)
        with mock.patch("urllib.request.urlopen", side_effect=error), self.assertLogs("core.sms") as logs:
            with self.assertRaises(sms.SmsUnavailable):
                sms.send("+22890123456", "code 123456")
        self.assertIn("401", str(logs.output))
        self.assertNotIn("123456", str(logs.output))

    def test_one_sms_characters_only(self):
        self.assertEqual(to_gsm("Être prêt… l’été «8 h» : ça"), 'Etre pret... l\'été "8 h" : ca')


class RappelsSmsTests(FamilleTestCase):
    def phones(self):
        return [p for p, _ in MemoryBackend.outbox]

    def test_sent_once_the_day_before(self):
        self.appointment()
        self.appointment(day=TODAY + timedelta(days=5))
        self.assertEqual(send_due(at(7))["sent"], 0)  # trop tôt le matin
        self.assertEqual(send_due(at(9))["sent"], 1)
        self.assertEqual(send_due(at(10)), {"sent": 0, "grouped": 0, "failed": 0})
        self.assertEqual(self.phones(), ["+22890000001"])
        self.assertNotIn("Ama", MemoryBackend.outbox[0][1])

    def test_two_appointments_one_sms(self):
        self.appointment()
        self.appointment(self.profile(first_name="Kofi", birth_date=TODAY - timedelta(days=900)))
        self.assertEqual(send_due(at(9)), {"sent": 1, "grouped": 1, "failed": 0})

    def test_not_sent_when_useless(self):
        self.appointment(status="CANCELLED")
        moved = self.appointment()
        JourneyStep.objects.filter(pk=moved.pk).update(date=TODAY + timedelta(days=9))
        remind(self.child, "Ancien message", on=TODAY - timedelta(days=4))
        self.assertEqual(send_due(at(9))["sent"], 0)

    def test_only_to_verified_phone_and_if_wanted(self):
        self.appointment()
        User.objects.update(phone_verified_at=None)
        self.assertEqual(send_due(at(9))["sent"], 0)
        User.objects.update(phone_verified_at=timezone.now(), sms_reminders=False)
        self.assertEqual(send_due(at(9))["sent"], 0)

    def test_choice_applies_to_scheduled_reminders(self):
        User.objects.filter(pk=self.mum.pk).update(sms_reminders=False)
        self.mum.refresh_from_db()
        self.child.refresh_from_db()
        step = self.appointment(Child.objects.get(pk=self.child.pk))
        self.assertEqual(step.reminders.get().channel, "APP")
        self.call(self.mum, "patch", "auth/me/", {"sms_reminders": True})
        self.assertEqual(send_due(at(9))["sent"], 1)

    def test_failure_is_retried_three_times(self):
        self.appointment()
        with mock.patch.object(MemoryBackend, "send", side_effect=OSError), self.assertLogs("core.sms"):
            self.assertEqual([send_due(at(h))["failed"] for h in (9, 10, 11, 12)], [1, 1, 1, 0])
        self.assertEqual(SmsDelivery.objects.get().status, "FAILED")

    def test_daily_limit(self):
        with override_settings(SMS_DAILY_LIMIT=1), self.assertLogs("core.sms"):
            sms.send("+22890000001", "a")
            with self.assertRaises(sms.SmsUnavailable):
                sms.send("+22890000001", "b")
        self.assertEqual(len(MemoryBackend.outbox), 1)


class JumeauxTests(FamilleTestCase):
    def test_family_declares_twins(self):
        g = self.pregnancy()
        r = self.call(self.mum, "post", f"children/{g.id}/declare_birth/",
                      {"birth_date": str(TODAY), "first_name": "Essi", "other_babies": ["Kofi"]})
        self.assertEqual(r.status_code, 200, r.data)
        twin = Child.objects.get(pk=r.data["twins"][0]["id"])
        self.assertEqual((twin.first_name, twin.birth_date, twin.parent, twin.consent_sharing), ("Kofi", TODAY, self.mum, True))
        self.assertNotEqual(twin.code, g.code)
        for child in (g, twin):
            self.assertEqual(child.steps.filter(category="NAISSANCE").count(), 1)
            self.assertEqual(child.steps.filter(category="ETAT_CIVIL").count(), 1)

    def test_health_centre_declares_twins(self):
        g = self.pregnancy()
        body = {"child_code": g.code, "birth_date": str(TODAY), "other_babies": ["Kofi", ""], "mairie_id": self.town.id}
        r = self.call(self.pro, "post", "births/", body)
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(BirthRecord.objects.filter(status="SENT", mairie=self.town).count(), 3)
        for rec in BirthRecord.objects.all():
            self.assertEqual(rec.child.steps.filter(category="ETAT_CIVIL").count(), 1)

    def test_no_duplicate_after_family_declaration(self):
        r = self.call(self.pro, "post", "births/", {"child_code": self.child.code, "birth_date": str(self.child.birth_date),
                                                    "other_babies": ["Kofi"]})
        self.assertEqual(r.status_code, 400)
        self.assertEqual(Child.objects.count(), 1)


class DeuxiemeParentTests(FamilleTestCase):
    def test_invitation(self):
        self.assertEqual(self.call(self.dad, "get", "children/").data, [])
        r = self.share()
        self.assertEqual((r.status_code, r.data["is_owner"], r.data["owner_name"]), (200, False, "Maman"), r.data)
        step = self.appointment()
        self.assertEqual(self.call(self.dad, "post", f"steps/{step.id}/confirm_presence/").status_code, 200)
        self.assertEqual([c["id"] for c in self.call(self.dad, "get", "dashboard/").data["children"]], [self.child.id])
        self.assertEqual(send_due(at(9))["sent"], 3)  # rappel aux deux parents, et arrivée annoncée à la maman
        self.assertEqual(sorted(p for p, t in MemoryBackend.outbox if "demain" in t), ["+22890000001", "+22890000002"])

    def test_code_is_single_use_expires_and_is_not_for_oneself(self):
        code = self.call(self.mum, "post", f"children/{self.child.id}/invite/").data["code"]
        self.assertNotIn(code.replace("-", ""), str(list(Child.objects.values())))
        self.assertEqual(self.call(self.mum, "post", "children/join/", {"code": code}).status_code, 400)
        other = self.user("oncle")
        Child.objects.update(invite_expires_at=timezone.now() - timedelta(minutes=1))
        self.assertEqual(self.call(other, "post", "children/join/", {"code": code}).status_code, 400)
        Child.objects.update(invite_expires_at=timezone.now() + timedelta(days=1))
        self.assertEqual(self.call(self.dad, "post", "children/join/", {"code": code}).status_code, 200)
        self.assertEqual(self.call(other, "post", "children/join/", {"code": code}).status_code, 400)
        self.assertEqual(self.call(other, "post", "children/join/", {"code": ""}).status_code, 400)

    def test_second_parent_cannot_manage_profile(self):
        self.share()
        url = f"children/{self.child.id}/"
        for method, path in (("delete", ""), ("patch", ""), ("get", "export/"), ("post", "invite/"), ("post", "stop/")):
            self.assertEqual(self.call(self.dad, method, url + path, {} if method != "get" else None).status_code, 403, path)
        self.assertEqual(self.call(self.user("oncle"), "get", url).status_code, 404)

    def test_protection_stays_private(self):
        """Une mère peut demander de l'aide sans que l'autre parent l'apprenne."""
        self.share()
        MemoryBackend.outbox.clear()
        create_referral(child=self.child, from_structure=self.centre, to_structure=self.social, reason="Accompagnement", user=self.pro)
        req = self.call(self.mum, "post", "requests/", {"kind": "PROTECTION", "to_structure_id": self.social.id,
                                                        "category": "Aide", "child": self.child.id})
        agent = self.user("social", Role.SOCIAL, structure=self.social)
        self.call(agent, "post", f"requests/{req.data['id']}/advance/progress/")
        for path in ("steps/", "reminders/", "referrals/", "requests/", "sync/changes/", "dashboard/", "ussd/simulate/"):
            r = self.call(self.dad, "post" if "ussd" in path else "get", path, {"input": "1"} if "ussd" in path else None)
            for word in ("Protection", "demandes a avancé", "Nouvelle orientation", "Accompagnement"):
                self.assertNotIn(word, json.dumps(r.data, default=str, ensure_ascii=False), path)
        self.assertEqual(self.call(self.dad, "get", "dashboard/").data["children"][0]["open_referrals"], 0)
        self.assertIn("Protection", str(self.call(self.mum, "get", "steps/").data))
        send_due(at(9))
        self.assertNotIn("+22890000002", [p for p, _ in MemoryBackend.outbox])

    def test_remove_or_leave(self):
        self.share()
        self.assertEqual(self.call(self.mum, "post", f"children/{self.child.id}/unshare/").status_code, 204)
        self.assertEqual(self.call(self.dad, "get", "steps/").data, [])
        self.share()
        self.assertEqual(self.call(self.dad, "post", f"children/{self.child.id}/unshare/").status_code, 204)
        self.assertEqual(self.call(self.mum, "get", "children/").data[0]["second_parent_name"], None)


class ArretSuiviTests(FamilleTestCase):
    def test_stop_silences_everything(self):
        g = self.pregnancy()
        step = self.appointment(g, category=Category.PRENATAL)
        r = self.call(self.mum, "post", f"children/{g.id}/stop/")
        self.assertTrue(r.data["closed"])
        self.assertEqual(send_due(at(9))["sent"], 0)
        self.assertEqual(Reminder.objects.filter(child=g, is_read=False).count(), 0)
        step.refresh_from_db()
        self.assertEqual(step.status, "CANCELLED")
        self.assertNotIn(g.id, [c["id"] for c in self.call(self.mum, "get", "children/").data])
        self.assertEqual(self.call(self.mum, "get", f"steps/?child={g.id}").data, [])
        self.assertEqual([c["id"] for c in self.call(self.mum, "get", "children/?closed=1").data], [g.id])
        body = {"child_code": g.code, "title": "CPN", "category": "PRENATAL", "date": str(TOMORROW)}
        self.assertEqual(self.call(self.pro, "post", "pro/appointments/", body).status_code, 400)
        self.assertEqual(self.call(self.pro, "patch", f"pro/appointments/{step.id}/", {"status": "UPCOMING"}).status_code, 400)

    def test_resume_after_a_mistake(self):
        g = self.pregnancy()
        before = list(g.steps.order_by("id").values_list("title", "status", "date"))
        step = self.appointment(g, category=Category.PRENATAL)
        self.call(self.mum, "post", f"children/{g.id}/stop/")
        self.call(self.mum, "post", f"children/{g.id}/stop/")
        self.call(self.mum, "post", f"children/{g.id}/resume/")
        self.assertEqual(list(g.steps.exclude(pk=step.pk).order_by("id").values_list("title", "status", "date")), before)
        step.refresh_from_db()
        self.assertEqual((step.status, step.date), ("TO_PLAN", None))  # le centre a libéré ce créneau

    def test_protection_follow_up_is_untouched(self):
        ref = create_referral(child=self.child, from_structure=self.centre, to_structure=self.social, reason="Accompagnement", user=self.pro)
        self.call(self.mum, "post", f"children/{self.child.id}/stop/")
        ref.refresh_from_db()
        self.assertEqual(ref.status, "CREATED")

    def test_can_still_be_deleted(self):
        self.call(self.mum, "post", f"children/{self.child.id}/stop/")
        self.assertEqual(self.call(self.mum, "delete", f"children/{self.child.id}/").status_code, 204)


@override_settings(USSD_SECRET="cle-ussd")
class UssdTests(FamilleTestCase):
    def dial(self, text="", phone="+22890000001", secret="cle-ussd"):
        return self.client.post(f"/api/ussd/{secret}/", {"sessionId": "1", "serviceCode": "*123#", "phoneNumber": phone, "text": text})

    def text(self, *args, **kw):
        return self.dial(*args, **kw).content.decode()

    def test_secret_required(self):
        self.assertEqual(self.dial(secret="faux").status_code, 404)
        with override_settings(USSD_SECRET=""):
            self.assertEqual(self.dial(secret="").status_code, 404)

    def test_discreet_answers(self):
        self.appointment(title="Consultation prénatale")
        self.assertTrue(self.text().startswith("CON NUNYA KIDS"))
        answer = self.text("1")
        self.assertTrue(answer.startswith("END"))
        self.assertIn(TOMORROW.strftime("%d/%m"), answer)
        for private in ("Ama", "natale"):
            self.assertNotIn(private, answer)
        self.assertTrue(self.text("9*2").startswith("END"))
        self.assertTrue(self.text("9").startswith("CON Choix inconnu"))

    def test_social_place_stays_hidden(self):
        self.appointment(place="Centre de protection", category=Category.SOCIAL)
        answer = self.text("1")
        self.assertIn(TOMORROW.strftime("%d/%m"), answer)
        self.assertNotIn("protection", answer)

    def test_callback_reaches_the_least_busy_agent(self):
        busy, free = self.user("agent1", Role.AGENT), self.user("agent2", Role.AGENT)
        CommunityTask.objects.create(agent=busy, family_label="x", task="x", place="x", kind="VISITE")
        self.text("3")
        self.text("3")
        task = CommunityTask.objects.get(agent=free)
        self.assertEqual((task.contact, task.family_label), ("+22890000001", f"F-{self.child.code}"))
        self.assertEqual(self.call(free, "get", "tasks/").data[0]["contact"], "+22890000001")

    def test_unknown_or_unverified_number_sees_nothing(self):
        self.user("agent1", Role.AGENT)
        self.appointment()
        User.objects.filter(pk=self.mum.pk).update(phone_verified_at=None)
        self.assertIn("aucune famille", self.text())
        self.assertNotIn(TOMORROW.strftime("%d/%m"), self.text("1"))
        self.assertTrue(self.text("3").startswith("END Demande"))
        self.assertTrue(self.text(phone="abc").startswith("END"))
