/**
 * Assistant en éwé et en kabyè : des phrases courtes, traduites et ENREGISTRÉES par des locuteurs natifs.
 *
 * Pas de traduction automatique ni de voix de synthèse : pour des messages de santé, seule une voix humaine
 * relue est acceptable. Chaque réponse de l'assistant correspond à une phrase fixe (clé ci-dessous) ;
 * les détails (date, lieu) restent affichés en grand à l'écran.
 *
 * Fichiers à déposer, sans changer le code :
 *   public/audio/ee/<clé>.mp3    et  public/audio/ee/textes.json   (éwé)
 *   public/audio/kbp/<clé>.mp3   et  public/audio/kbp/textes.json  (kabyè)
 * textes.json : { "<clé>": "traduction écrite", ... }. Une clé absente affiche le texte français.
 *
 * Module sans dépendance Angular : testé par `npm run test:assistant`.
 */
import type { AssistantAnswer, AssistantContext } from './assistant-engine';

export type LocalLang = 'ee' | 'kbp';
export const LOCAL_LANGS: Record<LocalLang, { label: string; dir: string; userLang: 'EWE' | 'KBP' }> = {
  ee: { label: 'Éwé', dir: 'ee', userLang: 'EWE' },
  kbp: { label: 'Kabyè', dir: 'kbp', userLang: 'KBP' },
};

/** Les 23 phrases de réponse et les 10 noms de cartes, en français (texte de référence pour les traducteurs). */
export const PHRASES: Record<string, string> = {
  bienvenue: 'Bonjour, je suis NUNYA. Touchez une image pour poser votre question.',
  prochaine_etape: "Voici la prochaine étape pour votre enfant. La date et le lieu sont écrits à l'écran.",
  prochaine_etape_aucune: "Aucune étape n'est prévue pour le moment. Le centre de santé vous donnera la prochaine date.",
  rdv_demain: "Vous avez un rendez-vous demain. L'heure et le lieu sont écrits à l'écran.",
  rdv_demain_aucun: "Vous n'avez pas de rendez-vous demain.",
  vaccin_date: "La prochaine vaccination a été fixée par le centre de santé. La date est écrite à l'écran.",
  vaccin_aucune: "Aucune date de vaccination n'est enregistrée. Demandez la prochaine date au centre de santé.",
  naissance_en_cours: "La déclaration de naissance est en cours à la mairie. L'étape est affichée à l'écran.",
  naissance_document: "La mairie demande un document. Regardez l'écran pour savoir lequel.",
  naissance_terminee: "La mairie a confirmé l'enregistrement de la naissance.",
  messages_nouveaux: 'Vous avez un nouveau message. Touchez « Messages » pour le lire.',
  messages_aucun: "Vous n'avez pas de nouveau message.",
  regulariser: "Un rendez-vous passé n'est pas confirmé. Dites-nous si vous y êtes allé.",
  orientation: "Un professionnel vous oriente vers un service. L'adresse est écrite à l'écran.",
  orientation_aucune: "Aucune orientation n'est en cours.",
  conseils: "Voici des conseils pour l'âge de votre enfant. Demandez toujours l'avis du centre de santé.",
  rappel_veille: 'Rappel : vous avez un rendez-vous demain.',
  presence_confirmee: 'Merci, votre présence est confirmée.',
  alerte_malade: 'Si votre enfant est malade, allez sans attendre au centre de santé le plus proche, ou appelez les secours.',
  protection: "Si un enfant est en danger, contactez sans attendre les services de protection de l'enfance, la police ou la gendarmerie.",
  avertissement: 'NUNYA ne remplace pas un professionnel de santé.',
  pas_compris: "Je n'ai pas compris. Touchez une des images.",
  hors_connexion: "Vous n'avez pas internet. Vos actions seront envoyées plus tard.",
  carte_prochaine_etape: 'Prochaine étape',
  carte_demain: 'Rendez-vous de demain',
  carte_vaccin: 'Vaccination',
  carte_naissance: 'Acte de naissance',
  carte_messages: 'Messages',
  carte_regulariser: 'Rendez-vous passé',
  carte_orientation: 'Orientation',
  carte_conseils: 'Conseils',
  carte_malade: 'Mon enfant est malade',
  carte_danger: 'Un enfant en danger',
};

export interface AskCard { key: string; icon: string; question: string; questionGrossesse?: string; urgent?: boolean; }

/** Cartes questions : utilisables dans tous les navigateurs, sans micro, en français comme en langue locale. */
export const ASK_CARDS: AskCard[] = [
  { key: 'carte_prochaine_etape', icon: 'journey', question: 'Quelle est la prochaine étape ?', questionGrossesse: 'Quel est mon prochain rendez-vous ?' },
  { key: 'carte_demain', icon: 'calendar', question: 'Quel est mon rendez-vous de demain ?' },
  { key: 'carte_vaccin', icon: 'syringe', question: 'Quand est le prochain vaccin ?' },
  { key: 'carte_naissance', icon: 'clipboard', question: "Où en est l'acte de naissance ?" },
  { key: 'carte_messages', icon: 'chat', question: "J'ai des nouveaux messages ?" },
  { key: 'carte_regulariser', icon: 'clock', question: 'Qu’est-ce que je dois régulariser ?' },
  { key: 'carte_orientation', icon: 'send', question: 'Où dois-je aller pour l’orientation ?' },
  { key: 'carte_conseils', icon: 'book', question: "Quelles activités d'éveil pour mon enfant ?", questionGrossesse: 'Que manger pendant ma grossesse ?' },
  { key: 'carte_malade', icon: 'alert', question: 'Mon enfant est malade, il a de la fièvre', questionGrossesse: "J'ai des saignements", urgent: true },
  { key: 'carte_danger', icon: 'shield', question: 'Un enfant est en danger', urgent: true },
];

export interface LocalReply {
  /** Clé de la phrase enregistrée (null : pas de phrase adaptée, seul le texte français est affiché). */
  key: string | null;
  /** Date et heure à afficher en grand (jamais lues par la voix : elles restent à l'écran). */
  date?: string | null;
  time?: string | null;
}

const OPEN = ['UPCOMING', 'CONFIRMED'];

/** Associe une réponse du moteur à la phrase enregistrée qui convient, avec la date à afficher. */
export function localReply(a: AssistantAnswer, ctx: AssistantContext): LocalReply {
  const steps = ctx.steps ?? [];
  const upcoming = steps.filter((s) => s.date && s.date >= ctx.today && OPEN.includes(s.status))
    .sort((x, y) => (x.date! + (x.time ?? '')).localeCompare(y.date! + (y.time ?? '')));
  switch (a.kind) {
    case 'alert': return { key: 'alerte_malade' };
    case 'protection': return { key: 'protection' };
    case 'greeting': case 'help': return { key: 'bienvenue' };
    case 'confirm': return { key: 'presence_confirmee' };
    case 'unknown': case 'no-child': return { key: 'pas_compris' };
    case 'content': return { key: 'conseils' };
    case 'next-step': case 'overview': {
      const n = upcoming[0];
      return n ? { key: 'prochaine_etape', date: n.date, time: n.time ?? null } : { key: 'prochaine_etape_aucune' };
    }
    case 'tomorrow': {
      const t = addDay(ctx.today);
      const n = upcoming.find((s) => s.date === t);
      return n ? { key: 'rdv_demain', date: n.date, time: n.time ?? null } : { key: 'rdv_demain_aucun' };
    }
    case 'vaccination': {
      const n = upcoming.find((s) => s.category === 'VACCINATION');
      return n ? { key: 'vaccin_date', date: n.date, time: n.time ?? null } : { key: 'vaccin_aucune' };
    }
    case 'birth': {
      const rec = (ctx.births ?? []).find((b) => !ctx.child || b.child?.code === ctx.child.code) ?? (ctx.births ?? [])[0];
      if (!rec) return { key: null };
      if (rec.status === 'INCOMPLETE') return { key: 'naissance_document' };
      if (rec.status === 'CONFIRMED' || rec.status === 'CLOSED') return { key: 'naissance_terminee' };
      return { key: 'naissance_en_cours' };
    }
    case 'messages': {
      const unread = (ctx.conversations ?? []).reduce((n, c) => n + (c.unread ?? 0), 0);
      return { key: unread ? 'messages_nouveaux' : 'messages_aucun' };
    }
    case 'regularize': {
      const late = steps.some((s) => s.needs_regularization || (s.date && s.date < ctx.today && OPEN.includes(s.status)));
      return { key: late ? 'regulariser' : 'prochaine_etape_aucune' };
    }
    case 'referral': {
      const open = (ctx.referrals ?? []).some((r) => r.status !== 'CONFIRMED' && r.status !== 'CLOSED');
      return { key: open ? 'orientation' : 'orientation_aucune' };
    }
    case 'reminders': {
      const has = (ctx.reminders ?? []).some((r) => !r.is_read);
      return { key: has ? 'rappel_veille' : null };
    }
    default: return { key: null };
  }
}

function addDay(iso: string): string {
  const d = new Date(iso + 'T00:00:00');
  d.setDate(d.getDate() + 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function audioUrl(lang: LocalLang, key: string): string {
  return `audio/${LOCAL_LANGS[lang].dir}/${key}.mp3`;
}
