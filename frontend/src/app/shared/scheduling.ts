/**
 * Planification automatique des rendez-vous de la sage-femme : miroir exact de backend/core/scheduling.py
 * (utilisé par la démonstration hors ligne). Toute modification doit être reportée dans les deux fichiers.
 *
 * Un rendez-vous déjà fixé occupe son horaire, plus un battement (15 min) avant et après. Les créneaux proposés
 * (60 min par défaut, entre 7 h et 17 h, jamais le dimanche) ne touchent jamais ces zones et ne se chevauchent pas.
 * Exemple : 06:00 – 07:00 occupé → premier créneau 07:15 – 08:15, puis 08:30 – 09:30.
 */
export const DAY_START = '07:00';
export const DAY_END = '17:00';
export const DURATION = 60;
export const BUFFER = 15;
export const MIN_DURATION = 15;
export const MAX_DURATION = 240;

export type Interval = [string, string];

/** « HH:MM » (ou « HH:MM:SS ») → minutes depuis minuit. */
export const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
export const toTime = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

/** Zones interdites : rendez-vous élargis du battement des deux côtés, triés et fusionnés. */
function zones(busy: Interval[], buffer: number): [number, number][] {
  const out: [number, number][] = [];
  const list = busy.map(([a, b]) => [toMin(a), toMin(b)] as [number, number]).filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  for (const [a0, b0] of list) {
    const a = a0 - buffer, b = b0 + buffer;
    const last = out[out.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

export interface SlotOptions { start?: string; end?: string; duration?: number; buffer?: number; notBefore?: string | null; limit?: number }

/** Créneaux libres d'une journée, sans chevauchement, séparés des rendez-vous existants par le battement. */
export function freeSlots(busy: Interval[], o: SlotOptions = {}): Interval[] {
  const duration = o.duration ?? DURATION, buffer = o.buffer ?? BUFFER;
  const z = zones(busy, buffer);
  let t = toMin(o.start ?? DAY_START);
  const stop = toMin(o.end ?? DAY_END);
  if (o.notBefore) t = Math.max(t, Math.ceil(toMin(o.notBefore) / 15) * 15); // quart d'heure suivant
  const out: Interval[] = [];
  while (t + duration <= stop) {
    const clash = z.find(([a, b]) => a < t + duration && t < b);
    if (clash) { t = clash[1]; continue; }
    out.push([toTime(t), toTime(t + duration)]);
    if (o.limit && out.length >= o.limit) break;
    t += duration + buffer;
  }
  return out;
}

/** Le rendez-vous (début, durée) touche-t-il un rendez-vous existant, battement compris ? */
export function conflict(busy: Interval[], start: string, duration = DURATION, buffer = BUFFER): Interval | null {
  const s = toMin(start), e = s + duration;
  return [...busy].sort((x, y) => toMin(x[0]) - toMin(y[0])).find(([a, b]) => toMin(a) - buffer < e && s < toMin(b) + buffer) ?? null;
}

/** Jour de consultation (le dimanche est fermé). `day` au format AAAA-MM-JJ. */
export const isOpen = (day: string) => new Date(day + 'T12:00:00').getDay() !== 0;

const addDays = (day: string, n: number) => {
  const d = new Date(day + 'T12:00:00');
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Prochains créneaux libres sur plusieurs jours (au plus deux par jour). `now` = [jour, heure] actuels. */
export function suggest(busyOn: (day: string) => Interval[], firstDay: string, now: [string, string] | null,
  o: { days?: number; count?: number; duration?: number; buffer?: number } = {}): [string, string, string][] {
  const out: [string, string, string][] = [];
  const days = o.days ?? 14, count = o.count ?? 6;
  for (let i = 0; i < days; i++) {
    const day = addDays(firstDay, i);
    if (!isOpen(day) || (now && day < now[0])) continue;
    for (const [a, b] of freeSlots(busyOn(day), { duration: o.duration, buffer: o.buffer, notBefore: now && day === now[0] ? now[1] : null, limit: 2 })) {
      out.push([day, a, b]);
      if (out.length >= count) return out;
    }
  }
  return out;
}
