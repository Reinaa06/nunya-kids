import logging
import time

from django.conf import settings
from django.core.management.base import BaseCommand
from django.db import close_old_connections
from django.utils import timezone

from core.privacy import purge

logger = logging.getLogger("core.privacy")


class Command(BaseCommand):
    help = "Applique les durées de conservation des données. --dry-run : compte sans rien effacer. --loop : une fois par jour."

    def add_arguments(self, parser):
        parser.add_argument("--dry-run", action="store_true")
        parser.add_argument("--loop", action="store_true")

    def run(self, dry_run):
        done = [f"{label} : {n}" for label, n in purge(dry_run=dry_run).items() if n]
        self.stdout.write(("À effacer" if dry_run else "Effacé") + " · " + (", ".join(done) or "rien"))

    def handle(self, *args, dry_run, loop, **options):
        if not loop:
            return self.run(dry_run)
        last = None
        while True:
            now = timezone.localtime()
            # Des familles peuvent être prévenues par SMS : pas la nuit.
            if now.date() != last and settings.SMS_HOURS[0] <= now.hour < settings.SMS_HOURS[1]:
                last = now.date()
                try:
                    self.run(dry_run)
                except Exception:
                    logger.exception("Durées de conservation non appliquées : nouvel essai demain")
            close_old_connections()
            time.sleep(1800)
