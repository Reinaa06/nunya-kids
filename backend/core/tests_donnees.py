"""Protection des données : accord, droit d'accès, effacement, durées de conservation, journal."""
import json
from datetime import timedelta
from io import StringIO

from django.conf import settings
from django.core.management import call_command
from django.test import override_settings
from django.utils import timezone

from core.models import (AccessLog, Child, CommunityTask, Conversation, JourneyStep, Message, ProcessedAction, Reminder,
                         User)
from core.privacy import purge
from core.services import add_years, create_referral, create_request
from core.sms import MemoryBackend
from core.tests_famille import TODAY, FamilleTestCase



def ago(days):
    return timezone.now() - timedelta(days=days)


class DonneesTestCase(FamilleTestCase):
    def setUp(self):
        super().setUp()
        self.mum.set_password("Baobab-2026")
        self.mum.save()

    def conversation(self, child=None, parent=None, body="Ama a-t-elle rendez-vous ?"):
        conv = Conversation.objects.create(parent=parent or self.mum, structure=self.centre, child=child, subject="Question")
        Message.objects.create(conversation=conv, sender=conv.parent, body=body)
        return conv

    def action(self, user, response):
        return ProcessedAction.objects.create(client_id=f"c{ProcessedAction.objects.count()}", user=user, method="POST",
                                              path="/api/children/", status_code=201, response=response)


class EffacementTests(DonneesTestCase):
    def test_nothing_left_after_deleting_a_profile(self):
        sister = self.profile(first_name="Sena", birth_date=TODAY - timedelta(days=900))
        self.share()
        self.conversation(self.child)
        self.conversation(self.child, self.dad)
        kept = self.conversation(sister, body="Autre sujet")
        create_request(parent=self.mum, to_structure=self.centre, kind="SOCIAL", category="Aide", child=self.child, message="Pour Ama")
        self.appointment()
        CommunityTask.objects.create(agent=self.pro, family_label=f"F-{self.child.code}", task="x", place="x", kind="RAPPEL")
        mine, theirs = self.action(self.mum, {"first_name": "Ama"}), self.action(self.pro, {"child_first_name": "Ama"})
        stranger = self.action(self.user("autre"), {"first_name": "Yao"})
        self.assertEqual(self.call(self.mum, "delete", f"children/{self.child.id}/").status_code, 204)
        dump = StringIO()
        call_command("dumpdata", "core", stdout=dump)
        self.assertNotIn("Ama", dump.getvalue())
        self.assertEqual(list(Conversation.objects.all()), [kept])
        self.assertFalse(CommunityTask.objects.exists())
        for a, response in ((mine, None), (theirs, None), (stranger, {"first_name": "Yao"})):
            a.refresh_from_db()
            self.assertEqual(a.response, response)

    def test_replay_still_works_without_response(self):
        self.action(self.mum, {"first_name": "Ama"})
        self.call(self.mum, "delete", f"children/{self.child.id}/")
        r = self.call(self.mum, "post", "sync/batch/", {"actions": [{"client_id": "c0", "method": "POST", "path": "/api/children/"}]})
        self.assertEqual(r.data["results"][0]["status"], "duplicate")

    def test_delete_account(self):
        shared = self.profile(first_name="Sena", birth_date=TODAY)
        Child.objects.filter(pk=shared.pk).update(parent=self.dad, second_parent=self.mum)
        self.conversation(self.child)
        self.conversation()
        AccessLog.objects.create(user=self.pro, action="toggle_active", resource="user", object_ref="maman")
        CommunityTask.objects.create(agent=self.pro, family_label="Nouvelle famille", task="x", place="x", kind="RAPPEL",
                                     contact=self.mum.phone)
        pk = self.mum.pk
        self.assertEqual(self.call(self.mum, "post", "auth/delete/", {"password": "faux"}).status_code, 400)
        self.assertEqual(self.call(self.mum, "post", "auth/delete/", {"password": "Baobab-2026"}).status_code, 204)
        self.assertFalse(User.objects.filter(pk=pk).exists())
        self.assertEqual([(c.pk, c.second_parent) for c in Child.objects.all()], [(shared.pk, None)])
        self.assertFalse(Conversation.objects.exists() or CommunityTask.objects.exists())
        self.assertFalse(AccessLog.objects.filter(object_ref="maman").exists())

    def test_reserved_to_families_with_their_own_password(self):
        self.pro.set_password("Baobab-2026")
        self.assertEqual(self.call(self.pro, "post", "auth/delete/", {"password": "Baobab-2026"}).status_code, 403)
        self.mum.must_change_password = True  # mot de passe provisoire, connu de l'administration
        self.assertEqual(self.call(self.mum, "post", "auth/delete/", {"password": "Baobab-2026"}).status_code, 403)
        self.assertEqual(self.call(self.mum, "get", "auth/export/").status_code, 403)

    def test_second_parent_cannot_delete_the_profile(self):
        self.share()
        self.assertEqual(self.call(self.dad, "delete", f"children/{self.child.id}/").status_code, 403)


class DroitsTests(DonneesTestCase):
    def test_export_account(self):
        self.conversation(self.child)
        self.conversation(body="Sans profil")
        ref = create_referral(child=self.child, user=self.pro, from_structure=self.centre, to_structure=self.social, reason="Appui")
        self.call(self.pro, "get", f"referrals/{ref.id}/")
        self.share()
        data = self.call(self.mum, "get", "auth/export/").data
        text = json.dumps(data, default=str, ensure_ascii=False)
        for expected in ("Ama", "Sans profil", "+22890000001", "Consultation : orientation"):
            self.assertIn(expected, text)
        self.assertNotIn("sante", [x["service"] for x in data["profils"][0]["consultations_par_les_services"]])
        other = json.dumps(self.call(self.dad, "get", "auth/export/").data, default=str, ensure_ascii=False)
        for private in ("Ama", "Sans profil", "Appui"):
            self.assertNotIn(private, other)

    def test_rectification(self):
        born = TODAY - timedelta(days=190)
        self.child.steps.filter(category="NAISSANCE").update(date=self.child.birth_date)
        r = self.call(self.mum, "patch", f"children/{self.child.id}/", {"first_name": "Amavi", "birth_date": str(born)})
        self.assertEqual((r.status_code, r.data["first_name"], r.data["birth_date"]), (200, "Amavi", str(born)))
        self.assertFalse(self.child.steps.filter(category="NAISSANCE").exclude(date=born).exists())
        preg = self.pregnancy()
        self.call(self.pro, "post", "births/", {"child_code": preg.code, "birth_date": str(TODAY), "first_name": "Yao"})
        self.assertEqual(self.call(self.mum, "patch", f"children/{preg.id}/", {"birth_date": str(born)}).status_code, 400)
        self.assertEqual(self.call(self.mum, "patch", f"children/{preg.id}/", {"first_name": "Koffi"}).status_code, 200)

    def test_consent_is_recorded(self):
        r = self.client.post("/api/auth/register/", {
            "display_name": "Essi", "username": "essi", "password": "Kpalime-2027", "child_first_name": "Yao",
            "child_birth_date": str(TODAY), "consent_data": True}, format="json")
        self.assertEqual(r.data["user"]["setup_required"], [])
        user = User.objects.get(username="essi")
        self.assertEqual(user.terms_version, settings.PRIVACY_VERSION)
        self.assertIsNotNone(user.terms_at)
        self.client.credentials(HTTP_AUTHORIZATION=f"Token {r.data['token']}")
        with override_settings(PRIVACY_VERSION="2030-01"):  # nouvelle notice : nouvel accord
            self.assertEqual(self.client.get("/api/children/").status_code, 403)
            self.assertEqual(self.client.post("/api/auth/terms/").data["setup_required"], [])
            self.assertEqual(self.client.get("/api/children/").status_code, 200)

    @override_settings(PRIVACY_CONTROLLER="Association X", PRIVACY_CONTACT="90 00 00 00")
    def test_controller_is_public(self):
        self.assertEqual(self.client.get("/api/privacy/").data["controller"], "Association X")

    def test_lists_read_by_professionals_are_logged(self):
        for path in ("pro/appointments/", "conversations/", "requests/", "births/", "referrals/", "sync/changes/"):
            self.call(self.pro, "get", path)
        self.assertEqual(set(AccessLog.objects.filter(user=self.pro, action="list").values_list("resource", flat=True)),
                         {"appointment", "conversation", "request", "birth", "referral", "sync"})


class ConservationTests(DonneesTestCase):
    def age(self, child, **kw):
        Child.objects.filter(pk=child.pk).update(**kw)

    def test_end_of_journey_family_is_warned_first(self):
        self.age(self.child, birth_date=add_years(TODAY, -7))
        self.assertEqual(purge(dry_run=True)["familles prévenues"], 1)
        self.assertFalse(Reminder.objects.filter(message__contains="effacé").exists())
        purge()
        purge()
        self.assertEqual(Reminder.objects.filter(message__contains="effacé").count(), 1)
        self.assertEqual(self.call(self.mum, "get", "children/").data[0]["deletion_on"], TODAY + timedelta(days=30))
        purge(timezone.now() + timedelta(days=29))
        self.assertTrue(Child.objects.filter(pk=self.child.pk).exists())
        purge(timezone.now() + timedelta(days=31))
        self.assertFalse(Child.objects.filter(pk=self.child.pk).exists())

    def test_corrected_profile_is_kept(self):
        preg = self.pregnancy()
        self.age(preg, expected_date=TODAY - timedelta(days=400))
        purge()
        self.age(preg, stage="NE", birth_date=TODAY - timedelta(days=395))
        purge(timezone.now() + timedelta(days=31))
        preg.refresh_from_db()
        self.assertIsNone(preg.deletion_notice_at)

    def test_stopped_followup_disappears_silently(self):
        recent = self.pregnancy()
        self.age(self.child, closed_at=ago(366), birth_date=add_years(TODAY, -7))
        self.age(recent, closed_at=ago(300), expected_date=TODAY - timedelta(days=400))
        purge()
        self.assertEqual(list(Child.objects.all()), [recent])
        self.assertFalse(Reminder.objects.filter(message__contains="effacé").exists())

    def test_inactive_account(self):
        User.objects.update(last_seen_at=ago(800))
        JourneyStep.objects.update(updated_at=ago(800), date=None)
        self.appointment(self.profile(first_name="Sena", birth_date=TODAY))  # suivie par un service : pas inactive
        purge()
        self.mum.refresh_from_db()
        self.dad.refresh_from_db()
        self.assertEqual((self.mum.deletion_notice_at, bool(self.dad.deletion_notice_at)), (None, True))
        self.assertEqual([p for p, _ in MemoryBackend.outbox], [self.dad.phone])
        late = timezone.now() + timedelta(days=31)
        self.assertEqual(purge(late, dry_run=True)["comptes inactifs"], 1)
        purge(late)
        self.assertEqual(set(User.objects.values_list("username", flat=True)), {"maman", "sante"})

    def test_login_cancels_the_deletion(self):
        User.objects.filter(pk=self.mum.pk).update(last_seen_at=ago(800), deletion_notice_at=ago(40))
        self.client.post("/api/auth/login/", {"username": "maman", "password": "Baobab-2026"}, format="json")
        self.mum.refresh_from_db()
        self.assertIsNone(self.mum.deletion_notice_at)
        purge()
        self.assertTrue(User.objects.filter(pk=self.mum.pk).exists())

    def test_old_traces(self):
        old, new = (AccessLog.objects.create(user=self.pro, action="list", resource="birth") for _ in range(2))
        AccessLog.objects.filter(pk=old.pk).update(created_at=ago(400))
        self.action(self.mum, {})
        ProcessedAction.objects.update(created_at=ago(31))
        CommunityTask.objects.create(agent=self.pro, family_label="Nouvelle famille", task="x", place="x", kind="RAPPEL",
                                     contact="+22890000009", due_date=TODAY - timedelta(days=31))
        purge()
        self.assertEqual(list(AccessLog.objects.all()), [new])
        self.assertFalse(ProcessedAction.objects.exists())
        self.assertEqual(CommunityTask.objects.get().contact, "")

    def test_command(self):
        out = StringIO()
        call_command("purge_data", "--dry-run", stdout=out)
        self.assertIn("À effacer", out.getvalue())
