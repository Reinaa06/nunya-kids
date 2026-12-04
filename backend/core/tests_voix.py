"""Enregistrement des phrases en éwé et en kabyè : accord obligatoire, rien n'est visible avant la publication."""
import base64
from unittest import mock

from django.core.management import call_command
from rest_framework.test import APITestCase

from core.models import User, Voice

SOUND = "data:audio/webm;codecs=opus;base64," + base64.b64encode(b"un son").decode()


class VoixTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        call_command("seed_demo", "--reset", verbosity=0)
        cls.admin, cls.parent = User.objects.get(username="admin"), User.objects.get(username="efua")

    def as_user(self, user, method, path, data=None):
        self.client.force_authenticate(user)
        r = getattr(self.client, method)(f"/api/{path}/", data, **({"format": "json"} if method == "post" else {}))
        self.client.force_authenticate(None)
        return r

    def admin_post(self, action, **data):
        return self.as_user(self.admin, "post", f"admin/voices/{action}", {"language": "EWE", **data})

    def studio(self, **data):
        return self.client.post(f"/api/voices/studio/{self.token}/",
                                {"key": "bienvenue", "speaker": "Afi", "consent": True, **data}, format="json")

    def setUp(self):
        self.token = self.admin_post("link").json()["token"]

    def family(self):
        return self.as_user(self.parent, "get", "voices/EWE").json()

    def test_record_then_publish(self):
        saved = self.studio(text="Woezɔ", audio=SOUND).json()
        self.assertEqual(self.family(), [])
        self.assertEqual(self.admin_post("publish", versions={"bienvenue": saved["version"]}).json(), {"published": 1})
        [phrase] = self.family()
        self.assertEqual(phrase["text"], "Woezɔ")
        self.assertNotIn("speaker", phrase)
        r = self.client.get(f"/api/{phrase['audio']}")
        self.assertEqual((r.content, r["Content-Type"]), (b"un son", "audio/webm"))

        # Une correction reste à vérifier : les familles gardent la version publiée.
        fixed = self.studio(text="Woezɔ loo", speaker="Kofi").json()
        self.assertEqual(fixed["speaker"], "Afi")  # la voix est toujours celle d'Afi
        self.assertEqual(self.family()[0]["text"], "Woezɔ")
        self.admin_post("publish", versions={"bienvenue": fixed["version"]})
        self.assertEqual(self.family()[0]["text"], "Woezɔ loo")
        self.assertEqual(Voice.objects.count(), 1)

        self.assertEqual(self.admin_post("delete", key="bienvenue").status_code, 204)
        self.assertEqual(self.family(), [])
        self.assertEqual(self.client.get(f"/api/{phrase['audio']}").status_code, 404)

    def test_only_the_version_heard_is_published(self):
        heard = self.studio(audio=SOUND).json()["version"]
        self.studio(audio=SOUND)
        self.assertEqual(self.admin_post("publish", versions={"bienvenue": heard}).json(), {"published": 0})

    def test_refusals(self):
        for bad in ({"consent": False}, {"speaker": ""}, {"key": "autre"}, {"audio": "data:text/html;base64,PGI+"}, {"audio": SOUND + "é"},
                    {"audio": 5}, {"text": ["a"]}, {"text": "a" * 401}, {}):
            self.assertEqual(self.studio(**{"text": "a", **bad} if bad else {}).status_code, 400, bad)
        self.assertEqual(Voice.objects.count(), 0)
        self.assertEqual(self.client.get("/api/voices/studio/faux/").status_code, 404)
        self.assertEqual(self.client.get("/api/voices/audio/1.2:faux/").status_code, 404)
        self.assertEqual(self.as_user(self.parent, "post", "admin/voices/link", {"language": "EWE"}).status_code, 403)
        self.assertEqual(self.client.get("/api/voices/EWE/").status_code, 401)

    def test_link_expires(self):
        with mock.patch("core.voices.LINK_DAYS", -1):
            self.assertEqual(self.client.get(f"/api/voices/studio/{self.token}/").status_code, 404)
