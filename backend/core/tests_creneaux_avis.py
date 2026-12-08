"""Planification des créneaux, demandes anonymes jusqu'à l'acceptation (suivi, mairie), ville → quartier → commune,
notes et avis sur les établissements de santé, vidéos de conseils pour les femmes enceintes."""
from datetime import date, datetime, time, timedelta

from django.core.management import call_command
from django.test import SimpleTestCase
from rest_framework.test import APITestCase

from core import scheduling as sc
from core.models import BirthRecord, Child, Conversation, Message, ServiceRequest, Structure, StructureReview, User


def T(s):
    return time.fromisoformat(s)


class SchedulingTests(SimpleTestCase):
    def test_example_buffer_after_busy(self):
        # 06:00 – 07:00 occupé, 15 min de battement : premier créneau 07:15 – 08:15, puis 08:30 – 09:30
        slots = sc.free_slots([(T("06:00"), T("07:00"))], start=T("06:00"))
        self.assertEqual(slots[:2], [(T("07:15"), T("08:15")), (T("08:30"), T("09:30"))])

    def test_no_overlap_and_end_of_day(self):
        busy = [(T("09:00"), T("10:00")), (T("09:30"), T("11:00")), (T("15:30"), T("16:00"))]
        slots = sc.free_slots(busy)
        self.assertEqual(slots[0], (T("07:00"), T("08:00")))
        for a, b in slots:
            self.assertLessEqual(b, T("17:00"))
            self.assertIsNone(sc.conflict(busy, a, 60), (a, b))
        # entre deux créneaux proposés : au moins le battement
        for (a1, b1), (a2, _) in zip(slots, slots[1:]):
            self.assertGreaterEqual(sc.to_min(a2) - sc.to_min(b1), 15)
        # 07:00 – 08:00 tient avant 09:00 (08:00 + 15 min < 09:00), mais pas 08:15 – 09:15
        self.assertNotIn((T("08:15"), T("09:15")), slots)
        self.assertIn((T("11:15"), T("12:15")), slots)
        # 16:00 + 15 min = 16:15 : un créneau d'une heure ne tient plus avant 17:00
        self.assertFalse(any(a >= T("15:00") for a, _ in slots))

    def test_full_day_and_not_before(self):
        self.assertEqual(sc.free_slots([(T("06:00"), T("18:00"))]), [])
        self.assertEqual(sc.free_slots([], not_before=T("10:07"))[0], (T("10:15"), T("11:15")))
        self.assertEqual(sc.free_slots([], not_before=T("16:20")), [])

    def test_conflict_rules(self):
        busy = [(T("07:00"), T("08:00"))]
        self.assertIsNotNone(sc.conflict(busy, T("08:00"), 60))   # collé : pas de battement
        self.assertIsNotNone(sc.conflict(busy, T("06:00"), 60))   # se termine pile au début
        self.assertIsNone(sc.conflict(busy, T("08:15"), 60))
        self.assertIsNone(sc.conflict(busy, T("05:45"), 60))

    def test_suggest_skips_sunday_and_past(self):
        monday = date(2026, 12, 7)
        sunday = monday - timedelta(days=1)
        found = sc.suggest(lambda d: [], first_day=sunday, now=datetime.combine(sunday, T("08:00")), count=3)
        self.assertTrue(all(d.weekday() != 6 for d, _, _ in found))
        self.assertEqual(found[0], (monday, T("07:00"), T("08:00")))
        late = sc.suggest(lambda d: [], first_day=monday, now=datetime.combine(monday, T("16:30")), count=1)
        self.assertEqual(late[0][0], monday + timedelta(days=1))


class FlowTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        call_command("seed_demo", "--reset", verbosity=0)
        cls.u = {n: User.objects.get(username=n) for n in ("sagefemme", "efua", "akouvi", "parent1", "parent2", "mairie",
                                                         "admin", "sante")}

    def as_(self, name):
        self.client.force_authenticate(self.u[name])
        return self.client

    def family_messages(self, parent):
        return list(Message.objects.filter(conversation__parent=parent, kind=Message.Kind.SYSTEM).values_list("body", flat=True))

    # ---- demande de suivi : anonyme jusqu'à l'acceptation
    def test_follow_up_request_anonymous_until_accepted(self):
        dash = self.as_("sagefemme").get("/api/dashboard/").json()
        note = next(n for n in dash["notifications"] if n["kind"] == "SUIVI")
        self.assertIn("Un parent a envoyé une demande de suivi", note["text"])
        self.assertNotIn("Parent 1", str(dash["notifications"]))
        req = ServiceRequest.objects.get(kind="SUIVI", status="NEW")
        seen = self.as_("sagefemme").get(f"/api/requests/{req.id}/").json()
        self.assertTrue(seen["identity_hidden"])
        self.assertIsNone(seen["parent_name"])
        self.assertNotIn("Parent 1", str(seen))
        r = self.as_("sagefemme").post(f"/api/requests/{req.id}/advance/progress/", {}, format="json").json()
        self.assertEqual(r["parent_name"], "Parent 1 (démo)")
        self.assertIn("de préférence le matin", r["message"])
        self.assertTrue(any("prise en charge par Marie Mensah" in m for m in self.family_messages(self.u["parent1"])))
        # La famille voit toujours sa propre demande en entier
        mine = self.as_("parent1").get(f"/api/requests/{req.id}/").json()
        self.assertFalse(mine["identity_hidden"])
        self.assertEqual(mine["handled_by_name"], "Marie Mensah, sage-femme (démo)")
        self.assertFalse(any(n["reference"] == req.reference for n in self.as_("sagefemme").get("/api/dashboard/").json()["notifications"]))

    # ---- mairie : demande minimale, puis détails après acceptation
    def test_birth_minimal_until_accepted(self):
        rec = BirthRecord.objects.get(child__code="030")
        self.assertEqual(rec.status, "SENT")
        dash = self.as_("mairie").get("/api/dashboard/").json()
        self.assertTrue(any(n["reference"] == rec.reference for n in dash["notifications"]))
        seen = next(b for b in self.as_("mairie").get("/api/births/").json() if b["id"] == rec.id)
        self.assertTrue(seen["details_hidden"])
        self.assertEqual([seen[k] for k in ("child", "child_first_name", "parent_name", "birth_date", "birth_place")], [None] * 5)
        self.assertEqual(seen["health_structure"]["name"], "Centre de santé du quartier (démo)")
        # Le centre de santé qui a déclaré la naissance voit toujours le détail
        self.assertEqual(next(b for b in self.as_("sante").get("/api/births/").json() if b["id"] == rec.id)["child_first_name"], "Yawo")

        r = self.as_("mairie").post(f"/api/births/{rec.id}/advance/accept/", {}, format="json")
        self.assertEqual(r.status_code, 200)
        d = r.json()
        self.assertEqual((d["status"], d["status_label"]), ("PROCESSING", "En cours de traitement"))
        self.assertFalse(d["details_hidden"])
        self.assertEqual((d["child_first_name"], d["handled_by_name"]), ("Yawo", "M. Koffi, état civil (démo)"))
        body = next(m for m in self.family_messages(rec.child.parent) if "est en charge de votre dossier" in m)
        self.assertIn("M. Koffi, état civil (démo)", body)
        self.assertIn("n'est pas un acte officiel", body)
        self.assertEqual(self.as_("mairie").post(f"/api/births/{rec.id}/advance/accept/", {}, format="json").status_code, 400)
        # La famille voit le statut « En cours de traitement »
        child = Child.objects.get(code="030")
        fam = self.as_("parent2").get("/api/children/").json()
        self.assertEqual(next(c for c in fam if c["id"] == child.id)["birth_status"]["status_label"], "En cours de traitement")

    # ---- créneaux de la sage-femme
    def test_slots_and_overlap_check(self):
        efua_child = Child.objects.get(code="025")
        conv = Conversation.objects.filter(child=efua_child).first()
        day = date.today() + timedelta(days=10)
        while day.weekday() == 6:
            day += timedelta(days=1)
        c = self.as_("sagefemme")
        free = c.get(f"/api/patients/{efua_child.id}/slots/?date={day}").json()
        self.assertEqual(free["slots"][0]["start"], "07:00")
        self.assertEqual((free["settings"]["buffer"], free["settings"]["duration"]), (15, 60))
        ok = c.post(f"/api/conversations/{conv.id}/propose/", {"title": "Consultation prénatale", "category": "PRENATAL",
                                                               "date": str(day), "time": "07:00"}, format="json")
        self.assertEqual(ok.status_code, 201)
        free = c.get(f"/api/patients/{efua_child.id}/slots/?date={day}").json()
        self.assertEqual((free["slots"][0]["start"], free["slots"][0]["end"]), ("08:15", "09:15"))
        self.assertEqual(free["busy"][0]["start"], "07:00")
        clash = c.post(f"/api/conversations/{conv.id}/propose/", {"title": "Consultation prénatale", "category": "PRENATAL",
                                                                  "date": str(day), "time": "07:30"}, format="json")
        self.assertEqual(clash.status_code, 400)
        self.assertIn("Prochain créneau libre ce jour-là : 08:15", str(clash.json()["time"]))
        self.assertEqual(c.post(f"/api/conversations/{conv.id}/propose/", {
            "title": "Consultation prénatale", "category": "PRENATAL", "date": str(day), "time": "08:15", "duration": 30},
            format="json").status_code, 201)
        free = c.get(f"/api/patients/{efua_child.id}/slots/?date={day}").json()
        self.assertEqual(free["slots"][0]["start"], "09:00")
        # Sans date : prochains créneaux, jamais un dimanche
        nxt = c.get(f"/api/patients/{efua_child.id}/slots/").json()["slots"]
        self.assertTrue(nxt)
        self.assertTrue(all(date.fromisoformat(s["date"]).weekday() != 6 for s in nxt))
        # Une patiente non suivie : refusé
        other = Child.objects.get(code="014")
        self.assertEqual(c.get(f"/api/patients/{other.id}/slots/").status_code, 403)

    # ---- ville → quartier → commune
    def test_localities_by_city_and_structure_filters(self):
        loc = self.as_("akouvi").get("/api/localities/").json()
        villes = {v["name"]: v for v in loc["villes"]}
        self.assertEqual(set(villes), {"Lomé", "Kara"})
        self.assertIn({"name": "Tomdè", "communes": ["Commune D (démo)"]}, villes["Kara"]["quartiers"])
        self.assertTrue(loc["communes"])  # ancien format toujours servi
        kara = self.as_("akouvi").get("/api/structures/?kind=MATERNITE,SANTE&ville=Kara").json()
        self.assertEqual([s["name"] for s in kara], ["Maternité du CMS de Kara (démo)"])
        bè = self.as_("akouvi").get("/api/structures/?kind=MATERNITE&ville=Lomé&quartier=Bè&facility=CLINIQUE").json()
        self.assertEqual([s["name"] for s in bè], ["Clinique privée Espoir (démo)"])
        r = self.as_("akouvi").patch(f"/api/children/{Child.objects.get(code='014').id}/",
                                     {"ville": "Kara", "quartier": "Tomdè", "commune": "Commune D (démo)"}, format="json")
        self.assertEqual((r.status_code, r.json()["ville"]), (200, "Kara"))

    # ---- notes et avis
    def test_reviews(self):
        st = Structure.objects.get(name="Maternité du centre de santé (démo)")
        url = f"/api/structures/{st.id}/reviews/"
        listed = next(s for s in self.as_("akouvi").get("/api/structures/?kind=MATERNITE").json() if s["id"] == st.id)
        self.assertEqual((listed["rating_avg"], listed["rating_count"]), (4.5, 2))
        c = self.as_("akouvi")
        self.assertEqual(c.post(url, {"rating": 0}, format="json").status_code, 400)
        self.assertEqual(c.post(url, {"rating": 6}, format="json").status_code, 400)
        self.assertEqual(c.post(url, {"rating": 4, "comment": "Appelez-moi au 90 00 00 00"}, format="json").status_code, 400)
        self.assertEqual(c.post(url, {"rating": 4, "comment": "x" * 501}, format="json").status_code, 400)
        self.assertEqual(c.post(url, {"rating": 2, "comment": "Bon accueil."}, format="json").status_code, 201)
        r = c.post(url, {"rating": 3, "comment": "Bon accueil, attente un peu longue."}, format="json")
        self.assertEqual(r.status_code, 200)  # un seul avis par parent : il est modifié
        self.assertEqual(StructureReview.objects.filter(structure=st, author=self.u["akouvi"]).count(), 1)
        data = self.as_("efua").get(url).json()
        self.assertEqual((data["rating_avg"], data["rating_count"]), (4.0, 3))
        self.assertNotIn("Akouvi", str(data))
        self.assertEqual({x["author_label"] for x in data["reviews"]}, {"Un parent"})
        self.assertEqual(self.as_("sagefemme").post(url, {"rating": 5}, format="json").status_code, 403)
        mine = next(x for x in self.as_("akouvi").get(url).json()["reviews"] if x["mine"])
        self.assertEqual(self.as_("admin").post(f"/api/admin/reviews/{mine['id']}/hide/").status_code, 200)
        self.assertEqual(self.as_("efua").get(url).json()["rating_count"], 2)
        self.assertTrue(next(x for x in self.as_("akouvi").get(url).json()["reviews"] if x["mine"])["hidden"])
        mairie = Structure.objects.get(kind="MAIRIE")
        self.assertEqual(self.as_("akouvi").post(f"/api/structures/{mairie.id}/reviews/", {"rating": 5}, format="json").status_code, 400)
        self.assertEqual(self.as_("akouvi").delete(url).status_code, 204)
        export = self.as_("efua").get("/api/auth/export/").json()
        self.assertEqual(export["avis_etablissements"], [])

    # ---- vidéos de conseils pour les femmes enceintes
    def test_pregnancy_videos(self):
        c = self.as_("admin")
        base = {"title": "Bien manger pendant la grossesse", "link": "https://www.youtube.com/watch?v=abcdefghijk",
                "audience": "GROSSESSE"}
        self.assertEqual(c.post("/api/videos/", base, format="json").status_code, 400)
        r = c.post("/api/videos/", {**base, "speaker": "Sage-femme", "theme": "Alimentation"}, format="json")
        self.assertEqual(r.status_code, 201)
        self.assertEqual(r.json()["category"], "GROSSESSE")
        listed = self.as_("efua").get("/api/videos/?audience=GROSSESSE").json()
        self.assertIn(r.json()["id"], [v["id"] for v in listed])
        # Vidéos de départ : toujours une source, et un thème ; jamais dans la liste des enfants
        self.assertTrue(all((v["speaker"] or v["source"]) and v["theme"] for v in listed))
        children = self.as_("efua").get("/api/videos/?audience=ENFANT").json()
        self.assertNotIn(r.json()["id"], [v["id"] for v in children])
        # Au moins une vidéo d'éveil en fichier, à garder sans internet, avec sa licence
        self.assertTrue(any(v["file_url"].endswith((".mp4", ".webm")) and v["category"] == "ANIMAUX" and "CC0" in v["source"]
                            for v in children))
