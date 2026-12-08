"""Suivi par une sage-femme, prise en charge annoncée aux familles, localisation, déménagement, vidéos hors connexion."""
from datetime import date, timedelta

from django.core.management import call_command
from rest_framework.test import APITestCase

from core.models import Child, Conversation, Message, Referral, ServiceRequest, Structure, User, Video


class SuiviTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        call_command("seed_demo", "--reset", verbosity=0)
        cls.u = {n: User.objects.get(username=n) for n in ("sagefemme", "efua", "akouvi", "parent1", "creche", "social", "admin", "prescolaire")}

    def as_(self, name):
        self.client.force_authenticate(self.u[name])
        return self.client

    def system_messages(self, parent):
        return list(Message.objects.filter(conversation__parent=parent, kind=Message.Kind.SYSTEM).values_list("body", flat=True))

    def test_midwife_accepts_follow_up_then_plans(self):
        req = ServiceRequest.objects.get(kind="SUIVI", status="NEW")
        mother = self.u["parent1"]
        # Avant acceptation, la sage-femme sait seulement qu'un parent a écrit ; la patiente n'est pas dans sa liste
        listed = self.as_("sagefemme").get("/api/requests/").json()
        seen = next(r for r in listed if r["id"] == req.id)
        self.assertTrue(seen["identity_hidden"])
        self.assertEqual([seen[k] for k in ("parent_name", "child", "message", "contact", "child_place")], [None] * 5)
        self.assertNotIn("027", [p["child"]["code"] for p in self.as_("sagefemme").get("/api/patients/").json()])

        r = self.as_("sagefemme").post(f"/api/requests/{req.id}/advance/progress/", {"reply": "Bienvenue."}, format="json")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()["handled_by_name"], "Marie Mensah, sage-femme (démo)")
        # Acceptée : la sage-femme voit le nom, le profil et le lieu ; la famille reçoit son nom
        self.assertFalse(r.json()["identity_hidden"])
        self.assertEqual((r.json()["parent_name"], r.json()["child"]["code"]), (str(mother), "027"))
        self.assertEqual(r.json()["child_place"], "Quartier B, Commune A (démo), Lomé")
        self.assertTrue(any("prise en charge par Marie Mensah, sage-femme (démo)" in m for m in self.system_messages(mother)))
        child = Child.objects.get(code="027")
        self.assertEqual((child.midwife, child.followed_structure.name), (self.u["sagefemme"], "Maternité du centre de santé (démo)"))
        # Le rappel qui accompagne le message reste discret (il peut partir par SMS)
        self.assertEqual(child.reminders.last().message, "Une de vos demandes est prise en charge : consultez NUNYA KIDS.")

        patients = self.as_("sagefemme").get("/api/patients/").json()
        p = next(p for p in patients if p["child"]["code"] == "027")
        self.assertEqual(p["mother_name"], str(mother))
        self.assertTrue(p["conversation"])
        when = (date.today() + timedelta(days=9))
        when = when + timedelta(days=1) if when.weekday() == 6 else when
        r = self.as_("sagefemme").post(f"/api/conversations/{p['conversation']}/propose/", {
            "title": "Consultation prénatale", "category": "PRENATAL", "date": when.isoformat(), "time": "09:00"}, format="json")
        self.assertEqual(r.status_code, 201, r.content)
        p = next(p for p in self.as_("sagefemme").get("/api/patients/").json() if p["child"]["code"] == "027")
        self.assertEqual(p["next_appointment"]["date"], when.isoformat())
        # Efua, déjà suivie, figure aussi dans la liste ; une autre sage-femme ne verrait rien
        self.assertIn("025", [x["child"]["code"] for x in patients])
        self.assertEqual(self.as_("efua").get("/api/patients/").status_code, 403)

    def test_follow_up_request_rules(self):
        child = Child.objects.get(code="025")
        maternity = Structure.objects.get(name="Clinique privée Espoir (démo)")
        c = self.as_("efua")
        ok = c.post("/api/requests/", {"kind": "SUIVI", "to_structure_id": maternity.id, "child": child.id}, format="json")
        self.assertEqual(ok.status_code, 201, ok.content)
        self.assertEqual(ok.json()["category"], "Suivi de grossesse")
        again = c.post("/api/requests/", {"kind": "SUIVI", "to_structure_id": maternity.id, "child": child.id}, format="json")
        self.assertEqual(again.status_code, 400)
        social = Structure.objects.get(name="Service social (démo)")
        wrong = c.post("/api/requests/", {"kind": "SUIVI", "to_structure_id": social.id, "child": child.id}, format="json")
        self.assertEqual(wrong.status_code, 400)

    def test_other_institutions_announce_who_takes_charge(self):
        req = ServiceRequest.objects.get(category="Accueil en crèche")
        r = self.as_("creche").post(f"/api/requests/{req.id}/advance/progress/", {}, format="json")
        self.assertEqual(r.status_code, 200)
        self.assertTrue(any("prise en charge par Crèche Les Petits Pas (démo)" in m for m in self.system_messages(req.parent)))
        # Orientation : l'accueil confirmé est annoncé à la famille avec le nom du service
        ref = Referral.objects.filter(status__in=["CREATED", "RECEIVED"], to_structure=self.u["prescolaire"].structure).first()
        if ref:
            self.as_("prescolaire").post(f"/api/referrals/{ref.id}/confirm/")
            self.assertTrue(any(ref.reference in m and "prise en charge" in m for m in self.system_messages(ref.child.parent)))

    def test_localities_and_location(self):
        data = self.as_("akouvi").get("/api/localities/").json()
        commune_a = next(c for c in data["communes"] if c["name"] == "Commune A (démo)")
        self.assertIn("Quartier A", commune_a["quartiers"])
        self.assertIn("Togo", data["countries"])
        ama = Child.objects.get(parent=self.u["akouvi"], code="014")
        c = self.as_("akouvi")
        r = c.patch(f"/api/children/{ama.id}/", {"commune": "Commune A (démo)", "quartier": "Quartier A"}, format="json")
        self.assertEqual((r.status_code, r.json()["quartier"]), (200, "Quartier A"))
        self.assertEqual(c.patch(f"/api/children/{ama.id}/", {"quartier": "<script>"}, format="json").status_code, 400)
        # Structure de suivi indiquée par la famille : dans la liste, ou écrite si elle n'y est pas
        social = Structure.objects.get(name="Service social (démo)")
        self.assertEqual(c.patch(f"/api/children/{ama.id}/", {"followed_structure_id": social.id}, format="json").status_code, 400)
        cms = Structure.objects.get(name="Maternité du CMS de Tokoin (démo)")
        r = c.patch(f"/api/children/{ama.id}/", {"followed_structure_id": cms.id}, format="json").json()
        self.assertEqual(r["followed_structure"]["facility_label"], "Centre médico-social (CMS)")
        r = c.patch(f"/api/children/{ama.id}/", {"followed_structure_id": None, "followed_elsewhere": "Clinique Ami, Bè"}, format="json").json()
        self.assertEqual((r["followed_structure"], r["followed_elsewhere"]), (None, "Clinique Ami, Bè"))
        # Commune de naissance reconnue à la déclaration (structure qui déclare)
        kossi = Child.objects.get(code="022")
        self.assertEqual((kossi.birth_commune, kossi.birth_quartier), ("Commune A (démo)", "Quartier A"))

    def test_move_informs_structures_in_charge(self):
        child = Child.objects.get(code="025")
        c = self.as_("efua")
        r = c.post(f"/api/children/{child.id}/move/", {"commune": "Commune B (démo)", "quartier": "Tokoin",
                                                       "note": "Chez ma sœur"}, format="json")
        self.assertEqual(r.status_code, 200, r.content)
        self.assertIn("Maternité du centre de santé (démo)", r.json()["informed"])
        self.assertEqual(r.json()["quartier"], "Tokoin")
        conv = Conversation.objects.filter(child=child, structure__name="Maternité du centre de santé (démo)").first()
        last = conv.messages.order_by("-created_at").first()
        self.assertTrue(last.from_family and "Déménagement signalé" in last.body and "Tokoin" in last.body)
        self.assertEqual(len(Child.objects.get(pk=child.pk).moves), 1)
        self.assertEqual(c.post(f"/api/children/{child.id}/move/", {"commune": "Commune B (démo)", "quartier": "Tokoin"},
                                format="json").status_code, 400)  # même adresse
        self.assertEqual(c.post(f"/api/children/{child.id}/move/", {"commune": "", "quartier": "Tokoin"}, format="json").status_code, 400)
        # La sage-femme voit le déménagement dans sa liste
        p = next(p for p in self.as_("sagefemme").get("/api/patients/").json() if p["child"]["code"] == "025")
        self.assertTrue(p["moved_at"])
        self.assertEqual(p["quartier"], "Tokoin")

    def test_video_files_for_offline(self):
        c = self.as_("admin")
        r = c.post("/api/videos/", {"title": "Comptine", "youtube_id": "https://exemple.org/videos/comptine.mp4",
                                    "category": "CHANSON", "language": "FR"}, format="json")
        self.assertEqual(r.status_code, 201, r.content)
        self.assertEqual((r.json()["file_url"], r.json()["youtube_id"]), ("https://exemple.org/videos/comptine.mp4", None))
        r = c.post("/api/videos/", {"title": "Chanson", "link": "https://youtu.be/abcdefghijk", "category": "CHANSON",
                                    "language": "FR"}, format="json")
        self.assertEqual((r.status_code, r.json()["youtube_id"]), (201, "abcdefghijk"))
        bad = c.post("/api/videos/", {"title": "X", "youtube_id": "http://exemple.org/a.mp4", "category": "CHANSON"}, format="json")
        self.assertEqual(bad.status_code, 400)  # sans https : refusé
        self.assertEqual(Video.objects.filter(file_url__endswith="comptine.mp4").count(), 1)

    def test_only_a_midwife_accepts_a_follow_up(self):
        req = ServiceRequest.objects.get(kind="SUIVI", status="NEW")
        # Un compte « centre de santé » rattaché à la maternité peut accuser réception, pas accepter le suivi
        other = User.objects.create_user("accueil_maternite", password="x-Demo-1234!", role="SANTE", structure=req.to_structure)
        self.client.force_authenticate(other)
        self.assertEqual(self.client.post(f"/api/requests/{req.id}/advance/progress/", {}, format="json").status_code, 403)
        self.assertEqual(self.client.post(f"/api/requests/{req.id}/advance/receive/", {}, format="json").status_code, 200)
        self.assertIsNone(Child.objects.get(code="027").midwife)

    def test_midwife_ends_follow_up(self):
        child = Child.objects.get(code="025")
        self.assertEqual(self.as_("efua").post(f"/api/patients/{child.id}/end/").status_code, 403)
        r = self.as_("sagefemme").post(f"/api/patients/{child.id}/end/", {"message": "Relais vers la maternité de Tokoin."}, format="json")
        self.assertEqual(r.status_code, 200, r.content)
        child.refresh_from_db()
        self.assertEqual((child.midwife, child.followed_structure), (None, None))
        last = self.system_messages(self.u["efua"])[-1]
        self.assertIn("Le suivi par Marie Mensah, sage-femme (démo)", last)
        self.assertIn("Relais vers la maternité de Tokoin.", last)
        self.assertEqual(child.reminders.last().message, "Votre suivi a changé : consultez NUNYA KIDS.")
        self.assertNotIn("025", [p["child"]["code"] for p in self.as_("sagefemme").get("/api/patients/").json()])
        # Une seconde fois : ce profil n'est plus suivi par elle
        self.assertEqual(self.as_("sagefemme").post(f"/api/patients/{child.id}/end/").status_code, 403)

    def test_admin_keeps_the_place_directory(self):
        st = Structure.objects.get(name="Service social (démo)")
        self.assertEqual(self.as_("efua").patch(f"/api/structures/{st.id}/", {"commune": "X"}, format="json").status_code, 403)
        c = self.as_("admin")
        r = c.patch(f"/api/structures/{st.id}/", {"commune": "  Commune  D  ", "area": "Kodjoviakopé"}, format="json")
        self.assertEqual((r.status_code, r.json()["commune"], r.json()["area"]), (200, "Commune D", "Kodjoviakopé"))
        self.assertEqual(c.patch(f"/api/structures/{st.id}/", {"facility": "CLINIQUE"}, format="json").status_code, 400)
        self.assertEqual(c.patch(f"/api/structures/{st.id}/", {"commune": "<b>"}, format="json").status_code, 400)
        r = c.post("/api/structures/", {"name": "Clinique test", "kind": "MATERNITE", "area": "Bè", "commune": "Commune C (démo)",
                                        "facility": "CLINIQUE"}, format="json")
        self.assertEqual((r.status_code, r.json()["facility_label"], r.json()["country"]), (201, "Clinique privée", "Togo"))
        communes = {x["name"]: x["quartiers"] for x in c.get("/api/localities/").json()["communes"]}
        self.assertIn("Kodjoviakopé", communes["Commune D"])
