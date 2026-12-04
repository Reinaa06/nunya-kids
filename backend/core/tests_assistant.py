"""Assistant par modèle de langage : ce qui est envoyé, et ce qui est accepté en retour."""
from unittest import mock

from django.core.cache import cache
from django.core.management import call_command
from django.test import override_settings
from rest_framework.test import APITestCase

from core.models import AccessLog, Child, User


@override_settings(LLM_API_KEY="cle")
class AssistantTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        call_command("seed_demo", "--reset", verbosity=0)
        cls.ama = Child.objects.get(code="014")
        cls.parent = cls.ama.parent

    def setUp(self):
        cache.clear()
        self.client.force_authenticate(self.parent)

    def ask(self, reply=None, question="Comment jouer avec lui ?", **data):
        with mock.patch("core.assistant.call_model", return_value=reply, side_effect=data.pop("error", None)) as model:
            r = self.client.post("/api/assistant/", {"question": question, "child": self.ama.pk, **data}, format="json")
        self.sent = str(model.call_args)
        return r

    def test_consent(self):
        self.assertEqual(self.ask({}).status_code, 403)
        self.assertEqual(self.sent, "None")  # rien n'est envoyé sans accord
        me = self.client.patch("/api/auth/me/", {"ai_answers": True}, format="json").json()
        self.assertTrue(me["ai_answers"] and me["ai_available"])
        self.assertTrue(AccessLog.objects.filter(user=self.parent, action="ai_on").exists())
        self.assertEqual(self.ask({"type": "inconnu"}).status_code, 200)
        with self.settings(LLM_API_KEY=""):
            self.assertEqual(self.ask({}).status_code, 503)
        self.client.force_authenticate(User.objects.get(username="sante"))
        self.assertEqual(self.ask({}).status_code, 403)

    def test_answers(self):
        User.objects.filter(pk=self.parent.pk).update(ai_answers=True)
        self.parent.refresh_from_db()
        ok = self.ask({"type": "reponse", "texte": "Chantez ensemble.", "fiche": 1},
                      "Ama aime quoi ? Appelez le +228 90 12 34 56", history=[{"question": "Et AMA ?", "answer": "Oui"}, "x"])
        self.assertEqual(ok.json()["text"], "Chantez ensemble.")
        self.assertTrue(ok.json()["source"])
        self.assertIn("enfant de 14 mois", self.sent)
        for private in ("Ama ", "AMA", "90 12", "Akouvi"):
            self.assertNotIn(private, self.sent)
        # L'application répond elle-même pour la sécurité et le dossier ; médicaments et réponses illisibles sont écartés.
        self.assertEqual(self.ask({"type": "alerte", "texte": "Donnez-lui…"}).json(), {"type": "alerte"})
        for bad in ({"type": "reponse", "texte": "Donnez du Paracétamol."}, {"type": "reponse", "texte": "5 mg matin et soir"},
                    {"type": "reponse", "texte": None}, {"type": "autre"}, {}):
            self.assertEqual(self.ask(bad).json(), {"type": "inconnu"})
        for error in (OSError(), ValueError(), KeyError()):
            self.assertEqual(self.ask(error=error).status_code, 503)
