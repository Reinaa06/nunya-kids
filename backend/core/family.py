"""Ce que chaque parent voit d'un profil.

Un profil appartient à la personne qui l'a créé. Elle peut inviter un deuxième parent, qui suit le parcours et les
rendez-vous. Par sécurité, tout ce qui concerne les services sociaux et de protection reste visible de la seule
personne qui a créé le profil, comme ses messages et ses demandes.
"""
from django.db.models import Q

from .models import BirthRecord, Category, Child, JourneyStep, Referral, Reminder, Structure

SOCIAL = Structure.Kind.SOCIAL


def private_step(prefix=""):
    return (Q(**{f"{prefix}category": Category.SOCIAL}) | Q(**{f"{prefix}structure__kind": SOCIAL})
            | Q(**{f"{prefix}referral__to_structure__kind": SOCIAL})
            | Q(**{f"{prefix}referral__from_structure__kind": SOCIAL}))


def children_of(user, closed=False):
    return Child.objects.filter(Q(parent=user) | Q(second_parent=user), closed_at__isnull=not closed)


def steps_of(user):
    return JourneyStep.objects.filter(Q(child__parent=user) | (Q(child__second_parent=user) & ~private_step()),
                                      child__closed_at__isnull=True)


def reminders_of(user):
    return Reminder.objects.filter(Q(child__parent=user) | (Q(child__second_parent=user) & ~private_step("step__")),
                                   Q(recipient__isnull=True) | Q(recipient=user), child__closed_at__isnull=True)


def referrals_of(user):
    private = Q(to_structure__kind=SOCIAL) | Q(from_structure__kind=SOCIAL)
    return Referral.objects.filter(Q(child__parent=user) | (Q(child__second_parent=user) & ~private),
                                   child__closed_at__isnull=True)


def births_of(user):
    return BirthRecord.objects.filter(Q(child__parent=user) | Q(child__second_parent=user), child__closed_at__isnull=True)


def recipients(reminder: Reminder) -> list:
    """Personnes concernées par un rappel."""
    people = [reminder.child.parent, reminder.child.second_parent]
    return [p for p in people if p and reminders_of(p).filter(pk=reminder.pk).exists()]
