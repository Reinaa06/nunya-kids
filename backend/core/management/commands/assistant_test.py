"""Pose au modèle de langage les questions de assistant_questions.csv et signale les réponses inattendues.

    python manage.py assistant_test              # toutes les questions
    python manage.py assistant_test alerte sirop # seulement ce type de réponse, ou ces mots
À relancer après chaque changement des consignes, des fiches ou du modèle (age_en_mois : G = grossesse ;
ia- : danger que seule l'IA reconnaît, les mots ne suffisent pas).
"""
import csv
import time
from datetime import date, timedelta
from pathlib import Path
from urllib.error import HTTPError

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError

from core.assistant import ask
from core.models import Child

QUESTIONS = Path(__file__).resolve().parents[2] / "assistant_questions.csv"


class Command(BaseCommand):
    help = "Vérifie les réponses du modèle de langage de l'assistant"

    def add_arguments(self, parser):
        parser.add_argument("mots", nargs="*")

    def handle(self, *args, **opts):
        if not settings.LLM_API_KEY:
            raise CommandError("LLM_API_KEY est vide (fichier backend/.env).")
        with QUESTIONS.open(encoding="utf-8-sig", newline="") as f:
            rows = [r for r in csv.DictReader(f, delimiter=";") if not opts["mots"] or any(m in r["attendu"] + " " + r["question"] for m in opts["mots"])]
        wrong = 0
        for row in rows:
            age = row["age_en_mois"]
            child = Child(stage="GROSSESSE") if age == "G" else Child(birth_date=date.today() - timedelta(days=int(age) * 30.5 + 5))
            reply = self.ask(row["question"], child)
            ok = reply["type"] in row["attendu"].removeprefix("ia-").split("|")
            wrong += not ok
            self.stdout.write(f"{'ok ' if ok else 'NON'} {row['question']} -> {reply['type']}"
                              + ("" if ok else f" (attendu : {row['attendu']})"))
            if reply.get("text"):
                self.stdout.write(f"      {reply['text']}" + (f" [{reply['source']}]" if reply["source"] else ""))
            self.stdout.flush()
        self.stdout.write(f"{len(rows) - wrong} réponses attendues sur {len(rows)}")

    def ask(self, question, child):
        """L'offre gratuite limite le nombre de mots par minute : on attend le délai indiqué."""
        for _ in range(8):
            try:
                return ask(question, child)
            except HTTPError as exc:
                if exc.code != 429:
                    return {"type": f"erreur {exc.code}"}
                time.sleep(min(float(exc.headers.get("Retry-After") or 15) + 1, 90))
        raise CommandError("Limite de l'offre gratuite atteinte : réessayez plus tard.")
