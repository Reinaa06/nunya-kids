"""Envoi des rappels par SMS (commande « manage.py send_reminders »)."""
from datetime import timedelta

from django.conf import settings
from django.db.models import F, Q
from django.utils import timezone

from . import sms
from .family import recipients
from .models import JourneyStep, Reminder, SmsDelivery

MAX_ATTEMPTS = 3
D = SmsDelivery.Status


def due_reminders(today):
    """Un rappel de rendez-vous annonce « demain » : il ne part que la veille. Une notification attend un jour au plus."""
    S = JourneyStep.Status
    return (Reminder.objects.filter(channel=Reminder.Channel.SMS, is_read=False, child__closed_at__isnull=True)
            .filter(Q(step__isnull=False, remind_on=today, step__date=today + timedelta(days=1),
                      step__status__in=[S.UPCOMING, S.CONFIRMED])
                    | Q(step__isnull=True, remind_on__gte=today - timedelta(days=1), remind_on__lte=today))
            .select_related("child__parent", "child__second_parent", "recipient").order_by("remind_on", "pk"))


def _claim(reminder, user) -> SmsDelivery | None:
    """Réserve l'envoi : deux serveurs lancés en même temps n'envoient pas deux fois le même rappel."""
    delivery, _ = SmsDelivery.objects.get_or_create(reminder=reminder, user=user)
    free = SmsDelivery.objects.filter(pk=delivery.pk, status__in=[D.PENDING, D.FAILED], attempts__lt=MAX_ATTEMPTS)
    return delivery if free.update(status=D.SENDING, attempts=F("attempts") + 1, updated_at=timezone.now()) else None


def send_due(now=None) -> dict:
    now = now or timezone.localtime()
    start, end = settings.SMS_HOURS
    result = {"sent": 0, "grouped": 0, "failed": 0}
    if not sms.available() or not start <= now.hour < end:
        return result
    today = now.date()
    midnight = now.replace(hour=0, minute=0, second=0, microsecond=0)
    for reminder in due_reminders(today):
        for user in recipients(reminder):
            if not (user.is_active and user.sms_reminders and user.phone_verified_at):
                continue
            delivery = _claim(reminder, user)
            if not delivery:
                continue
            # Deux rendez-vous demain, trois nouveaux messages… : le texte est le même, un seul SMS suffit.
            same = SmsDelivery.objects.filter(user=user, status__in=[D.SENT, D.SENDING], updated_at__gte=midnight,
                                              reminder__message=reminder.message).exclude(pk=delivery.pk)
            if same.exists():
                status = D.GROUPED
            else:
                try:
                    sms.send(user.phone, reminder.message)
                    status = D.SENT
                except sms.SmsUnavailable:
                    status = D.FAILED
            SmsDelivery.objects.filter(pk=delivery.pk).update(status=status, updated_at=timezone.now())
            result[status.lower()] += 1
    return result
