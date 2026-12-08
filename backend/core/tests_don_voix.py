"""Don de voix depuis l'assistant : accord explicite, envoi rejoué sans doublon, écoute par l'administration avant tout usage."""
import base64

from django.core.management import call_command
from rest_framework.test import APITestCase

from core.models import User, Voice, VoiceGift
from core.privacy import erase_account

SOUND = "data:audio/webm;codecs=opus;base64," + base64.b64encode(b"ma voix").decode()


class DonDeVoixTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        call_command("seed_demo", "--reset", verbosity=0)
        cls.admin, cls.parent, cls.other = (User.objects.get(username=u) for u in ("admin", "efua", "akouvi"))
        cls.sante = User.objects.get(username="sante")

    def call(self, user, method, path, data=None):
        self.client.force_authenticate(user)
        r = getattr(self.client, method)(f"/api/{path}/", data, **({"format": "json"} if method == "post" else {}))
        self.client.force_authenticate(None)
        return r

    def give(self, user=None, **data):
        body = {"client_id": "don-0001-abcd", "language": "EWE", "key": "bienvenue", "audio": SOUND,
                "adult": True, "consent": True, "training": False, "duration_ms": 2400,
                "recorded_at": "2026-12-07T10:00:00Z", **data}
        return self.call(user or self.parent, "post", "voices/gifts", body)

    def test_explicit_consent_is_required(self):
        for bad in ({"consent": False}, {"adult": False}, {"consent": None}, {"language": "FR"}, {"key": "autre"},
                    {"audio": "data:text/html;base64,PGI+"}, {"audio": None}, {"client_id": "x"}, {"text": "a" * 401}):
            self.assertEqual(self.give(**bad).status_code, 400, bad)
        self.assertEqual(VoiceGift.objects.count(), 0)

    def test_replayed_send_is_stored_once(self):
        first = self.give(text="Woezɔ")
        self.assertEqual(first.status_code, 201)
        again = self.give(text="Woezɔ")  # la connexion a coupé avant la réponse : le téléphone renvoie
        self.assertEqual(again.status_code, 200)
        self.assertEqual(again.json()["id"], first.json()["id"])
        self.assertEqual(VoiceGift.objects.count(), 1)
        gift = VoiceGift.objects.get()
        self.assertEqual((bytes(gift.audio), gift.mime, gift.text, gift.status), (b"ma voix", "audio/webm", "Woezɔ", "NEW"))
        self.assertIsNotNone(gift.consented_at)
        # Le même identifiant chez une autre famille est un autre don
        self.assertEqual(self.give(user=self.other).status_code, 201)

    def test_replay_with_the_client_id_header(self):
        """L'application envoie aussi l'identifiant en en-tête (rejeu après coupure, IdempotencyMiddleware)."""
        token = self.client.post("/api/auth/login/", {"username": "efua", "password": "demo1234"}, format="json").json()["token"]
        body = {"client_id": "don-0002-abcd", "language": "KBP", "key": "carte_vaccin", "audio": SOUND, "adult": True, "consent": True}
        headers = {"HTTP_AUTHORIZATION": f"Token {token}", "HTTP_X_CLIENT_ID": "don-0002-abcd"}
        first = self.client.post("/api/voices/gifts/", body, format="json", **headers)
        again = self.client.post("/api/voices/gifts/", body, format="json", **headers)
        self.assertEqual(first.status_code, 201)
        self.assertEqual(again.json()["id"], first.json()["id"])
        self.assertEqual(VoiceGift.objects.count(), 1)

    def test_only_families_give_and_see_their_own(self):
        self.assertEqual(self.give(user=self.sante).status_code, 403)
        self.give()
        mine = self.call(self.parent, "get", "voices/gifts").json()
        self.assertEqual(len(mine), 1)
        self.assertNotIn("audio", mine[0])
        self.assertEqual(self.call(self.other, "get", "voices/gifts").json(), [])
        self.assertEqual(self.call(self.other, "delete", f"voices/gifts/{mine[0]['id']}").status_code, 404)
        self.assertEqual(self.call(self.parent, "delete", f"voices/gifts/{mine[0]['id']}").status_code, 204)
        self.assertEqual(VoiceGift.objects.count(), 0)

    def test_admin_listens_then_makes_a_draft_never_published_directly(self):
        self.give(text="Woezɔ")
        self.assertEqual(self.call(self.parent, "get", "admin/voice-gifts", {"language": "EWE"}).status_code, 403)
        [row] = self.call(self.admin, "get", "admin/voice-gifts", {"language": "EWE"}).json()
        self.assertNotIn("user", row)
        r = self.client.get(f"/api/{row['audio']}")
        self.assertEqual((r.content, r["Content-Type"]), (b"ma voix", "audio/webm"))
        self.assertEqual(self.client.get("/api/voices/gifts/audio/faux/").status_code, 404)

        self.assertEqual(self.call(self.admin, "post", f"admin/voice-gifts/{row['id']}/use").json(), {"key": "bienvenue"})
        draft = Voice.objects.get()
        self.assertEqual((draft.published, draft.text, bytes(draft.audio)), (False, "Woezɔ", b"ma voix"))
        self.assertEqual(self.call(self.parent, "get", "voices/EWE").json(), [])  # rien chez les familles avant publication
        self.assertEqual(VoiceGift.objects.get().status, "KEPT")

        self.call(self.admin, "post", f"admin/voice-gifts/{row['id']}/reject")
        self.assertEqual(self.call(self.admin, "post", f"admin/voice-gifts/{row['id']}/use").status_code, 400)
        self.assertEqual(self.call(self.admin, "post", f"admin/voice-gifts/{row['id']}/delete").status_code, 204)
        self.assertEqual(VoiceGift.objects.count(), 0)

    def test_export_and_account_erasure(self):
        self.give()
        self.parent.must_change_password = False
        self.parent.save()
        export = self.call(self.parent, "get", "auth/export").json()
        self.assertEqual(export["dons_de_voix"][0]["phrase"], "bienvenue")
        erase_account(self.parent)
        self.assertEqual(VoiceGift.objects.count(), 0)
