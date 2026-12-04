"""Fiabilité : numéros de profil, rappels, rendez-vous des professionnels, confidentialité côté administration.

Les longueurs de texte ne sont contrôlées que par PostgreSQL : lancer aussi ces tests avec DATABASE_URL."""
import re
from datetime import date, timedelta

from django.core.cache import cache
from rest_framework.test import APITestCase

from core.models import (BirthRecord, Child, JourneyStep, Referral, Reminder, Role, ServiceRequest, Structure, User,
                         check_digit)
from core.services import create_numbered, record_birth

TODAY = date.today()


def day(n):
    return str(TODAY + timedelta(days=n))


class ReliabilityTests(APITestCase):
    def setUp(self):
        cache.clear()
        K = Structure.Kind
        self.health = Structure.objects.create(name="Centre de santé (démo)", kind=K.SANTE)
        self.town = Structure.objects.create(name="Mairie (démo)", kind=K.MAIRIE)
        self.social = Structure.objects.create(name="Service social (démo)", kind=K.SOCIAL)
        self.parent = self.user("parent", Role.PARENT)
        self.pro = self.user("pro", Role.SANTE, self.health)
        self.mairie = self.user("mairie", Role.MAIRIE, self.town)
        self.admin = self.user("admin", Role.ADMIN)
        self.child = Child.objects.create(parent=self.parent, code="014", first_name="Ama", consent_sharing=True,
                                          birth_date=TODAY - timedelta(days=100))

    def user(self, name, role, structure=None):
        return User.objects.create_user(username=name, password="demo1234", role=role, structure=structure, display_name=name)

    def call(self, user, method, path, body=None):
        self.client.force_authenticate(user)
        return getattr(self.client, method)(path, body, format="json")

    def appointment(self, n=5, **extra):
        r = self.call(self.pro, "post", "/api/pro/appointments/", {
            "child_code": "014", "category": "CONSULTATION", "title": "Consultation de suivi", "date": day(n), **extra})
        self.assertEqual(r.status_code, 201, r.data)
        return JourneyStep.objects.get(pk=r.data["id"])

    # ------------------------------------------------------------------ numéros de profil et références
    def test_profile_codes_are_random_and_typo_proof(self):
        code = Child.new_code()
        self.assertEqual(len(code), 8)
        self.assertEqual(check_digit(code[:-1]), code[-1])
        for i in range(8):
            for d in "0123456789":
                if d != code[i]:
                    typo = code[:i] + d + code[i + 1:]
                    self.assertNotEqual(check_digit(typo), "0")

    def test_new_profile_gets_a_random_code_after_one_thousand(self):
        for code in ("999", "1000"):
            Child.objects.create(parent=self.parent, code=code)
        r = self.call(self.parent, "post", "/api/children/", {"stage": "NE", "first_name": "Edem", "birth_date": day(0)})
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(len(r.data["code"]), 8)

    def test_code_is_found_however_it_is_written(self):
        new = Child.objects.create(parent=self.parent, code=Child.new_code())
        for raw in ("014", "14", "n° 014", " N°14 "):
            self.assertEqual(Child.find_by_code(raw), self.child, raw)
        self.assertEqual(Child.find_by_code(f"{new.code[:4]} {new.code[4:]}"), new)
        for raw in ("", None, "abc"):
            self.assertIsNone(Child.find_by_code(raw))

    def test_references_continue_after_999(self):
        for ref in ("ORI-999", "ORI-1000"):
            Referral.objects.create(reference=ref, child=self.child, from_structure=self.health, to_structure=self.social,
                                    reason="Test", created_by=self.pro)
        self.assertEqual(Referral.next_reference(), "ORI-1001")

    def test_simultaneous_requests_get_distinct_references(self):
        taken = create_numbered(ServiceRequest, kind="SOCIAL", parent=self.parent, to_structure=self.social, category="A")
        real, calls = ServiceRequest.next_reference, []

        def stale():  # la première lecture ne voit pas encore la demande concurrente
            calls.append(1)
            return taken.reference if len(calls) == 1 else real()
        ServiceRequest.next_reference = staticmethod(stale)
        try:
            other = create_numbered(ServiceRequest, kind="SOCIAL", parent=self.parent, to_structure=self.social, category="B")
        finally:
            ServiceRequest.next_reference = staticmethod(real)
        self.assertNotEqual(other.reference, taken.reference)

    # ------------------------------------------------------------------ naissance : jamais sur le mauvais enfant
    def test_birth_with_another_date_is_refused(self):
        r = self.call(self.pro, "post", "/api/births/", {"child_code": "014", "birth_date": day(0), "first_name": "Autre"})
        self.assertEqual(r.status_code, 400)
        self.child.refresh_from_db()
        self.assertEqual((self.child.first_name, self.child.birth_date), ("Ama", TODAY - timedelta(days=100)))
        self.assertFalse(BirthRecord.objects.exists())

    def test_birth_keeps_the_first_name_chosen_by_the_family(self):
        r = self.call(self.pro, "post", "/api/births/", {"child_code": "014", "birth_date": day(-99), "first_name": "Autre"})
        self.assertEqual(r.status_code, 201, r.data)
        self.child.refresh_from_db()
        self.assertEqual((self.child.first_name, self.child.birth_date), ("Ama", TODAY - timedelta(days=99)))

    def test_born_child_cannot_go_back_to_pregnancy(self):
        r = self.call(self.parent, "patch", f"/api/children/{self.child.id}/", {"stage": "GROSSESSE", "expected_date": day(90)})
        self.assertEqual(r.status_code, 400)
        self.child.refresh_from_db()
        self.assertIsNotNone(self.child.birth_date)

    # ------------------------------------------------------------------ rappels
    def test_moved_appointment_moves_reminder_and_tells_family(self):
        step = self.appointment(5)
        self.call(self.parent, "post", f"/api/steps/{step.id}/confirm_presence/")
        r = self.call(self.pro, "patch", f"/api/pro/appointments/{step.id}/", {"date": day(20)})
        self.assertEqual(r.data["status"], "UPCOMING")  # la présence était confirmée pour l'ancienne date
        self.assertEqual([x.remind_on for x in step.reminders.all()], [TODAY + timedelta(days=19)])
        self.assertTrue(Reminder.objects.filter(child=self.child, step=None, message__contains="a changé").exists())

    def test_cancelled_appointment_has_no_reminder_left(self):
        step = self.appointment(5)
        self.call(self.pro, "patch", f"/api/pro/appointments/{step.id}/", {"status": "CANCELLED"})
        self.assertFalse(step.reminders.exists())

    def test_note_change_does_not_disturb_family(self):
        step = self.appointment(5)
        before = Reminder.objects.count()
        self.call(self.pro, "patch", f"/api/pro/appointments/{step.id}/", {"note": "Venir avec le carnet"})
        self.assertEqual(Reminder.objects.count(), before)

    def test_birth_stops_pregnancy_reminders(self):
        g = Child.objects.create(parent=self.parent, code="025", stage="GROSSESSE", expected_date=TODAY, consent_sharing=True)
        r = self.call(self.pro, "post", "/api/pro/appointments/", {
            "child_code": "025", "category": "PRENATAL", "title": "Consultation prénatale", "date": day(6)})
        self.assertEqual(r.status_code, 201, r.data)
        record_birth(child=g, birth_date=TODAY, first_name="Yao", birth_place="x", user=self.pro, mairie=self.town)
        self.assertFalse(Reminder.objects.filter(step_id=r.data["id"]).exists())

    # ------------------------------------------------------------------ rendez-vous fixé par un professionnel
    def test_family_cannot_delete_or_change_professional_appointment(self):
        step = self.appointment()
        url = f"/api/steps/{step.id}/"
        self.assertEqual(self.call(self.parent, "delete", url).status_code, 400)
        for body in ({"time": "23:00"}, {"place": "Ailleurs"}, {"title": "Autre"}, {"status": "LATER"}, {"date": day(9)}):
            self.assertEqual(self.call(self.parent, "patch", url, body).status_code, 400, body)
        self.assertEqual(self.call(self.parent, "patch", url, {"status": "DONE"}).status_code, 200)

    def test_family_still_manages_its_own_steps(self):
        r = self.call(self.parent, "post", "/api/steps/", {"child": self.child.id, "title": "Atelier", "category": "EVEIL",
                                                           "status": "UPCOMING", "date": day(4)})
        url = f"/api/steps/{r.data['id']}/"
        self.assertEqual(self.call(self.parent, "patch", url, {"date": day(8)}).status_code, 200)
        self.assertEqual(Reminder.objects.get(step_id=r.data["id"]).remind_on, TODAY + timedelta(days=7))
        self.assertEqual(self.call(self.parent, "delete", url).status_code, 204)

    # ------------------------------------------------------------------ administration : métadonnées seulement
    def test_admin_never_reads_family_information(self):
        self.call(self.parent, "post", "/api/requests/", {"kind": "PROTECTION", "to_structure_id": self.social.id, "child": self.child.id,
                                                          "category": "Inquiétude pour un enfant", "message": "texte privé", "contact": "90000000"})
        self.call(self.pro, "post", "/api/births/", {"child_code": "014", "birth_date": day(-100), "mairie_id": self.town.id})
        self.call(self.pro, "post", "/api/referrals/", {"child_code": "014", "to_structure_id": self.social.id, "reason": "motif privé"})
        for path in ("/api/requests/", "/api/births/", "/api/referrals/"):
            r = self.call(self.admin, "get", path)
            self.assertEqual(len(r.data), 1)
            detail = self.call(self.admin, "get", f"{path}{r.data[0]['id']}/")
            for content in (r.content.decode(), detail.content.decode()):
                content = re.sub(r"T\d\d:[\d:.]+", "", content)  # une heure peut contenir « 014 »
                for secret in ("privé", "90000000", "Ama", "014", "Inquiétude", '"parent"'):
                    self.assertNotIn(secret, content, path)
            self.assertTrue(r.data[0]["reference"] and r.data[0]["status_label"])
        # le service destinataire, lui, reçoit bien la demande
        social = self.user("social", Role.SOCIAL, self.social)
        self.assertEqual(self.call(social, "get", "/api/requests/").data[0]["message"], "texte privé")

    # ------------------------------------------------------------------ textes longs (PostgreSQL)
    def test_long_texts_are_accepted(self):
        rec = record_birth(child=self.child, birth_date=self.child.birth_date, first_name="", birth_place="x" * 300,
                           user=self.pro, mairie=self.town)
        r = self.call(self.mairie, "post", f"/api/births/{rec.id}/advance/request_info/", {"note": "a" * 240})
        self.assertEqual((r.status_code, len(r.data["missing_info"])), (200, 240))
        step = self.appointment(title="t" * 120)
        r = self.call(self.parent, "post", f"/api/steps/{step.id}/regularize/", {"outcome": "reschedule", "reason": "b" * 300})
        self.assertEqual((r.status_code, len(r.data["request"]["message"])), (200, 300))
        self.social.name = "s" * 120
        self.social.save()
        r = self.call(self.pro, "post", "/api/referrals/", {"child_code": "014", "to_structure_id": self.social.id, "reason": "Motif court"})
        self.assertEqual(r.status_code, 201)
