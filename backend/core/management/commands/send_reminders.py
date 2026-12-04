import logging
import time

from django.core.management.base import BaseCommand
from django.db import close_old_connections

from core import sms
from core.reminders import send_due

logger = logging.getLogger("core.reminders")


class Command(BaseCommand):
    help = "Envoie les rappels SMS du jour (une seule fois chacun). --loop : reste actif et vérifie toutes les 10 minutes."

    def add_arguments(self, parser):
        parser.add_argument("--loop", action="store_true")
        parser.add_argument("--every", type=int, default=600, help="secondes entre deux vérifications")

    def handle(self, *args, loop, every, **options):
        if not sms.available():
            self.stdout.write("Aucun fournisseur de SMS (SMS_BACKEND) : rien n'est envoyé.")
        while True:
            try:
                r = send_due()
                if any(r.values()):
                    self.stdout.write(f"SMS envoyés : {r['sent']}, regroupés : {r['grouped']}, échecs : {r['failed']}")
            except Exception:
                if not loop:
                    raise
                logger.exception("Envoi des rappels interrompu : nouvel essai au prochain passage")
            if not loop:
                return
            close_old_connections()
            time.sleep(every)
