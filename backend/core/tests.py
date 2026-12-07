from datetime import date, timedelta

from django.core.cache import cache
from django.core.management import call_command
from rest_framework.test import APITestCase

from core.models import (AccessLog, BirthRecord, Child, Content, Conversation, JourneyStep, Message, Referral, Reminder,
                         ServiceRequest, Structure)


class NunyaApiTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        call_command("seed_demo", "--reset", verbosity=0)

    def setUp(self):
        cache.clear()  # compteurs de connexion et throttles remis à zéro entre les tests

    def login(self, username, password="demo1234"):
        r = self.client.post("/api/auth/login/", {"username": username, "password": password}, format="json")
        self.assertEqual(r.status_code, 200, r.data)
        self.client.credentials(HTTP_AUTHORIZATION=f"Token {r.data['token']}")
        return r.data

    def test_login_wrong_password(self):
        r = self.client.post("/api/auth/login/", {"username": "akouvi", "password": "x"}, format="json")
        self.assertEqual(r.status_code, 400)

    def test_login_role_mismatch(self):
        r = self.client.post("/api/auth/login/", {"username": "akouvi", "password": "demo1234", "role": "SANTE"},
                             format="json")
        self.assertEqual(r.status_code, 400)

    def test_register_creates_child_and_journey(self):
        r = self.client.post("/api/auth/register/", {
            "display_name": "Essi", "username": "essi", "password": "Baobab-2026",
            "child_first_name": "Kossi", "child_birth_date": str(date.today() - timedelta(days=200)),
            "consent_data": True, "consent_sharing": True,
        }, format="json")
        self.assertEqual(r.status_code, 201, r.data)
        child = Child.objects.get(parent__username="essi")
        self.assertEqual(child.steps.count(), 6)  # dont « Préparer l'entrée au primaire »
        self.assertIsNotNone(child.consent_date)

    def test_register_requires_consent(self):
        r = self.client.post("/api/auth/register/", {
            "display_name": "X", "username": "x1", "password": "Baobab-2026", "child_first_name": "Y",
            "child_birth_date": "2025-01-01", "consent_data": False}, format="json")
        self.assertEqual(r.status_code, 400)

    def test_parent_sees_only_own_children(self):
        self.login("akouvi")
        r = self.client.get("/api/children/")
        self.assertEqual([c["code"] for c in r.data], ["014"])
        other = Child.objects.exclude(parent__username="akouvi").first()
        self.assertEqual(self.client.get(f"/api/children/{other.id}/").status_code, 404)

    def test_parent_dashboard(self):
        self.login("akouvi")
        r = self.client.get("/api/dashboard/")
        c = r.data["children"][0]
        # Vaccination fixée à J+6, reportée au jour ouvré suivant si J+6 tombe un dimanche
        vacc = JourneyStep.objects.get(child__parent__username="akouvi", category="VACCINATION", status="UPCOMING")
        self.assertIn(c["days_to_next"], (6, 7))
        self.assertEqual(c["days_to_next"], (vacc.date - date.today()).days)
        self.assertEqual(c["open_referrals"], 1)

    def test_professional_cannot_access_family_endpoints(self):
        self.login("sante")
        self.assertEqual(self.client.get("/api/children/").status_code, 403)
        self.assertEqual(self.client.get("/api/steps/").status_code, 403)

    def test_professional_sees_minimal_child_data_only(self):
        self.login("prescolaire")
        r = self.client.get("/api/referrals/?direction=in")
        self.assertTrue(r.data)
        for ref in r.data:
            self.assertEqual(set(ref["child"].keys()), {"code", "label", "age_label", "stage"})
            self.assertEqual(ref["to_structure"]["name"], "Centre d'éveil de Tokoin (démo)")
        self.assertTrue(AccessLog.objects.filter(user__username="prescolaire", action="list").exists())

    def test_referral_requires_consent(self):
        child = Child.objects.get(code="003")
        child.consent_sharing = False
        child.save()
        self.login("sante")
        r = self.client.post("/api/referrals/", {"child_code": "003", "to_structure_id": 2,
                                                 "reason": "Activité d'éveil recommandée."}, format="json")
        self.assertEqual(r.status_code, 400)

    def test_referral_full_workflow_updates_parent_journey(self):
        self.login("sante")
        eveil_id = self.client.get("/api/structures/").data
        eveil_id = next(s["id"] for s in eveil_id if s["kind"] == "PRESCOLAIRE")
        r = self.client.post("/api/referrals/", {"child_code": "14", "to_structure_id": eveil_id,
                                                 "reason": "Lecture partagée recommandée."}, format="json")
        self.assertEqual(r.status_code, 201, r.data)
        ref_id = r.data["id"]
        # le centre de santé n'est pas destinataire : il ne peut pas confirmer
        self.assertEqual(self.client.post(f"/api/referrals/{ref_id}/confirm/").status_code, 403)
        self.login("prescolaire")
        self.assertEqual(self.client.post(f"/api/referrals/{ref_id}/receive/").status_code, 200)
        self.assertEqual(self.client.post(f"/api/referrals/{ref_id}/confirm/").data["status"], "CONFIRMED")
        step = JourneyStep.objects.get(referral_id=ref_id)
        self.assertEqual(step.status, "DONE")
        self.login("akouvi")
        refs = self.client.get("/api/referrals/").data
        self.assertIn(ref_id, [x["id"] for x in refs])

    def test_invalid_transition(self):
        ref = Referral.objects.get(reference="ORI-013")  # statut CREATED
        self.login("prescolaire")
        self.assertEqual(self.client.post(f"/api/referrals/{ref.id}/close/").status_code, 400)

    def test_health_center_schedules_appointment_with_reminder(self):
        self.login("sante")
        r = self.client.post("/api/pro/appointments/", {
            "child_code": "007", "title": "Consultation de suivi", "category": "CONSULTATION",
            "date": str(date.today() + timedelta(days=4))}, format="json")
        self.assertEqual(r.status_code, 201, r.data)
        step = Child.objects.get(code="007").steps.get(category="CONSULTATION")
        self.assertEqual(step.status, "UPCOMING")
        self.assertTrue(step.reminders.exists())
        self.assertNotIn("Consultation", step.reminders.first().message)  # message discret

    def test_parent_cannot_change_professional_date(self):
        self.login("akouvi")
        step = JourneyStep.objects.get(child__code="014", category="VACCINATION")
        r = self.client.patch(f"/api/steps/{step.id}/", {"date": str(date.today())}, format="json")
        self.assertEqual(r.status_code, 400)

    def test_parent_adds_step_with_reminder(self):
        self.login("akouvi")
        ama = Child.objects.get(code="014")
        r = self.client.post("/api/steps/", {"child": ama.id, "title": "Atelier d'éveil", "category": "EVEIL",
                                             "status": "UPCOMING", "date": str(date.today() + timedelta(days=3))},
                             format="json")
        self.assertEqual(r.status_code, 201, r.data)
        self.assertTrue(r.data["has_reminder"])

    def test_contents_drafts_hidden_from_parents_and_admin_validation(self):
        self.login("akouvi")
        titles = [c["title"] for c in self.client.get("/api/contents/").data]
        self.assertNotIn("Bien nourrir son enfant (Éwé)", titles)
        self.assertEqual(self.client.post("/api/contents/", {}).status_code, 403)
        self.login("admin")
        draft = Content.objects.filter(status="DRAFT").first()
        r = self.client.post(f"/api/contents/{draft.id}/validate/")
        self.assertEqual(r.data["status"], "VALIDATED")

    def test_parent_can_delete_child_profile(self):
        self.login("akouvi")
        ama = Child.objects.get(code="014")
        self.assertEqual(self.client.delete(f"/api/children/{ama.id}/").status_code, 204)
        self.assertFalse(Child.objects.filter(code="014").exists())

    def test_agent_tasks_and_admin_logs(self):
        self.login("agent")
        tasks = self.client.get("/api/tasks/").data
        r = self.client.patch(f"/api/tasks/{tasks[0]['id']}/", {"status": "DONE"}, format="json")
        self.assertEqual(r.data["status"], "DONE")
        self.assertEqual(self.client.get("/api/admin/users/").status_code, 403)
        self.login("admin")
        self.assertTrue(self.client.get("/api/admin/access-logs/").data)

    # ------------------------------------------------------------------ limitation des connexions
    def _bad_login(self, username="akouvi"):
        return self.client.post("/api/auth/login/", {"username": username, "password": "mauvais"}, format="json")

    def test_login_locked_after_five_failures(self):
        for _ in range(4):
            self.assertEqual(self._bad_login().status_code, 400)
        r = self._bad_login()
        self.assertEqual(r.status_code, 429)
        # même le bon mot de passe est refusé pendant le blocage
        r = self.client.post("/api/auth/login/", {"username": "akouvi", "password": "demo1234"}, format="json")
        self.assertEqual(r.status_code, 429)
        self.assertIn("15 minutes", r.data["detail"])

    def test_lock_does_not_reveal_account_existence(self):
        for _ in range(5):
            r = self._bad_login("inconnu-xyz")
        self.assertEqual(r.status_code, 429)

    def test_successful_login_resets_counter(self):
        for _ in range(4):
            self._bad_login()
        self.login("akouvi")
        for _ in range(4):
            self.assertEqual(self._bad_login().status_code, 400)

    def test_lock_is_per_username(self):
        for _ in range(5):
            self._bad_login("akouvi")
        self.login("sante")

    # ------------------------------------------------------------------ comptes professionnels
    def _structure_id(self, kind):
        from core.models import Structure
        return Structure.objects.filter(kind=kind).first().id

    def test_admin_creates_pro_account_and_it_can_log_in(self):
        self.login("admin")
        r = self.client.post("/api/admin/users/", {"display_name": "Centre B (démo)", "username": "centre.b",
                                                   "role": "SANTE", "structure_id": self._structure_id("SANTE")},
                             format="json")
        self.assertEqual(r.status_code, 201, r.data)
        pwd = r.data["temporary_password"]
        self.assertGreaterEqual(len(pwd), 10)
        self.assertFalse(AccessLog.objects.filter(object_ref__contains=pwd).exists())
        self.client.credentials()
        self.login("centre.b", pwd)

    def test_only_admin_can_create_accounts(self):
        self.login("sante")
        r = self.client.post("/api/admin/users/", {"display_name": "X", "username": "xx1", "role": "SANTE",
                                                   "structure_id": self._structure_id("SANTE")}, format="json")
        self.assertEqual(r.status_code, 403)

    def test_admin_cannot_create_parent_account(self):
        self.login("admin")
        r = self.client.post("/api/admin/users/", {"display_name": "X", "username": "pp1", "role": "PARENT"},
                             format="json")
        self.assertEqual(r.status_code, 400)

    def test_structure_must_match_role(self):
        self.login("admin")
        r = self.client.post("/api/admin/users/", {"display_name": "X", "username": "pp2", "role": "SOCIAL",
                                                   "structure_id": self._structure_id("PRESCOLAIRE")}, format="json")
        self.assertEqual(r.status_code, 400)
        self.assertIn("structure_id", r.data)
        r = self.client.post("/api/admin/users/", {"display_name": "X", "username": "pp3", "role": "SOCIAL"},
                             format="json")
        self.assertEqual(r.status_code, 400)

    def test_duplicate_username_refused(self):
        self.login("admin")
        r = self.client.post("/api/admin/users/", {"display_name": "X", "username": "SANTE", "role": "SANTE",
                                                   "structure_id": self._structure_id("SANTE")}, format="json")
        self.assertEqual(r.status_code, 400)
        self.assertIn("username", r.data)

    def test_only_admin_creates_structures(self):
        self.login("sante")
        self.assertEqual(self.client.post("/api/structures/", {"name": "X", "kind": "SANTE"}, format="json").status_code, 403)
        self.login("admin")
        r = self.client.post("/api/structures/", {"name": "Centre de santé B (démo)", "kind": "SANTE", "area": "Quartier C"}, format="json")
        self.assertEqual(r.status_code, 201)


class ParcoursCompletTests(APITestCase):
    """Grossesse → naissance → mairie, demandes, régularisation, messagerie."""

    @classmethod
    def setUpTestData(cls):
        call_command("seed_demo", "--reset", verbosity=0)

    def setUp(self):
        cache.clear()

    def login(self, username, password="demo1234"):
        r = self.client.post("/api/auth/login/", {"username": username, "password": password}, format="json")
        self.assertEqual(r.status_code, 200, r.data)
        self.client.credentials(HTTP_AUTHORIZATION=f"Token {r.data['token']}")

    # ------------------------------------------------------------------ grossesse
    def test_register_pregnancy_creates_prenatal_journey(self):
        r = self.client.post("/api/auth/register/", {
            "display_name": "Abla", "username": "abla", "password": "Baobab-2026", "profile_type": "GROSSESSE",
            "pregnancy_month": 5, "consent_data": True, "consent_sharing": True}, format="json")
        self.assertEqual(r.status_code, 201, r.data)
        g = Child.objects.get(parent__username="abla")
        self.assertEqual(g.stage, "GROSSESSE")
        self.assertIsNone(g.birth_date)
        self.assertIn(g.pregnancy_month, (4, 5, 6))
        cats = set(g.steps.values_list("category", flat=True))
        self.assertTrue({"PRENATAL", "NAISSANCE", "ETAT_CIVIL"} <= cats)
        self.assertFalse(g.steps.filter(category="VACCINATION").exists())

    def test_pregnancy_requires_expected_date_or_month(self):
        r = self.client.post("/api/auth/register/", {
            "display_name": "X", "username": "xg", "password": "Baobab-2026", "profile_type": "GROSSESSE",
            "consent_data": True}, format="json")
        self.assertEqual(r.status_code, 400)

    def test_professional_sees_pregnancy_label_only(self):
        self.login("sagefemme")
        r = self.client.post("/api/pro/appointments/", {"child_code": "025", "title": "Consultation prénatale",
                                                        "category": "PRENATAL", "date": str(date.today() + timedelta(days=5)),
                                                        "time": "09:00"}, format="json")
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(r.data["child_info"]["label"], "Grossesse n° 025")
        self.assertNotIn("first_name", r.data["child_info"])
        step = JourneyStep.objects.get(pk=r.data["id"])
        self.assertEqual(step.structure.kind, "MATERNITE")
        self.assertTrue(step.reminders.exists())

    def test_vaccination_refused_for_pregnancy(self):
        self.login("sante")
        r = self.client.post("/api/pro/appointments/", {"child_code": "025", "title": "Vaccin", "category": "VACCINATION",
                                                        "date": str(date.today() + timedelta(days=5))}, format="json")
        self.assertEqual(r.status_code, 400)

    # ------------------------------------------------------------------ naissance → mairie
    def test_birth_declared_then_processed_by_mairie(self):
        self.login("sante")
        mairie_id = Structure.objects.get(kind="MAIRIE").id
        r = self.client.post("/api/births/", {"child_code": "025", "birth_date": str(date.today()), "first_name": "Yao",
                                              "mairie_id": mairie_id}, format="json")
        self.assertEqual(r.status_code, 201, r.data)
        rec_id = r.data["id"]
        self.assertEqual(r.data["status"], "SENT")
        g = Child.objects.get(code="025")
        self.assertEqual(g.stage, "NE")  # le même profil continue : grossesse → enfant
        self.assertTrue(g.steps.filter(category="PRENATAL", status="DONE").exists())  # historique conservé
        self.assertTrue(g.steps.filter(category="VACCINATION").exists())
        # le centre de santé ne peut pas confirmer à la place de la mairie
        self.assertEqual(self.client.post(f"/api/births/{rec_id}/advance/confirm/").status_code, 403)
        self.login("mairie")
        self.assertEqual(self.client.post(f"/api/births/{rec_id}/advance/receive/").data["status"], "RECEIVED")
        r = self.client.post(f"/api/births/{rec_id}/advance/request_info/", {"note": "Pièce d'identité d'un parent."}, format="json")
        self.assertEqual(r.data["status"], "INCOMPLETE")
        self.login("efua")
        self.assertEqual(self.client.get("/api/births/").data[0]["missing_info"], "Pièce d'identité d'un parent.")
        self.assertEqual(self.client.post(f"/api/births/{rec_id}/provided/").data["status"], "PROCESSING")
        self.login("mairie")
        self.assertEqual(self.client.post(f"/api/births/{rec_id}/advance/confirm/").data["status"], "CONFIRMED")
        self.assertEqual(g.steps.get(category="ETAT_CIVIL").status, "DONE")
        self.assertTrue(AccessLog.objects.filter(user__username="mairie", resource="birth").exists())

    def test_birth_requires_consent_and_role(self):
        Child.objects.filter(code="025").update(consent_sharing=False)
        self.login("sante")
        r = self.client.post("/api/births/", {"child_code": "025", "birth_date": str(date.today())}, format="json")
        self.assertEqual(r.status_code, 400)
        self.login("efua")
        self.assertEqual(self.client.post("/api/births/", {"child_code": "025"}, format="json").status_code, 403)

    def test_mairie_does_not_see_unsent_records(self):
        self.login("sante")
        self.client.post("/api/births/", {"child_code": "025", "birth_date": str(date.today())}, format="json")
        self.login("mairie")
        refs = [b["reference"] for b in self.client.get("/api/births/").data]
        self.assertNotIn(BirthRecord.objects.get(child__code="025").reference, refs)

    def test_parent_declares_birth(self):
        self.login("efua")
        g = Child.objects.get(code="025")
        r = self.client.post(f"/api/children/{g.id}/declare_birth/", {"birth_date": str(date.today()), "first_name": "Afi"}, format="json")
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["stage"], "NE")
        self.assertEqual(r.data["first_name"], "Afi")

    # ------------------------------------------------------------------ régularisation
    def test_past_unconfirmed_step_is_flagged_and_regularized(self):
        self.login("akouvi")
        step = JourneyStep.objects.get(child__code="014", title="Séance conseil nutrition")
        self.assertTrue(self.client.get(f"/api/steps/{step.id}/").data["needs_regularization"])
        self.assertEqual(self.client.get("/api/dashboard/").data["children"][0]["to_regularize"], 1)
        r = self.client.post(f"/api/steps/{step.id}/regularize/", {"outcome": "not_done", "reason": "Enfant malade",
                                                                   "want_new": True}, format="json")
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["status"], "NOT_DONE")
        req = ServiceRequest.objects.get(pk=r.data["request"]["id"])
        self.assertEqual(req.kind, "REGULARISATION")
        self.assertEqual(req.to_structure.kind, "NUTRITION")
        # le service destinataire voit la demande, sans le prénom de l'enfant ni le nom du parent
        self.login("nutrition")
        data = self.client.get("/api/requests/").data
        self.assertEqual(len(data), 1)
        self.assertIsNone(data[0]["child_first_name"])
        self.assertIsNone(data[0]["parent_name"])
        self.assertEqual(self.client.post(f"/api/requests/{req.id}/advance/resolve/", {"reply": "Nouveau rendez-vous lundi."},
                                          format="json").data["status"], "RESOLVED")

    def test_future_step_cannot_be_regularized_as_done(self):
        self.login("akouvi")
        step = JourneyStep.objects.get(child__code="014", category="VACCINATION")
        self.assertEqual(self.client.post(f"/api/steps/{step.id}/regularize/", {"outcome": "done"}, format="json").status_code, 400)
        self.assertEqual(self.client.post(f"/api/steps/{step.id}/confirm_presence/").data["status"], "CONFIRMED")

    # ------------------------------------------------------------------ demandes
    def test_inscription_request_flow_and_isolation(self):
        self.login("akouvi")
        creche = Structure.objects.get(name="Crèche Les Petits Pas (démo)")
        ama = Child.objects.get(code="014")
        r = self.client.post("/api/requests/", {"kind": "INSCRIPTION", "to_structure_id": creche.id, "child": ama.id,
                                                "category": "Accueil en crèche", "message": "Le matin."}, format="json")
        self.assertEqual(r.status_code, 201, r.data)
        self.login("creche")
        mine = self.client.get("/api/requests/").data
        self.assertIn(r.data["id"], [x["id"] for x in mine])
        self.assertEqual(next(x for x in mine if x["id"] == r.data["id"])["child_first_name"], "Ama")
        self.login("prescolaire")  # autre structure préscolaire : ne voit pas la demande
        self.assertNotIn(r.data["id"], [x["id"] for x in self.client.get("/api/requests/").data])
        self.assertEqual(self.client.post(f"/api/requests/{r.data['id']}/advance/receive/").status_code, 404)

    def test_request_target_must_match_kind(self):
        self.login("akouvi")
        social = Structure.objects.get(kind="SOCIAL")
        r = self.client.post("/api/requests/", {"kind": "INSCRIPTION", "to_structure_id": social.id,
                                                "child": Child.objects.get(code="014").id, "category": "x"}, format="json")
        self.assertEqual(r.status_code, 400)
        r = self.client.post("/api/requests/", {"kind": "SOCIAL", "to_structure_id": social.id, "category": "Aide familiale"}, format="json")
        self.assertEqual(r.status_code, 201)

    # ------------------------------------------------------------------ messagerie
    def test_messaging_and_appointment_proposal(self):
        conv = Conversation.objects.get(parent__username="efua")
        self.login("sagefemme")
        convs = self.client.get("/api/conversations/").data
        self.assertEqual(convs[0]["unread"], 1)
        msgs = self.client.get(f"/api/conversations/{conv.id}/messages/").data
        self.assertEqual(len(msgs), 3)
        self.assertEqual(self.client.get("/api/conversations/").data[0]["unread"], 0)
        self.assertEqual(self.client.post(f"/api/conversations/{conv.id}/send/", {"body": "Apportez votre carnet."}, format="json").status_code, 201)
        r = self.client.post(f"/api/conversations/{conv.id}/propose/", {"title": "Consultation prénatale", "category": "PRENATAL",
                                                                     "date": str(date.today() + timedelta(days=4)), "time": "09:30"}, format="json")
        self.assertEqual(r.status_code, 201, r.data)
        self.login("efua")
        steps = self.client.get("/api/steps/").data
        self.assertIn(r.data["id"], [x["id"] for x in steps])
        self.assertEqual(self.client.get("/api/dashboard/").data["unread_messages"], 2)

    def test_messaging_isolation(self):
        conv = Conversation.objects.get(parent__username="efua")
        for u in ("akouvi", "sante", "mairie"):
            self.login(u)
            self.assertEqual(self.client.get(f"/api/conversations/{conv.id}/messages/").status_code, 404, u)
        self.login("sante")
        self.assertEqual(self.client.post(f"/api/conversations/{conv.id}/propose/", {}, format="json").status_code, 404)

    def test_parent_opens_conversation_with_mairie(self):
        self.login("kafui")
        mairie = Structure.objects.get(kind="MAIRIE")
        r = self.client.post("/api/conversations/", {"structure_id": mairie.id, "subject": "Pièces demandées",
                                                     "body": "Où dois-je déposer la pièce ?"}, format="json")
        self.assertEqual(r.status_code, 201, r.data)
        self.login("mairie")
        self.assertEqual(self.client.get("/api/conversations/").data[0]["subject"], "Pièces demandées")
        self.assertEqual(self.client.post(f"/api/conversations/{r.data['id']}/propose/", {}, format="json").status_code, 403)

    def test_dashboards_new_roles(self):
        self.login("mairie")
        self.assertEqual(self.client.get("/api/dashboard/").data["stats"]["incomplete"], 1)
        self.login("sagefemme")
        self.assertEqual(self.client.get("/api/dashboard/").data["stats"]["unread_messages"], 1)

    def test_birth_keeps_single_birth_and_civil_steps(self):
        """Après la naissance, le parcours continue sans doublon : une étape « Naissance », une étape état civil ouverte."""
        self.login("sante")
        r = self.client.post("/api/births/", {"child_code": "025", "birth_date": str(date.today()), "first_name": "Yawa",
                                              "mairie_id": Structure.objects.get(kind="MAIRIE").id}, format="json")
        self.assertEqual(r.status_code, 201, r.data)
        child = Child.objects.get(code="025")
        self.assertEqual(child.steps.filter(category="NAISSANCE").count(), 1)
        self.assertEqual(child.steps.filter(category="NAISSANCE").first().title, "Naissance")
        self.assertEqual(child.steps.filter(category="ETAT_CIVIL").exclude(status="DONE").count(), 1)
        self.assertTrue(child.steps.filter(category="VACCINATION").exists())
