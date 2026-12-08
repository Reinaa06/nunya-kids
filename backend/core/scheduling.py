"""Planification automatique des rendez-vous de la sage-femme.

Principe : la journée de consultation (7 h – 17 h par défaut) est découpée en créneaux de la durée voulue
(60 min par défaut), en laissant un battement (15 min par défaut) entre deux rendez-vous. Un rendez-vous déjà
fixé « occupe » son horaire, plus le battement avant et après : un créneau proposé ne touche jamais cette zone.

Exemple : un rendez-vous de 06:00 à 07:00 et 15 min de battement interdisent 05:45 – 07:15 ; le premier créneau
proposé est donc 07:15 – 08:15, puis 08:30 – 09:30, etc. Un créneau qui dépasserait la fin de journée n'est pas
proposé ; le dimanche n'est jamais proposé. Pour aujourd'hui, rien avant l'heure actuelle (arrondie au quart
d'heure suivant).

Le même algorithme existe côté application (frontend/src/app/shared/scheduling.ts) pour le mode démonstration
hors ligne : toute modification doit être reportée dans les deux fichiers (mêmes tests).
"""
from datetime import date, datetime, time, timedelta

DAY_START = time(7, 0)
DAY_END = time(17, 0)
DURATION = 60          # minutes
BUFFER = 15            # minutes de battement entre deux rendez-vous
CLOSED_WEEKDAYS = {6}  # dimanche (lundi = 0)
MIN_DURATION, MAX_DURATION = 15, 240


def to_min(t: time) -> int:
    return t.hour * 60 + t.minute


def to_time(m: int) -> time:
    return time(m // 60, m % 60)


def _zones(busy, buffer):
    """Zones interdites : chaque rendez-vous élargi du battement des deux côtés, fusionnées et triées."""
    zones = []
    for a, b in sorted((to_min(a), to_min(b)) for a, b in busy if a is not None and b is not None):
        if b <= a:
            continue
        a, b = a - buffer, b + buffer
        if zones and a <= zones[-1][1]:
            zones[-1][1] = max(zones[-1][1], b)
        else:
            zones.append([a, b])
    return zones


def free_slots(busy, *, start=DAY_START, end=DAY_END, duration=DURATION, buffer=BUFFER, not_before=None, limit=None):
    """Créneaux libres d'une journée : liste de (début, fin), sans chevauchement entre eux ni avec `busy`
    (liste de (début, fin) déjà occupés), chacun séparé des autres rendez-vous par au moins `buffer` minutes."""
    zones = _zones(busy, buffer)
    t, stop = to_min(start), to_min(end)
    if not_before is not None:
        nb = to_min(not_before)
        t = max(t, -(-nb // 15) * 15)  # quart d'heure suivant
    out = []
    while t + duration <= stop:
        clash = next((z for z in zones if z[0] < t + duration and t < z[1]), None)
        if clash:
            t = clash[1]
            continue
        out.append((to_time(t), to_time(t + duration)))
        if limit and len(out) >= limit:
            break
        t += duration + buffer
    return out


def conflict(busy, start: time, duration=DURATION, buffer=BUFFER):
    """Le rendez-vous (start, duration) touche-t-il un rendez-vous existant (battement compris) ?
    Renvoie l'intervalle occupé en cause, ou None."""
    s = to_min(start)
    e = s + duration
    for a, b in sorted(busy, key=lambda x: x[0]):
        if a is None or b is None:
            continue
        if to_min(a) - buffer < e and s < to_min(b) + buffer:
            return a, b
    return None


def is_open(day: date) -> bool:
    return day.weekday() not in CLOSED_WEEKDAYS


def suggest(busy_on, *, first_day: date, now: datetime | None = None, days=14, count=6, start=DAY_START, end=DAY_END,
            duration=DURATION, buffer=BUFFER):
    """Prochains créneaux libres sur plusieurs jours : `busy_on(jour)` donne les horaires occupés de ce jour.
    Au plus deux créneaux par jour, pour proposer plusieurs dates à la famille."""
    out = []
    for i in range(days):
        day = first_day + timedelta(days=i)
        if not is_open(day):
            continue
        nb = now.time() if now and day == now.date() else None
        if now and day < now.date():
            continue
        for a, b in free_slots(busy_on(day), start=start, end=end, duration=duration, buffer=buffer, not_before=nb, limit=2):
            out.append((day, a, b))
            if len(out) >= count:
                return out
    return out
