from django.core.management.base import BaseCommand, CommandError

from core import sms


class Command(BaseCommand):
    help = "Envoie un vrai SMS pour vérifier le compte du fournisseur : manage.py sms_test 90123456"

    def add_arguments(self, parser):
        parser.add_argument("phone")

    def handle(self, *args, phone, **options):
        number = sms.normalize_phone(phone)
        if not number:
            raise CommandError("Indiquez un numéro mobile togolais à 8 chiffres.")
        try:
            sms.send(number, "NUNYA KIDS : ceci est un SMS de test.")
        except sms.SmsUnavailable as exc:
            raise CommandError(f"Échec : {exc.detail} Le détail technique est dans le journal.") from exc
        self.stdout.write(f"SMS accepté par le fournisseur pour {number}.")
