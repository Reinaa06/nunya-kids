"""« Prêter ma voix » : participation sans compte, deux accords distincts, validation par les autres, effacement."""
import base64
import csv
import io
import zipfile

from django.core.management import call_command
from rest_framework.test import APITestCase

from core.models import Contributor, Recording, Sentence, User, Voice

SOUND = "data:audio/webm;codecs=opus;base64," + base64.b64encode(b"un son").decode()


class CollecteTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        call_command("seed_demo", "--reset", verbosity=0)
        cls.admin = User.objects.get(username="admin")

    def join(self, training=False, **extra):
        r = self.client.post("/api/collect/join/", {"language": "EWE", "name": "Afi", "adult": True, "consent": True,
                                                     "training": training, **extra}, format="json")
        self.assertEqual(r.status_code, 201, r.content)
        return r.json()["secret"]

    def call(self, secret, method, path, data=None):
        return getattr(self.client, method)(f"/api/collect/{path}/", data, format="json", HTTP_X_CONTRIBUTOR=secret)

    def test_join_needs_adult_and_consent(self):
        for missing in ("adult", "consent"):
            data = {"language": "EWE", "adult": True, "consent": True, missing: False}
            self.assertEqual(self.client.post("/api/collect/join/", data, format="json").status_code, 400)
        self.assertEqual(self.client.post("/api/collect/join/", {"language": "FR", "adult": True, "consent": True},
                                          format="json").status_code, 400)
        secret = self.join()
        self.assertNotIn(secret, Contributor.objects.values_list("secret_hash", flat=True))  # seule l'empreinte est gardée
        self.assertIn(self.call("faux", "get", "me").status_code, (401, 403))

    def test_write_read_review_validate_export_use(self):
        a, b, c = self.join(training=True), self.join(), self.join()
        r = self.call(a, "post", "sentences", {"text": "Woezɔ loo", "french": "Bienvenue", "key": "bienvenue"})
        self.assertEqual(r.status_code, 201, r.content)
        sid = r.json()["id"]
        self.assertEqual(self.call(b, "post", "sentences", {"text": "woezɔ  LOO"}).status_code, 400)  # doublon
        self.assertEqual(self.call(b, "post", "sentences", {"text": "Voir www.exemple.com"}).status_code, 400)
        self.assertNotIn("bienvenue", self.call(b, "get", "next", {"task": "write"}).json()["keys"])

        # On ne lit ni ne vérifie jamais ses propres envois.
        self.assertIsNone(self.call(a, "get", "next", {"task": "read"}).json()["sentence"])
        self.assertEqual(self.call(b, "get", "next", {"task": "read"}).json()["sentence"]["id"], sid)
        # La phrase de A est lue par A lui-même (permis : c'est sa voix) puis vérifiée par B et C.
        rec = self.call(a, "post", "recordings", {"sentence": sid, "audio": SOUND}).json()["id"]
        for who in (b, c):
            item = self.call(who, "get", "next", {"task": "review"}).json()
            self.assertEqual((item["type"], item["id"]), ("recording", rec))
            self.assertEqual(self.client.get("/api/" + item["audio"]).content, b"un son")
            self.assertEqual(self.call(who, "post", "reviews", {"recording": rec, "agree": True}).status_code, 201)
            self.assertEqual(self.call(who, "post", "reviews", {"recording": rec, "agree": True}).status_code, 400)
            item = self.call(who, "get", "next", {"task": "review"}).json()
            self.assertEqual((item["type"], item["id"]), ("sentence", sid))
            self.call(who, "post", "reviews", {"sentence": sid, "agree": True})
        self.assertEqual(self.call(a, "post", "reviews", {"recording": rec, "agree": True}).status_code, 400)
        self.assertEqual(self.call(a, "get", "me").json()["validated"], 1)
        self.assertEqual(self.client.get("/api/collect/stats/").json()["EWE"]["validated"], 1)

        # Export : présent avec l'accord pour l'entraînement, absent dès qu'il est retiré.
        self.client.force_authenticate(self.admin)
        def exported():
            z = zipfile.ZipFile(io.BytesIO(self.client.get("/api/admin/collect/export/", {"language": "EWE"}).content))
            return list(csv.reader(io.StringIO(z.read("enregistrements.csv").decode())))[1:]
        self.assertEqual(len(exported()), 1)
        self.assertNotIn("Afi", str(exported()))
        self.call(a, "patch", "me", {"training": False})
        self.assertEqual(exported(), [])

        # Reprise dans l'assistant : un essai à écouter, pas une publication directe.
        self.assertEqual(self.client.post("/api/admin/collect/use/", {"recording": rec}, format="json").status_code, 200)
        draft = Voice.objects.get(language="EWE", key="bienvenue")
        self.assertEqual((draft.published, draft.text, bytes(draft.audio)), (False, "Woezɔ loo", b"un son"))
        self.assertEqual(self.client.get("/api/admin/collect/", {"language": "EWE"}).json()["recordings"][0]["status"], "valide")
        self.client.force_authenticate(None)

        # Effacement complet par le participant.
        self.assertEqual(self.call(a, "delete", "me").status_code, 204)
        self.assertFalse(Sentence.objects.exists() or Recording.objects.exists())
        self.assertIn(self.call(a, "get", "me").status_code, (401, 403))

    def test_rejected_and_public_access(self):
        a, b, c = self.join(), self.join(), self.join()
        sid = self.call(a, "post", "sentences", {"text": "Une phrase douteuse"}).json()["id"]
        for who in (b, c):
            self.call(who, "post", "reviews", {"sentence": sid, "agree": False})
        d = self.join()
        self.assertIsNone(self.call(d, "get", "next", {"task": "read"}).json()["sentence"])
        self.assertEqual(self.client.get("/api/admin/collect/", {"language": "EWE"}).status_code, 401)
        self.assertEqual(self.client.get("/api/admin/collect/export/", {"language": "EWE"}).status_code, 401)
        self.assertEqual(self.client.get("/api/collect/audio/faux/").status_code, 404)
