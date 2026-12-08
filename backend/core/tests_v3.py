"""Tests v3 : données fictives cohérentes, parcours 0–6 ans, hors connexion, conflits, journal, kabyè,
indicateurs d'impact, USSD, export et production."""
import uuid
from datetime import date, timedelta

from django.core.cache import cache
from django.core.management import call_command
from django.utils import timezone
from rest_framework.test import APITestCase

from core.models import (AccessLog, BirthRecord, Child, CommunityTask, Content, JourneyStep, Message, ProcessedAction,
                         User)
from core.services import jour_ouvre


def cid():
    return str(uuid.uuid4())


class V3Tests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        call_command("seed_demo", "--reset", verbosity=0)

    def setUp(self):
        cache.clear()

    def login(self, username):
        r = self.client.post("/api/auth/login/", {"username": username, "password": "demo1234"}, format="json")
        self.assertEqual(r.status_code, 200, r.data)
        self.client.credentials(HTTP_AUTHORIZATION=f"Token {r.data['token']}")
        return r.data

    def ama_vaccination(self):
        return JourneyStep.objects.get(child__code="014", category="VACCINATION")

    # ------------------------------------------------------------------ B-01 données fictives cohérentes
    def test_no_seeded_date_on_sunday(self):
        sundays = [(s.child.code, s.title, s.date) for s in JourneyStep.objects.exclude(date=None)
                   if s.date.weekday() == 6 and s.category not in ("NAISSANCE",)]
        self.assertEqual(sundays, [])

    def test_no_child_event_before_profile_creation(self):
        for child in Child.objects.all():
            declared = child.steps.filter(title__in=["Profil créé", "Grossesse déclarée"]).first()
            self.assertIsNotNone(declared, child.code)
            for s in child.steps.exclude(date=None).exclude(category="NAISSANCE").exclude(status="LATER"):
                if s.title in ("Profil créé", "Grossesse déclarée"):
                    continue
                self.assertGreaterEqual(s.date, declared.date, (child.code, s.title))
            self.assertLessEqual(child.consent_date.date(), date.today())

    def test_birth_history_close_to_birth(self):
        rec = BirthRecord.objects.get(reference="NAI-001")
        first = date.fromisoformat(rec.history[0]["at"][:10])
        self.assertLess((first - rec.birth_date).days, 30)
        self.assertNotEqual(first, date.today())

    def test_fictional_names_and_demo_labels(self):
        self.assertFalse(Child.objects.filter(first_name="Enfant démo").exists())
        for name in User.objects.exclude(role="PARENT").values_list("display_name", flat=True):
            self.assertIn("(démo)", name)

    def test_access_log_spread_over_days(self):
        days = {d.date() for d in AccessLog.objects.values_list("created_at", flat=True)}
        self.assertGreater(len(days), 2)
        self.assertTrue(all(d <= timezone.now() for d in AccessLog.objects.values_list("created_at", flat=True)))

    def test_jour_ouvre(self):
        today = date(2026, 12, 2)  # mercredi
        self.assertEqual(jour_ouvre(date(2026, 12, 6), today), date(2026, 12, 7))   # dimanche à venir → lundi
        self.assertEqual(jour_ouvre(date(2026, 11, 29), today), date(2026, 11, 28))  # dimanche passé → samedi
        self.assertEqual(jour_ouvre(date(2026, 12, 3), today), date(2026, 12, 3))

    # ------------------------------------------------------------------ B-02 parcours 0–6 ans
    def test_age_milestones_already_reached_are_to_plan(self):
        komi = Child.objects.get(code="003")  # 5 ans : préscolaire déjà en âge, primaire à préparer
        st = komi.steps.get(title="Entrée au préscolaire")
        self.assertEqual((st.status, st.date), ("TO_PLAN", None))
        self.assertFalse(JourneyStep.objects.filter(status="LATER", date__lt=date.today()).exists())

    def test_journey_template_covers_six_years(self):
        r = self.client.get("/api/journey-template/")
        self.assertEqual(r.data[-1]["max"], 72)
        self.assertIn("6 ans", r.data[-1]["period"])
        self.assertTrue(JourneyStep.objects.filter(child__code="014", title="Préparer l'entrée au primaire").exists())

    # ------------------------------------------------------------------ B-03 identifiant client
    def test_same_client_id_applied_once(self):
        self.login("efua")
        conv = self.client.get("/api/conversations/").data[0]
        key = cid()
        before = Message.objects.count()
        r1 = self.client.post(f"/api/conversations/{conv['id']}/send/", {"body": "Envoyé hors connexion"}, format="json",
                              HTTP_X_CLIENT_ID=key)
        r2 = self.client.post(f"/api/conversations/{conv['id']}/send/", {"body": "Envoyé hors connexion"}, format="json",
                              HTTP_X_CLIENT_ID=key)
        self.assertEqual(r1.status_code, 201)
        self.assertEqual(r2.status_code, 201)
        self.assertEqual(r2["X-Idempotent-Replay"], "true")
        self.assertEqual(Message.objects.count(), before + 1)

    def test_client_id_of_another_user_is_refused(self):
        self.login("efua")
        conv = self.client.get("/api/conversations/").data[0]
        key = cid()
        self.client.post(f"/api/conversations/{conv['id']}/send/", {"body": "Bonjour"}, format="json", HTTP_X_CLIENT_ID=key)
        self.login("akouvi")
        step = self.ama_vaccination()
        r = self.client.post(f"/api/steps/{step.id}/confirm_presence/", {}, format="json", HTTP_X_CLIENT_ID=key)
        self.assertEqual(r.status_code, 409)

    # ------------------------------------------------------------------ B-04 synchronisation
    def test_sync_batch_applies_in_order(self):
        self.login("akouvi")
        step = self.ama_vaccination()
        now = timezone.now()
        r = self.client.post("/api/sync/batch/", {"actions": [
            {"client_id": cid(), "created_at": (now + timedelta(seconds=5)).isoformat(), "method": "POST",
             "path": "/api/steps/", "body": {"child": step.child_id, "title": "Jeu de comptines", "category": "EVEIL"}},
            {"client_id": cid(), "created_at": now.isoformat(), "method": "POST",
             "path": f"/api/steps/{step.id}/confirm_presence/", "body": {"expected_date": str(step.date)}},
        ]}, format="json")
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual([x["status"] for x in r.data["results"]], ["applied", "applied"])
        self.assertEqual(r.data["results"][0]["data"]["status"], "CONFIRMED")  # le plus ancien d'abord
        self.assertTrue(JourneyStep.objects.filter(title="Jeu de comptines").exists())
        self.assertTrue(AccessLog.objects.filter(action="sync").exists())

    def test_sync_batch_duplicate(self):
        self.login("akouvi")
        step = self.ama_vaccination()
        action = {"client_id": cid(), "created_at": timezone.now().isoformat(), "method": "POST",
                  "path": f"/api/steps/{step.id}/confirm_presence/", "body": {}}
        self.client.post("/api/sync/batch/", {"actions": [action]}, format="json")
        r = self.client.post("/api/sync/batch/", {"actions": [action]}, format="json")
        self.assertEqual(r.data["results"][0]["status"], "duplicate")
        self.assertEqual(ProcessedAction.objects.filter(client_id=action["client_id"]).count(), 1)

    def test_sync_batch_respects_permissions(self):
        self.login("akouvi")
        r = self.client.post("/api/sync/batch/", {"actions": [
            {"client_id": cid(), "created_at": timezone.now().isoformat(), "method": "POST",
             "path": "/api/referrals/", "body": {"child_code": "014", "to_structure_id": 1, "reason": "Essai interdit"}},
        ]}, format="json")
        self.assertEqual(r.data["results"][0]["status"], "rejected")
        self.assertEqual(r.data["results"][0]["http_status"], 403)

    def test_sync_batch_refuses_admin_and_auth_paths(self):
        self.login("admin")
        r = self.client.post("/api/sync/batch/", {"actions": [
            {"client_id": cid(), "created_at": timezone.now().isoformat(), "method": "POST",
             "path": "/api/admin/users/", "body": {"username": "x"}},
        ]}, format="json")
        self.assertEqual(r.data["results"][0]["status"], "rejected")

    def test_sync_rejected_action_has_no_partial_effect(self):
        self.login("akouvi")
        before = JourneyStep.objects.count()
        r = self.client.post("/api/sync/batch/", {"actions": [
            {"client_id": cid(), "created_at": timezone.now().isoformat(), "method": "POST",
             "path": "/api/steps/", "body": {"child": 999999, "title": "Introuvable"}},
        ]}, format="json")
        self.assertEqual(r.data["results"][0]["status"], "rejected")
        self.assertEqual(JourneyStep.objects.count(), before)

    def test_sync_changes_incremental_and_scoped(self):
        self.login("akouvi")
        since = timezone.now()
        step = self.ama_vaccination()
        self.client.post(f"/api/steps/{step.id}/confirm_presence/", {}, format="json")
        r = self.client.get("/api/sync/changes/", {"since": since.isoformat()})
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual([s["id"] for s in r.data["steps"]], [step.id])
        self.assertNotIn("tasks", r.data)  # un parent n'a pas accès aux tâches des agents
        full = self.client.get("/api/sync/changes/").data
        own = set(Child.objects.filter(parent__username="akouvi").values_list("id", flat=True))
        self.assertTrue(all(s["child"] in own for s in full["steps"]))

    # ------------------------------------------------------------------ B-05 conflits
    def test_conflict_when_professional_moved_appointment(self):
        self.login("akouvi")
        step = self.ama_vaccination()
        old = str(step.date)
        step.date = jour_ouvre(step.date + timedelta(days=2))
        step.save()
        r = self.client.post(f"/api/steps/{step.id}/confirm_presence/", {"expected_date": old}, format="json")
        self.assertEqual(r.status_code, 409)
        self.assertIn("déplacé", r.data["detail"])
        step.refresh_from_db()
        self.assertEqual(step.status, "UPCOMING")

    def test_conflict_when_cancelled(self):
        self.login("akouvi")
        step = self.ama_vaccination()
        step.status = "CANCELLED"
        step.save()
        r = self.client.post(f"/api/steps/{step.id}/confirm_presence/", {}, format="json")
        self.assertEqual(r.status_code, 409)

    # ------------------------------------------------------------------ B-06 journal
    def test_access_log_labels_in_french(self):
        self.login("admin")
        r = self.client.get("/api/admin/access-logs/")
        self.assertTrue(r.data)
        for row in r.data:
            self.assertNotEqual(row["action_label"], row["action"], row["action"])

    def test_login_updates_last_login(self):
        before = User.objects.get(username="efua").last_login
        self.login("efua")
        self.assertNotEqual(User.objects.get(username="efua").last_login, before)

    # ------------------------------------------------------------------ B-07 kabyè
    def test_kabye_content_and_language(self):
        self.login("admin")
        r = self.client.get("/api/contents/", {"language": "KBP"})
        self.assertTrue(r.data)
        self.assertTrue(all(c["language"] == "KBP" for c in r.data))
        self.client.credentials()
        r = self.client.post("/api/auth/register/", {
            "display_name": "Essoh", "username": "essoh", "password": "Baobab-2026", "preferred_language": "KBP",
            "child_first_name": "Pidéna", "child_birth_date": str(date.today() - timedelta(days=100)),
            "consent_data": True,
        }, format="json")
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(r.data["user"]["preferred_language"], "KBP")

    # ------------------------------------------------------------------ B-08 impact
    def test_impact_admin_only_and_flagged_fictional(self):
        self.login("akouvi")
        self.assertEqual(self.client.get("/api/admin/impact/").status_code, 403)
        self.login("admin")
        r = self.client.get("/api/admin/impact/")
        self.assertEqual(r.status_code, 200)
        self.assertTrue(r.data["donnees_fictives"])
        self.assertGreater(r.data["orientations"]["creees"], 0)
        self.assertNotIn("Ama", str(r.data))
        # Les 5 dimensions de la petite enfance, toutes présentes, dans l'ordre
        dims = r.data["dimensions"]
        self.assertEqual([d["code"] for d in dims], ["SANTE", "NUTRITION", "PRESCOLAIRE", "PROTECTION", "EVEIL"])
        sante = dims[0]
        self.assertGreater(sante["etapes"], 0)
        self.assertLessEqual(sante["faites"], sante["etapes"])

    # ------------------------------------------------------------------ B-09 USSD
    def test_ussd_menu_and_next_appointment(self):
        self.login("akouvi")
        menu = self.client.post("/api/ussd/simulate/", {"input": "*123#"}, format="json")
        self.assertEqual(menu.status_code, 200)
        self.assertTrue(menu.data["text"].startswith("[DÉMO]"))
        self.assertFalse(menu.data["end"])
        r = self.client.post("/api/ussd/simulate/", {"input": "*123*1#"}, format="json")
        self.assertIn(self.ama_vaccination().date.strftime("%d/%m"), r.data["text"])

    def test_ussd_birth_status_and_agent_callback(self):
        self.login("kafui")
        r = self.client.post("/api/ussd/simulate/", {"input": "2"}, format="json")
        self.assertIn("pièce d'identité", r.data["text"])
        self.assertIn("pas un acte officiel", r.data["text"])
        before = CommunityTask.objects.count()
        self.client.post("/api/ussd/simulate/", {"input": "*123*3#"}, format="json")
        self.client.post("/api/ussd/simulate/", {"input": "*123*3#"}, format="json")
        self.assertEqual(CommunityTask.objects.count(), before + 1)

    def test_ussd_only_own_number(self):
        self.login("akouvi")
        r = self.client.post("/api/ussd/simulate/", {"input": "*123#", "phone": "+228 91 00 00 00"}, format="json")
        self.assertEqual(r.status_code, 403)
        self.login("sante")
        self.assertEqual(self.client.post("/api/ussd/simulate/", {"input": "*123#"}, format="json").status_code, 403)

    # ------------------------------------------------------------------ B-11 droits du parent
    def test_export_only_own_child(self):
        self.login("akouvi")
        ama = Child.objects.get(code="014")
        r = self.client.get(f"/api/children/{ama.id}/export/")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data["profil"]["code"], "014")
        self.assertTrue(r.data["parcours"])
        other = Child.objects.get(code="025")
        self.assertEqual(self.client.get(f"/api/children/{other.id}/export/").status_code, 404)

    def test_delete_profile(self):
        self.login("kafui")
        kossi = Child.objects.get(code="022")
        self.assertEqual(self.client.delete(f"/api/children/{kossi.id}/").status_code, 204)
        self.assertFalse(Child.objects.filter(code="022").exists())
        self.assertFalse(BirthRecord.objects.filter(child_id=kossi.id).exists())

    # ------------------------------------------------------------------ vidéos pour les enfants
    def test_videos(self):
        data = {"title": "Compter", "youtube_id": "https://www.youtube.com/watch?app=desktop&v=SQri6iHK-Sc&t=3s",
                "category": "CHIFFRES", "language": "FR"}
        self.login("akouvi")
        self.assertIn("Bingo", [v["title"] for v in self.client.get("/api/videos/").json()])
        self.assertEqual(self.client.post("/api/videos/", data, format="json").status_code, 403)
        self.login("admin")
        added = self.client.post("/api/videos/", data, format="json")
        self.assertEqual((added.status_code, added.json()["youtube_id"]), (201, "SQri6iHK-Sc"))
        for bad in ("https://youtu.be/SQri6iHK-Sc", "https://exemple.com/watch?v=SQri6iHK-Sd", "javascript:alert(1)"):
            self.assertEqual(self.client.post("/api/videos/", {**data, "youtube_id": bad}, format="json").status_code, 400)
        self.assertEqual(self.client.delete(f"/api/videos/{added.json()['id']}/").status_code, 204)

    # ------------------------------------------------------------------ B-10 production
    def test_contents_demo_flag(self):
        self.assertFalse(Content.objects.filter(is_demo=False).exists())
        # Sur le site réel, ni les conseils créés ni les indicateurs ne sont annoncés comme fictifs.
        self.login("admin")
        data = {"title": "Titre", "summary": "Résumé", "body": "Texte", "category": "EVEIL", "language": "FR"}
        for demo in (True, False):
            with self.settings(DEMO_DATA=demo):
                self.assertEqual(self.client.post("/api/contents/", data, format="json").json()["is_demo"], demo)
                self.assertEqual(self.client.get("/api/admin/impact/").json()["donnees_fictives"], demo)
