/**
 * Moteur de l'assistant NUNYA KIDS — déterministe, sans modèle de langage.
 *
 * Il ne génère aucun conseil : il RETROUVE des informations déjà présentes dans
 * l'application (parcours de l'enfant, rappels, orientations, contenus validés)
 * et les reformule avec des phrases fixes. Conformément au dossier de candidature
 * (§ 2.5 et § 3.5) : aucun diagnostic, aucun traitement, aucun conseil médical
 * personnalisé automatisé. En cas de signe d'alerte, il renvoie vers un service de santé.
 *
 * Ce fichier n'importe que des types : il est testable directement avec Node
 * (frontend/tests/assistant-engine.test.ts).
 */
import type { BirthRecord, Child, Content, Conversation, Referral, Reminder, Step } from '../models';

export type AnswerKind =
  | 'alert' | 'protection' | 'greeting' | 'help' | 'next-step' | 'overview' | 'reminders' | 'referral'
  | 'vaccination' | 'age' | 'content' | 'unknown' | 'no-child'
  | 'tomorrow' | 'birth' | 'messages' | 'regularize' | 'confirm' | 'cancel';

/** Action que la famille peut valider en répondant « oui » (jamais exécutée sans son accord). */
export interface AssistantAction { type: 'confirm-presence'; stepId: number; label: string; }

export interface AssistantContext {
  child: Child | null;
  steps: Step[];
  reminders: Reminder[];
  referrals: Referral[];
  contents: Content[];
  today: string; // AAAA-MM-JJ
  births?: BirthRecord[];
  conversations?: Conversation[];
  /** Action proposée dans la réponse précédente, en attente d'un « oui ». */
  pending?: AssistantAction | null;
}

export interface AssistantAnswer {
  kind: AnswerKind;
  /** Texte affiché (paragraphes séparés par \n). */
  text: string;
  /** Texte lu à voix haute (plus court, sans symboles). */
  speech: string;
  link?: { label: string; route: string };
  /** Titre du contenu utilisé, pour l'afficher comme source. */
  source?: string;
  urgent?: boolean;
  /** Action proposée : la page l'exécute seulement si la famille répond « oui » ou clique. */
  offer?: AssistantAction;
  /** Action à exécuter maintenant (la famille vient de dire « oui »). */
  execute?: AssistantAction;
}

export const DISCLAIMER = "Information générale issue de l'application. Elle ne remplace pas l'avis d'un professionnel de santé.";

/* -------------------------------------------------------------------------------------------
 * Signes d'alerte — LISTE PROVISOIRE À FAIRE VALIDER PAR DES PROFESSIONNELS DE SANTÉ.
 * Inspirée des signes généraux de danger chez l'enfant (prise en charge intégrée des maladies
 * de l'enfant). Toute question qui en contient un reçoit UNIQUEMENT un renvoi vers un service
 * de santé, sans autre information. Par prudence, la négation n'est pas analysée
 * (« il n'a pas de fièvre » déclenche aussi le renvoi).
 * ----------------------------------------------------------------------------------------- */
export const ALERT_PATTERNS: RegExp[] = [
  /\bfievre\b/, /\btemperature\b/, /\btres chaud\b/, /\bcorps chaud\b/,
  /\bconvuls/, /\bcrise(s)? (de|d)\b/, /\btremble/, /\braide\b/,
  /\brespir/, /\bessouffl/, /\betouff/, /\bs etrangl/,
  /\binconscient/, /\bevanoui/, /\bne se reveille/, /\bne reagit/, /\bmou\b/, /\bsomnolent/,
  /\bsang\b/, /\bsaign/, /\bhemorrag/,
  /\bvomi/, /\bdiarrhe/, /\bdeshydrat/, /\bselles? liquides?\b/,
  /\bne (mange|boit|tete) (plus|pas)\b/, /\brefuse (de manger|de boire|de teter|le sein)\b/,
  /\bbrul/, /\b(est )?tombe\b/, /\bchute\b/, /\bavale\b/, /\bingere/, /\bintoxi/, /\bempoisonn/,
  /\bjaunisse\b/, /\b(peau|yeux) jaunes?\b/, /\bboutons?\b/, /\btaches? rouges?\b/,
  /\bpleure? sans arret\b/, /\bgonfle/, /\bblesse/,
  // grossesse (liste provisoire, à faire valider par des sages-femmes)
  /\bbouge (moins|plus)\b/, /\bne bouge\b/, /\bcontraction/, /\bperte(s)? (des |d )?eaux?\b/,
  /\bmaux de tete\b/, /\bmal a la tete\b/, /\bvision (floue|trouble)/, /\bvoit (flou|trouble)/,
];

export const PROTECTION_PATTERNS: RegExp[] = [
  /\bmaltrait/, /\bviolence/, /\bbattu\b/, /\bfrapp/, /\babus/, /\bagress/, /\babandonn/, /\bnegligen/,
];

const URGENT_TEXT =
  "Ce que vous décrivez peut être un signe d'alerte.\n" +
  "Rendez-vous sans attendre au centre de santé le plus proche, ou appelez les secours.\n" +
  "NUNYA KIDS ne peut pas évaluer l'état de votre enfant et ne donne aucun conseil médical.";
const URGENT_SPEECH =
  "Ce que vous décrivez peut être un signe d'alerte. Rendez-vous sans attendre au centre de santé le plus proche, ou appelez les secours.";
const PROTECTION_TEXT =
  "Si un enfant est en danger, contactez sans attendre les services de protection de l'enfance, la police ou la gendarmerie.\n" +
  "Vous pouvez aussi vous adresser au service social ou à l'agent de santé communautaire.\n" +
  "L'application ne remplace pas un signalement officiel.";

/* ------------------------------------------------------------------------- texte */
const STOPWORDS = new Set((
  'a au aux avec ce ces cette cet comme comment dans de des du elle elles en est et etre il ils je j la le les leur ' +
  'lui ma mais me mes moi mon ne nos notre nous on ou par pas pour qu que quel quelle quels quelles qui sa se ses ' +
  'son sur ta te tes toi ton tu un une vos votre vous y c d l m n s t qu est-ce estce faire fais fait peux peut ' +
  'puis dois doit veux voudrais voudrait savoir dire bien tres plus aussi alors donc quoi bebe enfant fils fille ' +
  'mois ans an jour jours semaine semaines bonjour merci svp stp avoir ai as a ont sont suis es etes'
).split(/\s+/));

export function normalize(s: string): string {
  return s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[’'`]/g, ' ').replace(/[^a-z0-9\s-]/g, ' ').replace(/\s+/g, ' ').trim();
}

function stem(w: string): string {
  if (w.length > 4 && /(s|x)$/.test(w)) w = w.slice(0, -1);
  if (w.length > 5 && w.endsWith('er')) w = w.slice(0, -2);
  if (w.length > 5 && w.endsWith('e')) w = w.slice(0, -1);
  return w;
}

export function tokens(s: string): string[] {
  return normalize(s).split(' ').filter((w) => w.length > 1 && !STOPWORDS.has(w)).map(stem);
}

/* --------------------------------------------------------------- mots clés */
const CATEGORY_HINTS: Record<string, string[]> = {
  NUTRITION: ['mang', 'repa', 'aliment', 'nourri', 'nourritur', 'nutrition', 'bouilli', 'manger', 'nourrir', 'faim', 'boir'],
  EVEIL: ['jou', 'jeu', 'activit', 'eveil', 'chant', 'chanson', 'parl', 'histoir', 'lir', 'lecture', 'comptin', 'stimul', 'apprendr'],
  HYGIENE: ['lav', 'main', 'propr', 'hygien', 'savon', 'toilett'],
  PROTECTION: ['securit', 'accident', 'protecti', 'proteg', 'danger', 'domestiqu'],
  SERVICES: ['aid', 'servic', 'prescolair', 'ecol', 'inscri', 'creche', 'garderi', 'centr'],
};

const has = (q: string, re: RegExp) => re.test(q);

/* --------------------------------------------------------------- dates */
const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
/** « de » + prénom avec élision (d’Ama, de Kossi). Copie locale : ce fichier n'importe que des types. */
export function deNom(nom: string): string {
  return /^[aeiouyhàâäéèêëîïôöùûü]/i.test(nom) ? `d’${nom}` : `de ${nom}`;
}

export function frenchDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return `${d === 1 ? '1er' : d} ${MONTHS[m - 1]} ${y}`;
}
function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(b + 'T00:00:00') - Date.parse(a + 'T00:00:00')) / 86400000);
}
function when(date: string, today: string): string {
  const n = daysBetween(today, date);
  if (n === 0) return "aujourd'hui";
  if (n === 1) return 'demain';
  if (n > 1) return `dans ${n} jours, le ${frenchDate(date)}`;
  return `le ${frenchDate(date)}`;
}

/* --------------------------------------------------------------- réponses */
const OPEN = ['UPCOMING', 'CONFIRMED'];
function nextSteps(ctx: AssistantContext): Step[] {
  return ctx.steps
    .filter((s) => OPEN.includes(s.status) && s.date && s.date >= ctx.today)
    .sort((a, b) => a.date!.localeCompare(b.date!) || (a.time ?? '').localeCompare(b.time ?? ''));
}
const nameOf = (c: Child) => c.display_name || c.first_name || 'votre enfant';
const at = (s: Step) => (s.time ? ` à ${s.time.slice(0, 5).replace(':', ' h ')}` : '');
function addDaysIso(iso: string, n: number): string {
  const d = new Date(iso + 'T00:00:00');
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function answerTomorrow(ctx: AssistantContext): AssistantAnswer {
  const tomorrow = addDaysIso(ctx.today, 1);
  const list = ctx.steps.filter((s) => s.date === tomorrow && OPEN.includes(s.status));
  if (!list.length) {
    const next = nextSteps(ctx)[0];
    const t = 'Aucun rendez-vous n’est prévu demain.' + (next ? ` Le prochain : ${next.title}, ${when(next.date!, ctx.today)}${at(next)}.` : '');
    return { kind: 'tomorrow', text: t, speech: t, link: { label: 'Voir l’agenda', route: '/famille/rendez-vous' } };
  }
  const s = list[0];
  const where = s.place || s.structure_name;
  let t = `Demain${at(s)} : ${s.title}${where ? `, ${where}` : ''}.`;
  if (list.length > 1) t += ` Puis ${list.slice(1).map((x) => x.title + at(x)).join(', ')}.`;
  if (s.status === 'UPCOMING') {
    t += '\nVoulez-vous confirmer votre présence ? Répondez « oui ».';
    return { kind: 'tomorrow', text: t, speech: t.replace('\n', ' ').replace(/[«»]/g, ''), link: { label: 'Voir l’agenda', route: '/famille/rendez-vous' },
      offer: { type: 'confirm-presence', stepId: s.id, label: s.title } };
  }
  t += '\nVotre présence est déjà confirmée.';
  return { kind: 'tomorrow', text: t, speech: t.replace('\n', ' '), link: { label: 'Voir l’agenda', route: '/famille/rendez-vous' } };
}

function answerBirth(ctx: AssistantContext): AssistantAnswer {
  const c = ctx.child!;
  const link = { label: 'Suivre la démarche', route: '/famille/sante' };
  const note = "Ce suivi n'est pas un acte officiel : l'acte de naissance est délivré par la mairie.";
  if (c.stage === 'GROSSESSE') {
    const t = "Après la naissance, le centre de santé prépare la fiche d'enregistrement et la transmet à la mairie. Vous suivrez chaque étape dans « Santé ».";
    return { kind: 'birth', text: `${t}\n${note}`, speech: t, link };
  }
  const rec = (ctx.births ?? []).find((b) => b.child.code === c.code);
  if (!rec) {
    const t = `Aucune démarche d'enregistrement de naissance n'est suivie dans NUNYA KIDS pour ${nameOf(c)}. Renseignez-vous auprès du centre de santé ou de la mairie.`;
    return { kind: 'birth', text: t, speech: t, link };
  }
  let t = `Enregistrement de la naissance ${deNom(nameOf(c))} (dossier ${rec.reference}) : ${rec.status_label.toLowerCase()}.`;
  if (rec.status === 'INCOMPLETE' && rec.missing_info) t += `\nLa mairie demande : ${rec.missing_info}`;
  if (rec.status === 'CONFIRMED' || rec.status === 'CLOSED') t += "\nVous pouvez retirer l'acte à la mairie selon la procédure en vigueur.";
  return { kind: 'birth', text: `${t}\n${note}`, speech: t.replace(/\n/g, ' '), link };
}

function answerMessages(ctx: AssistantContext): AssistantAnswer {
  const convs = ctx.conversations ?? [];
  const unread = convs.filter((c) => c.unread > 0);
  const link = { label: 'Ouvrir mes messages', route: '/famille/messages' };
  const tail = 'Ce sont les professionnels qui vous répondent : je ne réponds jamais à leur place.';
  if (!unread.length) {
    const t = `Vous n'avez aucun nouveau message.${convs.length ? '' : ' Vous pouvez écrire à la sage-femme, au centre de santé, à la mairie ou au service social.'}`;
    return { kind: 'messages', text: `${t}\n${tail}`, speech: t, link };
  }
  const n = unread.reduce((a, c) => a + c.unread, 0);
  const t = `Vous avez ${n} nouveau${n > 1 ? 'x' : ''} message${n > 1 ? 's' : ''} : ${unread.map((c) => c.structure.name).join(', ')}.`;
  return { kind: 'messages', text: `${t}\n${tail}`, speech: t, link };
}

function answerRegularize(ctx: AssistantContext): AssistantAnswer {
  const list = ctx.steps.filter((s) => s.needs_regularization);
  const link = { label: 'Régulariser', route: '/famille/regulariser' };
  if (!list.length) {
    const t = 'Tout est à jour : aucun rendez-vous passé n’attend de confirmation.';
    return { kind: 'regularize', text: t, speech: t, link };
  }
  const items = list.map((s) => `${s.title} du ${frenchDate(s.date!)}`);
  const t = `${list.length === 1 ? 'Un rendez-vous passé n’est' : `${list.length} rendez-vous passés ne sont`} pas encore confirmé${list.length > 1 ? 's' : ''} : ${items.join(' ; ')}.`;
  const t2 = "Ce n'est pas grave : indiquez s'il a eu lieu ou demandez un nouveau rendez-vous.";
  return { kind: 'regularize', text: `${t}\n${t2}`, speech: `${t} ${t2}`, link };
}

function answerNextStep(ctx: AssistantContext): AssistantAnswer {
  const c = ctx.child!;
  const next = nextSteps(ctx);
  const toPlan = ctx.steps.filter((s) => s.status === 'TO_PLAN');
  const lines: string[] = [];
  let speech: string;
  if (next.length) {
    const n = next[0];
    lines.push(`Prochaine étape pour ${nameOf(c)} : ${n.title}, ${when(n.date!, ctx.today)}${at(n)}${n.place ? ` (lieu : ${n.place})` : ''}.`);
    if (n.has_reminder) lines.push('Un rappel discret vous sera envoyé la veille.');
    speech = lines.join(' ');
    if (next.length > 1) lines.push('Ensuite : ' + next.slice(1, 3).map((s) => `${s.title} (${frenchDate(s.date!)})`).join(' ; ') + '.');
  } else {
    lines.push(`Aucun rendez-vous daté n'est prévu pour ${nameOf(c)} pour le moment.`);
    speech = lines[0];
  }
  if (toPlan.length) {
    lines.push('À planifier avec un professionnel : ' + toPlan.map((s) => s.title.toLowerCase()).join(', ') + '.');
    if (!next.length) speech += c.stage === 'GROSSESSE' ? ' La sage-femme fixe les prochaines consultations.' : ' Plusieurs étapes sont à planifier avec le centre de santé.';
  }
  return { kind: 'next-step', text: lines.join('\n'), speech, link: { label: 'Voir le parcours', route: '/famille/parcours' } };
}

function answerReminders(ctx: AssistantContext): AssistantAnswer {
  const pending = ctx.reminders.filter((r) => !r.is_read).sort((a, b) => a.remind_on.localeCompare(b.remind_on));
  if (!pending.length) {
    return { kind: 'reminders', text: "Vous n'avez aucun rappel en attente.", speech: "Vous n'avez aucun rappel en attente.",
      link: { label: 'Voir les rappels', route: '/famille/rappels' } };
  }
  const items = pending.slice(0, 3).map((r) => {
    const what = r.step_title ?? 'information';
    const date = r.remind_on > ctx.today ? `prévu ${when(r.remind_on, ctx.today)}` : `reçu le ${frenchDate(r.remind_on)}`;
    return `• ${what} : rappel ${date}${r.channel === 'SMS' ? ' (SMS discret)' : ''}`;
  });
  const head = pending.length === 1 ? 'Vous avez 1 rappel en attente :' : `Vous avez ${pending.length} rappels en attente :`;
  return { kind: 'reminders', text: [head, ...items].join('\n'), speech: head.replace(' :', '.') + ' ' + items.map((i) => i.slice(2)).join('. ') + '.',
    link: { label: 'Voir les rappels', route: '/famille/rappels' } };
}

function answerReferral(ctx: AssistantContext): AssistantAnswer {
  const code = ctx.child?.code;
  const list = ctx.referrals.filter((r) => r.child.code === code);
  const open = list.find((r) => r.status === 'CREATED' || r.status === 'RECEIVED') ?? list[0];
  if (!open) {
    return { kind: 'referral', text: `Aucune orientation n'est en cours pour ${nameOf(ctx.child!)}. Si un professionnel vous oriente vers un service, l'adresse s'affichera ici.`,
      speech: `Aucune orientation n'est en cours pour ${nameOf(ctx.child!)}.`, link: { label: 'Voir les orientations', route: '/famille/orientations' } };
  }
  const where = open.to_structure.address_hint ? ` ${open.to_structure.address_hint}.` : '';
  const status = {
    CREATED: 'La fiche a été envoyée au service, qui ne l’a pas encore reçue.',
    RECEIVED: 'Le service a reçu la fiche ; la prise en charge reste à confirmer.',
    CONFIRMED: 'La prise en charge a été confirmée par le service.',
    CLOSED: "L'orientation est terminée.",
  }[open.status];
  const text = `Orientation vers ${open.to_structure.name} (motif : ${open.reason.replace(/\.$/, '')}).\nOù se rendre : ${open.to_structure.name}.${where}\n${status}`;
  return { kind: 'referral', text, speech: `Vous êtes orienté vers ${open.to_structure.name}.${where} ${status}`,
    link: { label: 'Voir les orientations', route: '/famille/orientations' } };
}

function answerVaccination(ctx: AssistantContext): AssistantAnswer {
  const c = ctx.child!;
  const vacc = ctx.steps.filter((s) => s.category === 'VACCINATION');
  const next = vacc.find((s) => OPEN.includes(s.status) && s.date && s.date >= ctx.today);
  const base = "Les vaccinations suivent le calendrier officiel : c'est le centre de santé qui fixe les dates. NUNYA KIDS n'invente aucune date.";
  if (c.stage === 'GROSSESSE') {
    const t = 'Les vaccinations de bébé commenceront après la naissance, aux dates fixées par le centre de santé. Pour la grossesse, posez la question à la sage-femme.';
    return { kind: 'vaccination', text: `${t}\n${base}`, speech: t, link: { label: 'Vaccination', route: '/famille/vaccination' } };
  }
  if (next) {
    const t = `Prochaine vaccination ${deNom(nameOf(c))} : ${when(next.date!, ctx.today)}${at(next)}${next.place ? ` (lieu : ${next.place})` : ''}.`;
    return { kind: 'vaccination', text: `${t}\n${base}`, speech: t, link: { label: 'Voir les rendez-vous', route: '/famille/rendez-vous' } };
  }
  const t = `Aucune date de vaccination n'est enregistrée pour ${nameOf(c)}. Demandez la prochaine date au centre de santé : elle apparaîtra ensuite dans l'application, avec un rappel.`;
  return { kind: 'vaccination', text: `${t}\n${base}`, speech: t, link: { label: 'Voir les rendez-vous', route: '/famille/rendez-vous' } };
}

export function scoreContent(q: string[], c: Content, ageMonths: number | null): number {
  const pregnancyContent = c.audience === 'GROSSESSE';
  const title = new Set(tokens(c.title));
  const summary = new Set(tokens(c.summary));
  const body = new Set(tokens(c.body));
  let score = 0;
  for (const w of q) {
    if (title.has(w)) score += 3;
    else if (summary.has(w)) score += 2;
    else if (body.has(w)) score += 1;
    if ((CATEGORY_HINTS[c.category] ?? []).some((h) => w.startsWith(h))) score += 2;
  }
  if (score > 0 && ageMonths !== null && !pregnancyContent) {
    score += ageMonths >= c.min_age_months && ageMonths <= c.max_age_months ? 1 : -2;
  }
  return score;
}

/**
 * Recherche dans les contenus validés. Pendant une grossesse (ou si la question parle de grossesse),
 * seuls les contenus « grossesse » sont utilisés ; sinon ceux destinés aux enfants.
 */
export function searchContents(question: string, contents: Content[], ageMonths: number | null, pregnancy = false): Content | null {
  const q = tokens(question);
  const wantPregnancy = pregnancy || /\b(grossesse|enceinte|prenatal|accouch)/.test(normalize(question));
  let best: Content | null = null;
  let bestScore = 0;
  for (const c of contents) {
    if (c.status !== 'VALIDATED' || c.language !== 'FR') continue;
    if ((c.audience === 'GROSSESSE') !== wantPregnancy && c.audience !== undefined) continue;
    const s = scoreContent(q, c, ageMonths);
    if (s > bestScore) { best = c; bestScore = s; }
  }
  return bestScore >= 3 ? best : null;
}

function contentAnswer(c: Content): AssistantAnswer {
  const demo = c.is_demo ? ' (contenu de démonstration)' : '';
  return {
    kind: 'content',
    text: `D'après la fiche « ${c.title} »${demo} :\n${c.body}`,
    speech: `${c.title}. ${c.body.replace(/\n/g, ' ')}`,
    source: c.title,
    link: { label: 'Ouvrir la bibliothèque de conseils', route: '/famille/conseils' },
  };
}

function answerOverview(ctx: AssistantContext): AssistantAnswer {
  const next = answerNextStep(ctx);
  const m = ctx.child!.age_months;
  const preg = ctx.child!.stage === 'GROSSESSE';
  const adapted = ctx.contents.filter((c) => c.status === 'VALIDATED' && c.language === 'FR'
    && (preg ? c.audience === 'GROSSESSE' : c.audience !== 'GROSSESSE' && m >= c.min_age_months && m <= c.max_age_months)).slice(0, 3);
  const lines = [next.text.split('\n')[0]];
  if (adapted.length) lines.push(`Conseils ${preg ? 'pour la grossesse' : 'adaptés à ' + ctx.child!.age_label} : ` + adapted.map((c) => `« ${c.title} »`).join(', ') + '.');
  lines.push(preg ? 'Demandez-moi par exemple : « Que manger pendant ma grossesse ? » ou « Quel est mon prochain rendez-vous ? »'
    : 'Demandez-moi par exemple : « Quelles activités d’éveil ? » ou « Comment bien nourrir mon enfant ? »');
  return { kind: 'overview', text: lines.join('\n'), speech: lines.slice(0, 2).join(' '), link: next.link };
}

const SUGGESTIONS_TEXT = 'Je peux vous dire la prochaine étape, votre rendez-vous de demain (et confirmer votre présence), vos rappels et nouveaux messages, où en est l’enregistrement de la naissance, les rendez-vous à régulariser, où vous rendre pour une orientation, la date de vaccination fixée par le centre de santé, et lire les conseils validés (grossesse, éveil, nutrition, hygiène, sécurité).';

/** Point d'entrée : une question → une réponse. */
export function answer(question: string, ctx: AssistantContext): AssistantAnswer {
  const q = normalize(question);
  if (!q) return { kind: 'help', text: SUGGESTIONS_TEXT, speech: SUGGESTIONS_TEXT };

  // 1) Sécurité d'abord : signes d'alerte et protection de l'enfant
  if (PROTECTION_PATTERNS.some((re) => re.test(q))) {
    return { kind: 'protection', text: PROTECTION_TEXT, speech: PROTECTION_TEXT.replace(/\n/g, ' '), urgent: true };
  }
  if (ALERT_PATTERNS.some((re) => re.test(q))) {
    return { kind: 'alert', text: URGENT_TEXT, speech: URGENT_SPEECH, urgent: true };
  }

  // 2) Réponse à une proposition (« Voulez-vous confirmer votre présence ? »)
  if (ctx.pending) {
    if (/^(oui|ouais|oui je confirme|je confirme|confirme|confirmer|d accord|ok|vas y|c est bon)\b/.test(q)) {
      const t = `C'est noté : je confirme votre présence pour « ${ctx.pending.label} ».`;
      return { kind: 'confirm', text: t, speech: t.replace(/[«»]/g, ''), execute: ctx.pending };
    }
    if (/^(non|pas maintenant|plus tard|annule)\b/.test(q)) {
      const t = "D'accord, je ne confirme rien. Vous pourrez le faire depuis l'agenda.";
      return { kind: 'cancel', text: t, speech: t };
    }
  }

  // 3) Politesse et aide
  const words = q.split(' ');
  if (words.length <= 3 && has(q, /^(bonjour|bonsoir|salut|coucou|merci|ok|d accord)\b/)) {
    const t = has(q, /merci/) ? 'Avec plaisir. Posez-moi une autre question quand vous voulez.' : `Bonjour ! ${SUGGESTIONS_TEXT}`;
    return { kind: 'greeting', text: t, speech: t };
  }
  if (has(q, /\b(aide|que (peux|sais) tu|qui es tu|comment (ca|tu) (marche|fonctionne)|a quoi (tu )?sers?)\b/)) {
    return { kind: 'help', text: SUGGESTIONS_TEXT, speech: SUGGESTIONS_TEXT };
  }

  if (has(q, /\b(messages?|messagerie|ecrit|repondu|reponse)\b/) && !has(q, /\b(rappel|sms)\b/)) return answerMessages(ctx);

  if (!ctx.child) {
    const c = searchContents(question, ctx.contents, null);
    if (c) return contentAnswer(c);
    const t = "Ajoutez d'abord le profil de votre enfant pour que je puisse vous parler de son parcours.";
    return { kind: 'no-child', text: t, speech: t, link: { label: 'Tableau de bord', route: '/famille' } };
  }

  // 4) Parcours (grossesse ou enfant)
  if (has(q, /\b(regularis|non confirme|a confirmer|(rendez vous|rdv) (manque|rate)|j ai (manque|rate)|pas pu (aller|venir|y aller))/)) return answerRegularize(ctx);
  if (has(q, /\bdemain\b/)) return answerTomorrow(ctx);
  if (has(q, /\b(acte de naissance|naissance|etat civil|mairie|declar)/) && !has(q, /\bprepar/)) return answerBirth(ctx);
  if (has(q, /\bvaccin/)) return answerVaccination(ctx);
  if (has(q, /\b(orient|ou (dois|je dois|aller|me rendre|se rendre|est)|adresse|ou se trouve)/)) return answerReferral(ctx);
  if (has(q, /\b(rappel|notification|sms)/)) return answerReminders(ctx);
  if (has(q, /\b(quel age|age (de|d)|quel mois|combien de mois|mois de grossesse)\b/)) {
    const t = ctx.child.stage === 'GROSSESSE'
      ? `D'après la date prévue que vous avez indiquée, vous êtes au ${ctx.child.age_label}. C'est une estimation : la sage-femme vous donnera le terme exact.`
      : `${nameOf(ctx.child)} a ${ctx.child.age_label}.`;
    return { kind: 'age', text: t, speech: t };
  }
  if (has(q, /\b(prochaine? etape|prochain rendez|rendez vous|rdv|quand (est|a lieu|aura)|consultation|calendrier)\b/)) {
    return answerNextStep(ctx);
  }

  // 5) Contenus validés (avant la vue d'ensemble : « activités d'éveil » doit renvoyer la fiche)
  const c = searchContents(question, ctx.contents, ctx.child.age_months, ctx.child.stage === 'GROSSESSE');
  if (c) return contentAnswer(c);

  if (has(q, /\b(que (dois|faut|puis) (je|il)|quoi faire|ce que je dois|accompagner|m occuper|bien elever|conseils?)\b/)) {
    return answerOverview(ctx);
  }

  const who = ctx.child.stage === 'GROSSESSE' ? 'à la sage-femme ou au centre de santé' : "au centre de santé ou à l'agent de santé communautaire";
  const t = `Je n'ai pas d'information sur ce sujet dans l'application.\nVous pouvez poser la question ${who}, par exemple depuis « Messages ».`;
  return { kind: 'unknown', text: t, speech: t.replace('\n', ' ') };
}
