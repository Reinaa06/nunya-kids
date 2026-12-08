/**
 * Backend de démonstration exécuté dans le navigateur.
 *
 * Il reproduit les règles de l'API Django (core/views.py) pour que la démo en ligne
 * fonctionne sans serveur : rôles, consentement obligatoire avant orientation,
 * vue minimale de l'enfant pour les professionnels, journal d'accès, rappels discrets.
 * Les données sont FICTIVES et conservées dans le localStorage du navigateur.
 */
import {
  AccessLog, ImpactStats, BirthRecord, BirthStatusCode, Category, Child, CommunityTask, Content, Conversation, HistoryEntry,
  ChildMove, JourneyPhase, Message, Patient, Place, Referral, ReferralStatus, Reminder, RequestKind, RequestStatus, Role, ServiceRequest, Stage,
  SlotSuggestions, Step, StepStatus, Structure, StructureReview, StructureReviews, User, Video, VoiceGift, VoicePhrase,
} from '../models';
import { PHRASES } from '../assistant/local-voice';
import * as sched from '../../shared/scheduling';

export class ApiError {
  constructor(public status: number, public body: unknown) {}
}

// v5 : ville → quartier → commune, avis sur les établissements, créneaux, demandes anonymes jusqu'à l'acceptation
// (les anciennes données de démo sont remplacées)
const STORAGE_KEY = 'nunya.demo.db.v5';
const PASSWORD = 'demo1234';
/** Identiques aux réglages Django LOGIN_MAX_FAILURES / LOGIN_LOCK_SECONDS. */
const LOGIN_MAX_FAILURES = 5;
const LOGIN_LOCK_MS = 15 * 60 * 1000;
const LOCKED_MESSAGE = 'Trop de tentatives de connexion pour cet identifiant. Par sécurité, réessayez dans 15 minutes.';

interface DUser extends Omit<User, 'structure' | 'role_label'> { password: string; structure_id: number | null; }
interface DChild { id: number; parent_id: number; code: string; stage: Stage; first_name: string; birth_date: string | null; expected_date: string | null; consent_sharing: boolean; consent_date: string | null; created_at: string; closed_at?: string | null; closed_steps?: Record<number, [StepStatus, string]>;
  country?: string; ville?: string; commune?: string; quartier?: string; birth_country?: string; birth_ville?: string; birth_commune?: string; birth_quartier?: string;
  followed_id?: number | null; followed_elsewhere?: string; midwife_id?: number | null; midwife_since?: string | null; moves?: ChildMove[]; }
interface DStep { id: number; child_id: number; title: string; category: Category; status: StepStatus; date: string | null; time?: string | null; duration_minutes?: number | null; priority?: 'NORMALE' | 'HAUTE'; structure_id?: number | null; place: string; note: string; confirmed_by_professional: boolean; created_by_id: number | null; referral_id: number | null; created_at: string; }
interface DBirth { id: number; reference: string; child_id: number; health_id: number; mairie_id: number | null; birth_date: string; birth_place: string; parent_name: string; status: BirthStatusCode; missing_info: string; history: HistoryEntry[]; created_by_id: number; created_at: string; updated_at: string; handled_by_id?: number | null; }
/** Avis d'un parent sur un établissement de santé (miroir de StructureReview). */
interface DReview { id: number; structure_id: number; author_id: number; rating: number; comment: string; hidden: boolean; created_at: string; updated_at: string; }
interface DRequest { id: number; reference: string; kind: RequestKind; parent_id: number; child_id: number | null; to_id: number; step_id: number | null; category: string; message: string; contact: string; wants_new_appointment: boolean; status: RequestStatus; reply: string; history: HistoryEntry[]; created_at: string; updated_at: string; handled_by_id?: number | null; }
interface DConv { id: number; parent_id: number; structure_id: number; child_id: number | null; subject: string; created_at: string; updated_at: string; }
interface DMessage { id: number; conv_id: number; sender_id: number | null; from_family: boolean; kind: 'TEXT' | 'APPOINTMENT' | 'SYSTEM'; body: string; step_id: number | null; read_at: string | null; created_at: string; }
interface DReminder { id: number; child_id: number; step_id: number | null; remind_on: string; channel: 'APP' | 'SMS'; message: string; is_read: boolean; created_at: string; }
interface DContent extends Omit<Content, 'category_label' | 'status_label' | 'validated_by_name'> { validated_by_id: number | null; }
interface DReferral { id: number; reference: string; child_id: number; from_id: number; to_id: number; reason: string; status: ReferralStatus; consent_recorded: boolean; created_by_id: number; created_at: string; received_at: string | null; confirmed_at: string | null; closed_at: string | null; }
interface DTask extends Omit<CommunityTask, 'status_label' | 'kind_label'> { agent_id: number; }
/** Don de voix : en démonstration, le son reste dans IndexedDB (VoiceGiftService), jamais dans localStorage. */
interface DGift extends Omit<VoiceGift, 'status_label' | 'audio'> { user_id: number; }
interface DLog { id: number; user_id: number; action: string; resource: string; object_ref: string; created_at: string; }

interface DCollect {
  people: { id: number; secret: string; language: string; name: string; training: boolean; created_at: string }[];
  sentences: { id: number; cid: number; language: string; text: string; french: string; key: string; created_at: string }[];
  recordings: { id: number; cid: number; sid: number; language: string; audio: string; created_at: string }[];
  reviews: { cid: number; rid?: number; sid?: number; agree: boolean }[];
}
/** Les sons sont gardés dans le navigateur : la démonstration en limite le nombre. */
const DEMO_MAX_RECORDINGS = 30;
const COLLECT_KEYS = Object.keys(PHRASES);

interface State {
  seq: number;
  structures: Structure[];
  users: DUser[];
  tokens: Record<string, number>;
  children: DChild[];
  steps: DStep[];
  reminders: DReminder[];
  contents: DContent[];
  videos?: Video[];
  /** Vidéo d'éveil en fichier déjà ajoutée (une seule fois, même si la démo existait avant elle). */
  fileVideo?: boolean;
  voices?: (VoicePhrase & { language: string })[];
  gifts?: DGift[];
  reviews?: DReview[];
  referrals: DReferral[];
  tasks: DTask[];
  logs: DLog[];
  births: DBirth[];
  requests: DRequest[];
  convs: DConv[];
  messages: DMessage[];
  /** Échecs de connexion par identifiant (en minuscules) : nombre et expiration. */
  failures?: Record<string, { n: number; until: number }>;
  /** Actions déjà appliquées (identifiant client → réponse) : une action rejouée n'a qu'un seul effet. */
  processed?: Record<string, { user_id: number; status: number; body: unknown }>;
  /** « Prêter ma voix » (miroir de core/collect.py). */
  collect?: DCollect;
}

// ------------------------------------------------------------------ libellés
const ROLE_LABEL: Record<Role, string> = {
  PARENT: 'Parent ou tuteur', SANTE: 'Centre de santé', AGENT: 'Agent de santé communautaire',
  PRESCOLAIRE: 'Structure préscolaire', SOCIAL: 'Service social ou de protection', SAGE_FEMME: 'Sage-femme',
  MAIRIE: 'Mairie / état civil', ADMIN: 'Administration',
};
const PRO_ROLES: Role[] = ['SANTE', 'AGENT', 'PRESCOLAIRE', 'SOCIAL', 'SAGE_FEMME', 'MAIRIE'];
const STEP_STATUS: Record<StepStatus, string> = {
  DONE: 'Fait', UPCOMING: 'À venir', CONFIRMED: 'Présence confirmée', TO_PLAN: 'À planifier', LATER: 'Plus tard',
  POSTPONED: 'Report demandé', NOT_DONE: 'Non effectué', CANCELLED: 'Annulé',
};
const CATEGORY: Record<Category, string> = {
  PROFIL: 'Profil', CONSULTATION: 'Consultation', VACCINATION: 'Vaccination', NUTRITION: 'Nutrition', EVEIL: 'Éveil',
  ORIENTATION: 'Orientation', PRESCOLAIRE: 'Préscolaire', PRENATAL: 'Suivi de grossesse', NAISSANCE: 'Naissance',
  ETAT_CIVIL: 'État civil', SOCIAL: 'Services sociaux',
};
const BIRTH_STATUS: Record<BirthStatusCode, string> = {
  REGISTERED: 'Naissance enregistrée dans NUNYA KIDS', SENT: 'Demande transmise à la mairie', RECEIVED: 'Dossier reçu par la mairie',
  INCOMPLETE: 'Informations à compléter', PROCESSING: 'En cours de traitement', CONFIRMED: 'Enregistrement confirmé par la mairie',
  CLOSED: 'Demande clôturée',
};
const REQ_KIND: Record<RequestKind, string> = {
  SOCIAL: "Demande d'accompagnement", PROTECTION: "Demande d'orientation (protection)", INSCRIPTION: "Demande d'inscription",
  REGULARISATION: 'Événement à régulariser', SUIVI: 'Demande de suivi par une sage-femme',
};
const REQ_STATUS: Record<RequestStatus, string> = {
  NEW: 'Nouvelle demande', RECEIVED: 'Reçue par le service', IN_PROGRESS: 'En cours de traitement', RESOLVED: 'Traitée', CLOSED: 'Clôturée',
};
const MESSAGING_KINDS = ['MATERNITE', 'SANTE', 'SOCIAL', 'MAIRIE', 'PRESCOLAIRE', 'CRECHE', 'NUTRITION', 'EVEIL'];
const BIRTH_TRANSITIONS: Record<string, [BirthStatusCode[], BirthStatusCode]> = {
  accept: [['SENT', 'RECEIVED'], 'PROCESSING'], receive: [['SENT'], 'RECEIVED'], request_info: [['SENT', 'RECEIVED', 'PROCESSING'], 'INCOMPLETE'],
  process: [['SENT', 'RECEIVED', 'INCOMPLETE'], 'PROCESSING'], confirm: [['RECEIVED', 'PROCESSING'], 'CONFIRMED'], close: [['CONFIRMED'], 'CLOSED'],
};
const REQUEST_TRANSITIONS: Record<string, [RequestStatus[], RequestStatus]> = {
  receive: [['NEW'], 'RECEIVED'], progress: [['NEW', 'RECEIVED'], 'IN_PROGRESS'], resolve: [['NEW', 'RECEIVED', 'IN_PROGRESS'], 'RESOLVED'],
  close: [['RESOLVED'], 'CLOSED'],
};
const REQUEST_TARGETS: Record<string, string[]> = { SOCIAL: ['SOCIAL'], PROTECTION: ['SOCIAL'], INSCRIPTION: ['PRESCOLAIRE', 'CRECHE'], SUIVI: ['MATERNITE'] };
const OPEN_REQUESTS: RequestStatus[] = ['NEW', 'RECEIVED', 'IN_PROGRESS'];
const FACILITY_LABEL: Record<string, string> = { CMS: 'Centre médico-social (CMS)', HOPITAL: 'Hôpital', CLINIQUE: 'Clinique privée' };
/** Pays, commune ou quartier (miroir de serializers.clean_place) : texte court, sans adresse précise. */
const cleanPlace = (v: unknown) => String(v ?? '').split(/\s+/).filter(Boolean).join(' ').slice(0, 80);
const PLACE_OK = /^[\p{L}\p{N}_' ().,·-]+$/u;
const VIDEO_FILE = /^(https:\/\/[^\s?#]+|\/[^\s?#]+)\.(mp4|webm|m4v)$/i;
/** Numéro de téléphone, adresse e-mail : jamais dans un avis public (miroir de serializers.PERSONAL_DATA). */
const PERSONAL_DATA = /(?:\+?\d[\d .-]{6,}\d)|(?:[\w.+-]+@[\w-]+\.[\w.]+)/;
const BUSY_STATUSES: StepStatus[] = ['UPCOMING', 'CONFIRMED', 'POSTPONED'];
const hm = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const REF_STATUS: Record<ReferralStatus, string> = {
  CREATED: 'Créée', RECEIVED: 'Reçue', CONFIRMED: 'Prise en charge confirmée', CLOSED: 'Clôturée',
};
const CONTENT_CAT: Record<string, string> = {
  NUTRITION: 'Nutrition', EVEIL: 'Éveil', HYGIENE: 'Hygiène', PROTECTION: 'Protection', SERVICES: 'Services disponibles',
};
const TASK_STATUS = { TODO: 'À faire', PLANNED: 'Planifiée', DONE: 'Terminée' } as const;
const TASK_KIND: Record<string, string> = { RAPPEL: 'Rappel à relayer', VISITE: 'Visite', AUDIO: 'Conseil audio', AIDE: 'Aide' };
const KIND_LABEL: Record<string, string> = {
  SANTE: 'Centre de santé', EVEIL: "Service d'éveil", PRESCOLAIRE: 'Préscolaire', SOCIAL: 'Service social',
  NUTRITION: 'Nutrition', COMMUNAUTAIRE: 'Relais communautaire', MATERNITE: 'Maternité / sages-femmes',
  MAIRIE: 'Mairie / état civil', CRECHE: 'Crèche',
};

export const JOURNEY_TEMPLATE: JourneyPhase[] = [
  { n: 1, title: 'Grossesse', desc: 'Suivi et informations utiles aux futurs parents', period: 'Avant la naissance', actors: 'Parents · centre de santé', min: -9, max: 0 },
  { n: 2, title: 'Naissance et premiers jours', desc: 'Rendez-vous et conseils selon le calendrier officiel', period: '0 – 1 mois', actors: 'Parents · centre de santé', min: 0, max: 1 },
  { n: 3, title: 'Première et deuxième années', desc: 'Consultations, vaccinations selon le calendrier officiel, nutrition, éveil', period: '1 mois – 2 ans', actors: 'Parents · santé · agents communautaires', min: 1, max: 24 },
  { n: 4, title: 'Éveil et stimulation', desc: "Activités d'éveil à la maison ou dans une structure", period: '2 – 3 ans', actors: 'Parents · structures préscolaires', min: 24, max: 36 },
  { n: 5, title: 'Préscolaire', desc: 'Orientation et prise en charge confirmée par la structure', period: '3 – 5 ans', actors: 'Parents · préscolaire · services sociaux', min: 36, max: 60 },
  { n: 6, title: "Préparation à l'entrée au primaire", desc: "Inscription à l'école primaire et passage de relais avec la structure préscolaire", period: '5 – 6 ans', actors: 'Parents · préscolaire · école', min: 60, max: 72 },
];

/** Libellés lisibles du journal d'accès (miroir de models.ACCESS_ACTION_LABELS). */
const ACTION_LABEL: Record<string, string> = {
  login: 'Connexion', register: 'Création de compte', list: 'Consultation de liste', view: 'Consultation', create: 'Création',
  update: 'Modification', delete: 'Suppression', validate: 'Validation', transmit: 'Transmission à la mairie', receive: 'Accusé de réception',
  confirm: 'Confirmation', close: 'Clôture', request_info: 'Demande de complément', process: 'Mise en traitement', progress: 'Prise en charge',
  resolve: 'Demande traitée', toggle_active: 'Activation / désactivation', export: 'Export des données', sync: 'Synchronisation hors connexion',
  ussd: 'Simulation USSD', accept: 'Dossier accepté', hide: 'Avis masqué', show: 'Avis rendu visible',
};
const GIFT_LABEL: Record<VoiceGift['status'], string> = { NEW: 'À écouter', KEPT: 'Retenue', REJECTED: 'Écartée' };
const RESOURCE_LABEL: Record<string, string> = {
  session: 'session', account: 'compte', referral: 'orientation', birth: 'dossier de naissance', request: 'demande',
  conversation: 'conversation', appointment: 'rendez-vous', child: 'profil', content: 'contenu', user: 'utilisateur',
  structure: 'structure', sync: 'actions hors connexion', ussd: 'service USSD', voice: 'voix en langue locale', collect: 'collecte des voix',
  patient: 'patientes suivies', move: 'déménagement', review: 'avis sur un établissement',
};
const USSD_MENU = '[DÉMO] NUNYA KIDS\n1. Mon prochain rendez-vous\n2. Acte de naissance\n3. Être rappelé par un agent communautaire\n0. Quitter';

// ------------------------------------------------------------------ dates
const pad = (n: number) => String(n).padStart(2, '0');
const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const todayDate = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
const today = () => iso(todayDate());
const addDays = (d: string | Date, n: number) => { const x = typeof d === 'string' ? new Date(d + 'T00:00:00') : new Date(d); x.setDate(x.getDate() + n); return iso(x); };
const nowIso = () => new Date().toISOString();
const daysAgoIso = (n: number) => new Date(Date.now() - n * 86400000).toISOString();
const monthsAgo = (n: number) => { const d = todayDate(); d.setDate(Math.min(d.getDate(), 28)); d.setMonth(d.getMonth() - n); return iso(d); };
const addYears = (s: string, y: number) => { const d = new Date(s + 'T00:00:00'); d.setFullYear(d.getFullYear() + y); return iso(d); };
const daysBetween = (a: string, b: string) => Math.round((new Date(b + 'T00:00:00').getTime() - new Date(a + 'T00:00:00').getTime()) / 86400000);
/** Évite les dimanches (miroir de services.jour_ouvre) : date passée → samedi, date à venir → lundi. */
const jourOuvre = (d: string | null): string | null => {
  if (!d) return d;
  if (new Date(d + 'T00:00:00').getDay() !== 0) return d;
  return addDays(d, d < today() ? -1 : 1);
};
const W = (d: string) => jourOuvre(d)!;
/** Horodatage d'un événement passé, à heure de bureau. */
const atIso = (d: string, hour = 10, minute = 0) => new Date(`${d}T${pad(hour)}:${pad(minute)}:00`).toISOString();

function ageMonths(c: DChild): number {
  if (c.stage === 'GROSSESSE' || !c.birth_date) return 0;
  const b = new Date(c.birth_date + 'T00:00:00'); const t = todayDate();
  let m = (t.getFullYear() - b.getFullYear()) * 12 + (t.getMonth() - b.getMonth());
  if (t.getDate() < b.getDate()) m--;
  return Math.max(m, 0);
}
/** Mois de grossesse estimé à partir de la date prévue déclarée (pas une donnée médicale). */
function pregnancyMonth(c: DChild): number | null {
  if (c.stage !== 'GROSSESSE' || !c.expected_date) return null;
  const left = daysBetween(today(), c.expected_date);
  return Math.max(1, Math.min(9, 9 - Math.floor(left / 30.44)));
}
function ageLabel(c: DChild): string {
  if (c.stage === 'GROSSESSE') {
    const m = pregnancyMonth(c);
    return m ? `${m}${m === 1 ? 'er' : 'e'} mois de grossesse` : 'Grossesse';
  }
  if (!c.birth_date) return 'Âge non renseigné';
  const days = daysBetween(c.birth_date, today());
  if (days < 31) return `${days} jour${days > 1 ? 's' : ''}`;
  const m = ageMonths(c);
  if (m < 24) return `${m} mois`;
  const y = Math.floor(m / 12);
  return y === 1 ? '1 an' : `${y} ans`;
}
const publicLabel = (c: DChild) => (c.stage === 'GROSSESSE' ? `Grossesse n° ${c.code}` : `Enfant n° ${c.code}`);
const displayName = (c: DChild) => c.first_name || (c.stage === 'GROSSESSE' ? 'Bébé à naître' : 'Mon enfant');
const needsRegularization = (x: DStep) => !!x.date && x.date < today() && (x.status === 'UPCOMING' || x.status === 'CONFIRMED');
/** « 9:30 » ou « 09:30 » → « 09:30:00 » (format renvoyé par Django). */
const normTime = (v: unknown): string | null => {
  const m = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(String(v ?? '').trim());
  return m ? `${m[1].padStart(2, '0')}:${m[2]}:00` : null;
};
/** Table de Damm (miroir de models.check_digit) : le dernier chiffre du numéro de profil détecte les erreurs de saisie. */
const DAMM = ['0317598642', '7092154863', '4206871359', '1750983426', '6123045978', '3674209581', '5869720134', '8945362017', '9438617205', '2581436790'];
const checkDigit = (digits: string) => [...digits].reduce((c, d) => DAMM[Number(c)][Number(d)], '0');
const BIRTH_DATE_TOLERANCE_DAYS = 7;
/** Miroir de AdminMetadataMixin : l'administration ne reçoit que des métadonnées, jamais les informations des familles. */
const ADMIN_FIELDS = new Set(['id', 'reference', 'kind', 'kind_label', 'from_structure', 'to_structure', 'health_structure', 'mairie', 'status', 'status_label',
  'consent_recorded', 'wants_new_appointment', 'history', 'created_at', 'updated_at', 'received_at', 'confirmed_at', 'closed_at']);
const forViewer = <T extends object>(u: DUser, data: T): T => {
  if (u.role !== 'ADMIN') return data;
  return Object.fromEntries(Object.entries(data).map(([k, v]) => [k, !ADMIN_FIELDS.has(k) ? null
    : k === 'history' ? (v as HistoryEntry[]).map((h) => ({ status: h.status, at: h.at })) : v])) as T;
};
const PRO_LOCKED = 'Ce rendez-vous a été fixé par un professionnel : contactez la structure pour le modifier.';
/** Erreur métier (équivalent des ValueError Python) convertie en 400. */
class Rule extends Error {}

// ------------------------------------------------------------------ base
export class DemoDb {
  private s: State;

  constructor() {
    this.s = this.load() ?? this.seed();
  }

  // ---------- persistance
  private load(): State | null {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? (JSON.parse(raw) as State) : null;
    } catch {
      return null;
    }
  }
  private save() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(this.s)); } catch { /* mémoire seule */ }
  }
  reset() {
    this.s = this.seed();
    this.save();
  }
  private id() { return ++this.s.seq; }

  // ---------- jeu de données (miroir de seed_demo.py)
  private seed(): State {
    const s: State = { seq: 0, structures: [], users: [], tokens: {}, children: [], steps: [], reminders: [], contents: [], referrals: [], tasks: [], logs: [], births: [], requests: [], convs: [], messages: [] };
    this.s = s;
    const st = (name: string, kind: string, area: string, address_hint = '', dir: Partial<Structure> = {}): Structure => {
      const x: Structure = { id: this.id(), name, kind, kind_label: KIND_LABEL[kind], area, address_hint, commune: '', country: 'Togo', facility: '', facility_label: '', in_directory: false, age_range: '', services: '', conditions: '', hours: '', ...dir };
      if (x.facility) x.facility_label = FACILITY_LABEL[x.facility];
      s.structures.push(x); return x;
    };
    const cs = st('Centre de santé du quartier (démo)', 'SANTE', 'Quartier A', 'Près du marché, ouvert du lundi au samedi (démo)');
    const eveil = st("Centre d'éveil de Tokoin (démo)", 'PRESCOLAIRE', 'Tokoin', "Rue de l'école, accueil le matin (démo)", {
      in_directory: true, age_range: '3 à 5 ans', services: "Jardin d'enfants, éveil musical, lecture partagée",
      conditions: "Inscription d'octobre à décembre ; carnet de santé à présenter", hours: '7 h 30 – 12 h 30',
    });
    const social = st('Service social (démo)', 'SOCIAL', 'Quartier B', 'Bâtiment de la mairie, 1er étage (démo)');
    const nutri = st('Service de nutrition (démo)', 'NUTRITION', 'Quartier A', "Dans l'enceinte du centre de santé (démo)");
    const relais = st('Relais communautaire Quartier A (démo)', 'COMMUNAUTAIRE', 'Quartier A');
    const maternite = st('Maternité du centre de santé (démo)', 'MATERNITE', 'Quartier A', 'Bâtiment B du centre de santé, consultations le matin (démo)');
    const mairieSt = st('Mairie de Lomé · état civil (démo)', 'MAIRIE', 'Centre-ville', "Service de l'état civil, rez-de-chaussée (démo)");
    const petitsPas = st('Crèche Les Petits Pas (démo)', 'CRECHE', 'Bè', 'Près de la place du marché de Bè (démo)', {
      in_directory: true, age_range: '6 mois à 3 ans', services: "Accueil de jour, repas, sieste, jeux d'éveil",
      conditions: 'Places limitées ; entretien avec la famille', hours: '7 h – 17 h 30',
    });
    const soleil = st("Jardin d'enfants Soleil (démo)", 'PRESCOLAIRE', 'Adidogomé', 'Route de Kpalimé, après la pharmacie (démo)', {
      in_directory: true, age_range: '3 à 5 ans', services: 'Préscolaire, activités artistiques, cour de jeux',
      conditions: "Inscription toute l'année selon les places", hours: '7 h 30 – 16 h',
    });
    const tokoin = st('Crèche communautaire de Tokoin (démo)', 'CRECHE', 'Tokoin', "Derrière l'école primaire publique (démo)", {
      in_directory: true, age_range: '1 à 3 ans', services: 'Accueil le matin, éveil, repas',
      conditions: 'Priorité aux familles du quartier', hours: '7 h – 13 h',
    });
    // Localisation fictive : communes de démonstration (le vrai référentiel viendra des autorités).
    const [A, B, C] = ['Commune A (démo)', 'Commune B (démo)', 'Commune C (démo)'];
    for (const [x, commune, facility] of [[cs, A, 'CMS'], [eveil, B, ''], [social, A, ''], [nutri, A, ''], [relais, A, ''], [maternite, A, 'CMS'],
      [mairieSt, B, ''], [petitsPas, C, ''], [soleil, C, ''], [tokoin, B, '']] as [Structure, string, Structure['facility']][]) {
      Object.assign(x, { commune, facility, facility_label: facility ? FACILITY_LABEL[facility] : '' });
    }
    // Établissements où exercent des sages-femmes : CMS, hôpital, cliniques privées (tous fictifs)
    for (const [name, area, commune, facility, hint, hours] of [
      ['Maternité du CMS de Tokoin (démo)', 'Tokoin', B, 'CMS', 'Près du rond-point, consultations prénatales le matin (démo)', '7 h – 15 h'],
      ['Hôpital de district · maternité (démo)', 'Centre-ville', B, 'HOPITAL', "Bâtiment de la maternité, entrée principale (démo)", 'Consultations du lundi au vendredi'],
      ['Clinique privée Espoir (démo)', 'Bè', C, 'CLINIQUE', 'Rue de la plage, à côté de la pharmacie (démo)', '8 h – 18 h'],
      ['Clinique privée La Source (démo)', 'Quartier B', A, 'CLINIQUE', 'Derrière le marché du quartier (démo)', '8 h – 17 h'],
    ] as [string, string, string, Structure['facility'], string, string][]) {
      st(name, 'MATERNITE', area, hint, { commune, facility, hours });
    }
    // Ville → quartier → commune : toutes ces structures fictives sont à Lomé, sauf une à Kara (pour le filtre par ville).
    s.structures.forEach((x) => (x.ville = 'Lomé'));
    st('Maternité du CMS de Kara (démo)', 'MATERNITE', 'Tomdè', 'Près du marché, consultations prénatales le matin (démo)',
      { ville: 'Kara', commune: 'Commune D (démo)', facility: 'CMS', hours: '7 h – 15 h' });

    const mk = (username: string, role: Role, display_name: string, structure: Structure | null = null, extra: Partial<DUser> = {}): DUser => {
      const u: DUser = { id: this.id(), username, role, display_name, structure_id: structure?.id ?? null, phone: '', preferred_language: 'FR', sms_reminders: false, last_login: null, is_active: true, password: PASSWORD, ...extra };
      s.users.push(u); return u;
    };
    const akouvi = mk('akouvi', 'PARENT', 'Akouvi', null, { phone: '+228 90 00 00 00', sms_reminders: true, preferred_language: 'EWE' });
    const sante = mk('sante', 'SANTE', 'Centre de santé (démo)', cs);
    const agent = mk('agent', 'AGENT', 'Agent A (démo)', relais);
    const presco = mk('prescolaire', 'PRESCOLAIRE', "Structure d'éveil (démo)", eveil);
    const soc = mk('social', 'SOCIAL', 'Service social (démo)', social);
    const nutriUser = mk('nutrition', 'SANTE', 'Service de nutrition (démo)', nutri);
    const sagefemme = mk('sagefemme', 'SAGE_FEMME', 'Marie Mensah, sage-femme (démo)', maternite);
    const mairie = mk('mairie', 'MAIRIE', 'M. Koffi, état civil (démo)', mairieSt);
    mk('creche', 'PRESCOLAIRE', 'Crèche Les Petits Pas (démo)', petitsPas);
    const efua = mk('efua', 'PARENT', 'Efua', null, { phone: '+228 91 00 00 00' });
    const kafui = mk('kafui', 'PARENT', 'Kafui', null, { phone: '+228 92 00 00 00', sms_reminders: true, preferred_language: 'KBP' });
    const admin = mk('admin', 'ADMIN', 'Administration (démo)');
    const others = [1, 2, 3, 4, 5, 6].map((i) => mk(`parent${i}`, 'PARENT', `Parent ${i} (démo)`));

    const t = today();
    const newChild = (p: Partial<DChild> & { parent_id: number; code: string }): DChild => {
      const c: DChild = { id: this.id(), stage: 'NE', first_name: '', birth_date: null, expected_date: null, consent_sharing: true, consent_date: nowIso(), created_at: nowIso(), ...p };
      s.children.push(c); return c;
    };
    const amaBirth = monthsAgo(14);
    const amaCreated = W(addDays(amaBirth, 1));
    const ama = newChild({ parent_id: akouvi.id, code: '014', first_name: 'Ama', birth_date: amaBirth, created_at: atIso(amaCreated), consent_date: atIso(amaCreated) });
    const step = (c: DChild, p: Partial<DStep>): DStep => {
      const x: DStep = { id: this.id(), child_id: c.id, title: '', category: 'PROFIL', status: 'TO_PLAN', date: null, time: null, priority: 'NORMALE', structure_id: null, place: '', note: '', confirmed_by_professional: false, created_by_id: null, referral_id: null, created_at: nowIso(), ...p };
      s.steps.push(x); return x;
    };
    step(ama, { title: 'Profil créé', category: 'PROFIL', status: 'DONE', date: amaCreated, note: 'Profil minimal, consentement enregistré' });
    step(ama, { title: 'Consultation de suivi', category: 'CONSULTATION', status: 'DONE', date: W(addDays(t, -31)), place: cs.name, note: 'Confirmée par le professionnel', confirmed_by_professional: true, created_by_id: sante.id });
    step(ama, { title: "Activité d'éveil à la maison", category: 'EVEIL', status: 'TO_PLAN', note: 'Suggérée dans la bibliothèque de conseils' });
    step(ama, { title: 'Entrée au préscolaire', category: 'PRESCOLAIRE', status: 'LATER', date: W(addYears(ama.birth_date!, 3)), note: 'Étape à anticiper avec la famille' });
    step(ama, { title: "Préparer l'entrée au primaire", category: 'PRESCOLAIRE', status: 'LATER', date: W(addYears(ama.birth_date!, 5)), note: "Inscription à l'école primaire, vers 6 ans" });
    const vacc = step(ama, { title: 'Vaccination selon le calendrier officiel', category: 'VACCINATION', status: 'UPCOMING', date: W(addDays(t, 6)), time: '08:30:00', priority: 'HAUTE', structure_id: cs.id, place: cs.name, note: 'Rappel la veille', confirmed_by_professional: true, created_by_id: sante.id });
    this.scheduleReminder(vacc, 'SMS');
    s.reminders.push({ id: this.id(), child_id: ama.id, step_id: null, remind_on: addDays(t, -1), channel: 'APP', message: "Nouveau conseil disponible dans NUNYA KIDS : jeux d'éveil.", is_read: false, created_at: nowIso() });

    const codes = ['003', '007', '009', '016', '018', '021'];
    const months = [62, 26, 38, 50, 13, 8];
    const names = ['Komi', 'Abla', 'Edem', 'Sena', 'Mawuli', 'Afi'];
    const kids: Record<string, DChild> = { '014': ama };
    codes.forEach((code, i) => {
      const created = W(addDays(t, -(40 + 5 * Number(code))));
      const c = newChild({ parent_id: others[i].id, code, first_name: names[i], birth_date: monthsAgo(months[i]), created_at: atIso(created), consent_date: atIso(created) });
      this.buildDefaultJourney(c);
      s.steps.filter((x) => x.child_id === c.id && x.title === 'Profil créé').forEach((x) => (x.date = created));
      kids[code] = c;
    });

    const plan: [string, Structure, string, number, ReferralStatus][] = [
      ['003', social, 'Accompagnement de la famille dans ses démarches.', 18, 'CONFIRMED'],
      ['016', eveil, "Inscription à une activité d'éveil recommandée.", 12, 'CONFIRMED'],
      ['007', social, 'Appui aux démarches familiales.', 16, 'CONFIRMED'],
      ['021', nutri, 'Conseils nutritionnels proposés à la famille.', 11, 'CONFIRMED'],
      ['009', eveil, "Préparation à l'entrée au préscolaire.", 8, 'CREATED'],
      ['014', eveil, "Activité d'éveil recommandée.", 6, 'RECEIVED'],
      ['018', social, 'Appui aux démarches familiales.', 5, 'RECEIVED'],
    ];
    plan.forEach(([code, to, reason, days, status], i) => {
      const r = this.createReferral(kids[code], cs, to, reason, sante);
      r.reference = `ORI-${String(9 + i).padStart(3, '0')}`;
      r.created_at = daysAgoIso(days);
      r.status = status;
      if (status !== 'CREATED') r.received_at = daysAgoIso(days - 1);
      const rs = s.steps.find((x) => x.referral_id === r.id)!;
      if (status === 'CONFIRMED') {
        r.confirmed_at = daysAgoIso(days - 3);
        Object.assign(rs, { status: 'DONE', date: W(addDays(t, -(days - 3))), note: 'Prise en charge confirmée par le service destinataire' });
      }
      if (code === '014') Object.assign(rs, { date: W(addDays(t, 9)), note: 'Fiche reçue par le service · prise en charge à confirmer' });
    });

    for (const [code, cat] of [['018', 'CONSULTATION'], ['021', 'VACCINATION']] as [string, Category][]) {
      const x = s.steps.find((y) => y.child_id === kids[code].id && y.category === cat)!;
      Object.assign(x, { status: 'UPCOMING', date: W(t), place: cs.name, confirmed_by_professional: true, created_by_id: sante.id });
    }

    const tasks: [string, string, string, string, DTask['status']][] = [
      ['F-021', 'Rappeler le rendez-vous de suivi', 'Quartier A (démo)', 'RAPPEL', 'TODO'],
      ['F-009', "Visite d'accompagnement", 'Quartier B (démo)', 'VISITE', 'PLANNED'],
      ['F-014', 'Faire écouter un conseil audio', 'Quartier A (démo)', 'AUDIO', 'DONE'],
      ['F-007', "Aider à retrouver le centre d'éveil", 'Quartier C (démo)', 'AIDE', 'TODO'],
      ['F-018', 'Relayer le rappel de consultation (famille sans smartphone)', 'Quartier A (démo)', 'RAPPEL', 'TODO'],
      ['F-003', 'Visite de suivi après orientation', 'Quartier B (démo)', 'VISITE', 'TODO'],
    ];
    for (const [family_label, task, place, kind, status] of tasks) {
      s.tasks.push({ id: this.id(), agent_id: agent.id, family_label, task, place, kind, due_date: W(t), status });
    }

    for (const c of DEMO_CONTENTS) {
      s.contents.push({ ...c, id: this.id(), is_demo: true, validated_by_id: c.status === 'VALIDATED' ? admin.id : null, validated_at: c.status === 'VALIDATED' ? nowIso() : null, updated_at: nowIso() });
    }

    // ---- Akouvi : un rendez-vous passé non confirmé, à régulariser (ton bienveillant)
    step(ama, { title: 'Séance conseil nutrition', category: 'NUTRITION', status: 'UPCOMING', date: W(addDays(t, -3)), time: '09:30:00', place: nutri.name, structure_id: nutri.id, note: 'Fixée par le service de nutrition', confirmed_by_professional: true, created_by_id: nutriUser.id });
    // Naissance d'Ama déjà enregistrée à la mairie (dossier clôturé)
    // Dossier clôturé dans les semaines qui ont suivi la naissance (pas aujourd'hui)
    const recAma: DBirth = { id: this.id(), reference: 'NAI-001', child_id: ama.id, health_id: cs.id, mairie_id: mairieSt.id, birth_date: ama.birth_date!, birth_place: cs.name, parent_name: 'Akouvi', status: 'CLOSED', missing_info: '', history: [], created_by_id: sante.id, handled_by_id: mairie.id, created_at: atIso(W(addDays(amaBirth, 1)), 9), updated_at: atIso(W(addDays(amaBirth, 19)), 10) };
    for (const [code, note, days] of [['REGISTERED', 'Fiche créée par le centre de santé', 1], ['SENT', `Transmise à ${mairieSt.name}`, 2], ['RECEIVED', '', 6], ['CONFIRMED', 'Enregistrement confirmé', 15], ['CLOSED', '', 19]] as [string, string, number][]) {
      this.addHistory(recAma, code, code === 'REGISTERED' || code === 'SENT' ? sante : mairie, note);
      recAma.history[recAma.history.length - 1].at = atIso(W(addDays(amaBirth, days)), 9 + (days % 6));
    }
    recAma.updated_at = atIso(W(addDays(amaBirth, 19)), 10);
    s.births.push(recAma);

    // ---- Efua : enceinte (7e mois déclaré), suivie par la sage-femme
    const efuaDeclared = W(addDays(t, -120));
    const efuaG = newChild({ parent_id: efua.id, code: '025', stage: 'GROSSESSE', expected_date: addDays(t, 75), created_at: atIso(efuaDeclared), consent_date: atIso(efuaDeclared),
      commune: A, quartier: 'Quartier A', followed_id: maternite.id, midwife_id: sagefemme.id, midwife_since: atIso(W(addDays(efuaDeclared, 3))) });
    this.buildDefaultJourney(efuaG, efua.id);
    s.steps.find((x) => x.child_id === efuaG.id && x.title === 'Grossesse déclarée')!.date = efuaDeclared;
    step(efuaG, { title: 'Consultation prénatale', category: 'PRENATAL', status: 'DONE', date: W(addDays(t, -28)), time: '10:00:00', place: maternite.name, structure_id: maternite.id, note: 'Confirmée par la sage-femme', confirmed_by_professional: true, created_by_id: sagefemme.id });
    const conv: DConv = { id: this.id(), parent_id: efua.id, structure_id: maternite.id, child_id: efuaG.id, subject: 'Prochaine consultation', created_at: daysAgoIso(2), updated_at: new Date(Date.now() - 3 * 3600000).toISOString() };
    s.convs.push(conv);
    const msg = (sender: DUser, fromFamily: boolean, body: string, at: string, read: string | null) =>
      s.messages.push({ id: this.id(), conv_id: conv.id, sender_id: sender.id, from_family: fromFamily, kind: 'TEXT', body, step_id: null, read_at: read, created_at: at });
    msg(efua, true, 'Bonjour, je suis au 7e mois. Quand dois-je revenir pour ma consultation ?', daysAgoIso(2), daysAgoIso(2));
    msg(sagefemme, false, 'Bonjour Efua, je regarde les disponibilités et je vous propose un rendez-vous ici très vite.', new Date(Date.now() - 44 * 3600000).toISOString(), daysAgoIso(1));
    msg(efua, true, 'Merci. Je suis disponible le matin. Que dois-je apporter ?', new Date(Date.now() - 3 * 3600000).toISOString(), null);

    // ---- Kafui : nouveau-né (20 jours), dossier de naissance en attente d'informations à la mairie
    const kossiBirth = addDays(t, -20);
    const kossiDeclared = W(addDays(kossiBirth, -200));
    const kossi = newChild({ parent_id: kafui.id, code: '022', stage: 'GROSSESSE', expected_date: kossiBirth, created_at: atIso(kossiDeclared), consent_date: atIso(kossiDeclared) });
    this.buildDefaultJourney(kossi, kafui.id);
    s.steps.find((x) => x.child_id === kossi.id && x.title === 'Grossesse déclarée')!.date = kossiDeclared;
    const rec = this.recordBirth(kossi, kossiBirth, 'Kossi', cs.name, sante, mairieSt);
    this.advanceBirth(rec, 'receive', mairie);
    this.advanceBirth(rec, 'request_info', mairie, "Merci de présenter la pièce d'identité d'un parent au service de l'état civil (démonstration).");
    // Dossier déclaré le lendemain de la naissance, puis traité par la mairie les jours suivants
    const offsets: Record<string, [number, number]> = { REGISTERED: [1, 9], SENT: [1, 10], RECEIVED: [3, 11], INCOMPLETE: [5, 15] };
    rec.history.forEach((h) => { const o = offsets[h.status]; if (o) h.at = atIso(W(addDays(kossiBirth, o[0])), o[1]); });
    rec.created_at = atIso(W(addDays(kossiBirth, 1)), 9);
    rec.updated_at = atIso(W(addDays(kossiBirth, 5)), 15);

    // ---- Demandes de familles
    const r1 = this.createRequest({ parent: others[2], to: social, kind: 'SOCIAL', category: 'Difficultés administratives', child: kids['009'], message: "Besoin d'aide pour constituer un dossier.", contact: 'Rappeler le matin' });
    this.advanceRequest(r1, 'progress', soc, 'Nous vous recevons jeudi matin au service social (démo).');
    this.createRequest({ parent: others[3], to: soleil, kind: 'INSCRIPTION', category: 'Inscription en petite section', child: kids['016'], message: 'Enfant de 4 ans, la famille habite Adidogomé.' });
    this.createRequest({ parent: others[4], to: petitsPas, kind: 'INSCRIPTION', category: 'Accueil en crèche', child: kids['018'], message: 'Accueil souhaité le matin.' });
    // Demande de suivi en attente : la sage-femme l'accepte pendant la démonstration
    const mawu = newChild({ parent_id: others[0].id, code: '027', stage: 'GROSSESSE', expected_date: addDays(t, 150), commune: A, quartier: 'Quartier B' });
    this.buildDefaultJourney(mawu, others[0].id);
    this.createRequest({ parent: others[0], to: maternite, kind: 'SUIVI', category: 'Suivi de grossesse', child: mawu, message: 'Je souhaite être suivie près de chez moi, de préférence le matin.' });
    // Naissance transmise à la mairie, pas encore acceptée : la mairie ne voit qu'une demande minimale
    // (référence, centre de santé) ; un agent l'accepte pendant la démonstration.
    const yawo = newChild({ parent_id: others[1].id, code: '030', stage: 'GROSSESSE', expected_date: addDays(t, -3), commune: A, quartier: 'Quartier A' });
    this.buildDefaultJourney(yawo, others[1].id);
    this.recordBirth(yawo, addDays(t, -3), 'Yawo', cs.name, sante, mairieSt);
    s.children.filter((c) => c.commune).forEach((c) => (c.ville = 'Lomé'));
    s.children.filter((c) => c.birth_commune).forEach((c) => (c.birth_ville = 'Lomé'));
    // Notes et avis de familles sur les établissements de santé (tous fictifs, rédigés pour la démonstration)
    const byName = (n: string) => s.structures.find((x) => x.name === n)!;
    s.reviews = ([
      [others[2], maternite, 5, "Accueil chaleureux, les consultations commencent à l'heure (avis fictif)."],
      [others[3], maternite, 4, "Sages-femmes à l'écoute ; il faut venir tôt le matin (avis fictif)."],
      [others[4], byName('Hôpital de district · maternité (démo)'), 3, 'Personnel accueillant mais longue attente (avis fictif).'],
      [others[5], byName('Clinique privée Espoir (démo)'), 4, ''],
    ] as [DUser, Structure, number, string][]).map(([a, x, rating, comment]) => ({ id: this.id(), structure_id: x.id, author_id: a.id, rating, comment, hidden: false, created_at: nowIso(), updated_at: nowIso() }));

    this.log(sante, 'list', 'referral');
    this.log(presco, 'view', 'referral', 'ORI-014');
    this.log(soc, 'list', 'referral');
    this.log(akouvi, 'login', 'session');
    // Journal réaliste : accès étalés sur les 7 derniers jours, aux heures de bureau (le plus récent en premier)
    const n = s.logs.length;
    s.logs.slice().reverse().forEach((l, i) => { l.created_at = atIso(W(addDays(t, -(7 - Math.floor((i * 7) / Math.max(n, 1))))), 8 + ((i * 3) % 9), (i * 17) % 60); });
    s.logs.sort((a, b) => b.created_at.localeCompare(a.created_at));
    akouvi.last_login = s.logs.find((l) => l.user_id === akouvi.id)?.created_at ?? null;
    return s;
  }

  // ---------- logique métier (miroir de services.py)
  private log(u: DUser, action: string, resource: string, ref = '') {
    this.s.logs.unshift({ id: this.id(), user_id: u.id, action, resource, object_ref: ref, created_at: nowIso() });
    this.s.logs = this.s.logs.slice(0, 300);
  }

  private newStep(c: DChild, p: Partial<DStep>): DStep {
    const x: DStep = { id: this.id(), child_id: c.id, title: '', category: 'PROFIL', status: 'TO_PLAN', date: null, time: null, priority: 'NORMALE', structure_id: null, place: '', note: '', confirmed_by_professional: false, created_by_id: null, referral_id: null, created_at: nowIso(), ...p };
    this.s.steps.push(x);
    return x;
  }

  /** Étapes de départ. Aucune date médicale n'est inventée : les rendez-vous restent « à planifier »
   *  jusqu'à ce qu'un professionnel les fixe. Grossesse : rendez-vous prénatals fixés par la sage-femme. */
  private buildDefaultJourney(c: DChild, createdBy: number | null = null, afterBirth = false) {
    const t = today();
    const mk = (p: Partial<DStep>) => this.newStep(c, { created_by_id: createdBy, ...p });
    if (c.stage === 'GROSSESSE') {
      mk({ title: 'Grossesse déclarée', category: 'PROFIL', status: 'DONE', date: t, note: 'Profil créé par la maman, consentement enregistré' });
      mk({ title: 'Consultation prénatale', category: 'PRENATAL', note: 'Date fixée par la sage-femme ou le centre de santé' });
      mk({ title: 'Préparation de la naissance', category: 'PRENATAL', note: "Lieu d'accouchement et documents à prévoir, avec la sage-femme" });
      mk({ title: 'Naissance prévue', category: 'NAISSANCE', status: 'LATER', date: c.expected_date, note: 'Date estimée déclarée par la maman' });
      mk({ title: 'Enregistrement de la naissance à la mairie', category: 'ETAT_CIVIL', status: 'LATER', note: 'Préparé avec le centre de santé après la naissance' });
      return;
    }
    const hasBirthStep = afterBirth && this.s.steps.some((x) => x.child_id === c.id && x.category === 'NAISSANCE');
    if (!hasBirthStep) {
      if (afterBirth) mk({ title: 'Naissance', category: 'NAISSANCE', status: 'DONE', date: c.birth_date, note: "Profil de l'enfant relié au suivi de grossesse" });
      else mk({ title: 'Profil créé', category: 'PROFIL', status: 'DONE', date: t, note: 'Profil minimal, consentement enregistré par le parent' });
    }
    mk({ title: 'Consultation de suivi', category: 'CONSULTATION', note: 'Date à fixer avec le centre de santé' });
    mk({ title: 'Vaccination selon le calendrier officiel', category: 'VACCINATION', note: 'Le centre de santé indique la prochaine date' });
    mk({ title: "Activité d'éveil à la maison", category: 'EVEIL', note: 'Idées dans la bibliothèque de conseils' });
    // Étapes d'âge : datées si elles sont à venir, « à planifier » si l'âge est déjà atteint (miroir de services._milestone)
    const milestone = (title: string, years: number, later: string, now: string) => {
      const when = W(addYears(c.birth_date!, years));
      if (when <= t) mk({ title, category: 'PRESCOLAIRE', status: 'TO_PLAN', note: now });
      else mk({ title, category: 'PRESCOLAIRE', status: 'LATER', date: when, note: later });
    };
    milestone('Entrée au préscolaire', 3, 'Étape à anticiper avec la famille', 'À organiser avec une structure préscolaire');
    milestone("Préparer l'entrée au primaire", 5, "Inscription à l'école primaire, vers 6 ans", "Inscription à l'école primaire à préparer avec la famille");
  }

  private scheduleReminder(step: DStep, channel: 'APP' | 'SMS') {
    if (!step.date) return;
    this.s.reminders.push({
      id: this.id(), child_id: step.child_id, step_id: step.id, remind_on: addDays(step.date, -1), channel, is_read: false, created_at: nowIso(),
      message: "Rappel NUNYA KIDS : un rendez-vous est prévu demain. Ouvrez l'application pour les détails.",
    });
  }

  /** Le rendez-vous n'a plus lieu à cette date : un rappel pas encore parti est supprimé, un rappel parti est lu. */
  private closeReminders(stepIds: number[]) {
    const ids = new Set(stepIds);
    const t = today();
    this.s.reminders = this.s.reminders.filter((r) => !(r.step_id && ids.has(r.step_id) && r.remind_on > t));
    this.s.reminders.filter((r) => r.step_id && ids.has(r.step_id)).forEach((r) => (r.is_read = true));
  }

  /** Aligne les rappels d'un rendez-vous sur sa date et son statut (miroir de services.sync_reminders). */
  private syncReminders(x: DStep, create = true) {
    if (!['UPCOMING', 'CONFIRMED'].includes(x.status) || !x.date || x.date <= today()) { this.closeReminders([x.id]); return; }
    const on = addDays(x.date, -1);
    const list = this.s.reminders.filter((r) => r.step_id === x.id);
    list.filter((r) => r.remind_on !== on).forEach((r) => Object.assign(r, { remind_on: on, is_read: false }));
    if (!list.length && create) {
      const c = this.s.children.find((y) => y.id === x.child_id)!;
      this.scheduleReminder(x, this.userById(c.parent_id)?.sms_reminders ? 'SMS' : 'APP');
    }
  }

  /** Après la naissance, les rendez-vous de grossesse restants sont clôturés et leurs rappels arrêtés. */
  private cancelPrenatalSteps(c: DChild) {
    const list = this.stepsOf(c).filter((x) => x.category === 'PRENATAL' && ['TO_PLAN', 'UPCOMING', 'CONFIRMED'].includes(x.status));
    this.closeReminders(list.map((x) => x.id));
    list.forEach((x) => Object.assign(x, { status: 'CANCELLED', note: 'Clôturé à la naissance' }));
  }

  /** Rappel ou notification discrète : jamais de donnée sensible dans le texte. */
  private remind(c: DChild, message: string, stepId: number | null = null) {
    const parent = this.s.users.find((p) => p.id === c.parent_id);
    this.s.reminders.push({ id: this.id(), child_id: c.id, step_id: stepId, remind_on: today(), channel: parent?.sms_reminders ? 'SMS' : 'APP', message, is_read: false, created_at: nowIso() });
  }

  private addHistory(obj: { history: HistoryEntry[]; updated_at?: string }, status: string, u: DUser | null, note = '') {
    obj.history = [...(obj.history ?? []), { status, at: nowIso(), by: u ? u.display_name || u.username : '', note: note.slice(0, 240) }];
    obj.updated_at = nowIso();
  }

  private nextRef(list: { reference: string }[], prefix: string) {
    const max = list.reduce((m, r) => Math.max(m, Number(r.reference.split('-')[1]) || 0), 0);
    return `${prefix}-${String(max + 1).padStart(3, '0')}`;
  }

  private nextReference() { return this.nextRef(this.s.referrals, 'ORI'); }

  private createReferral(child: DChild, from: Structure, to: Structure, reason: string, by: DUser): DReferral {
    const r: DReferral = { id: this.id(), reference: this.nextReference(), child_id: child.id, from_id: from.id, to_id: to.id, reason, status: 'CREATED', consent_recorded: true, created_by_id: by.id, created_at: nowIso(), received_at: null, confirmed_at: null, closed_at: null };
    this.s.referrals.push(r);
    this.newStep(child, { title: `Orientation vers ${to.name}`, category: 'ORIENTATION', status: 'UPCOMING', place: to.name, note: 'Fiche minimale partagée avec votre accord', confirmed_by_professional: true, created_by_id: by.id, referral_id: r.id });
    this.s.reminders.push({ id: this.id(), child_id: child.id, step_id: null, remind_on: today(), channel: 'APP', message: 'Nouvelle orientation disponible dans NUNYA KIDS : consultez où vous rendre.', is_read: false, created_at: nowIso() });
    this.log(by, 'create', 'referral', r.reference);
    return r;
  }

  private stepsOf(c: DChild) { return this.s.steps.filter((x) => x.child_id === c.id); }
  private dropSteps(pred: (x: DStep) => boolean) {
    const gone = new Set(this.s.steps.filter(pred).map((x) => x.id));
    this.s.steps = this.s.steps.filter((x) => !gone.has(x.id));
    this.s.reminders = this.s.reminders.filter((r) => !r.step_id || !gone.has(r.step_id));
  }

  // ----- naissance et état civil
  /** Le centre de santé déclare la naissance : le profil de grossesse devient celui de l'enfant
   *  (même dossier, parcours continu) et une fiche est préparée pour la mairie. */
  private recordBirth(c: DChild, birthDate: string, firstName: string, place: string, u: DUser, mairie: Structure | null, others: string[] = []): DBirth {
    const wasPregnancy = c.stage === 'GROSSESSE';
    if (!wasPregnancy && c.birth_date && Math.abs(daysBetween(c.birth_date, birthDate)) > BIRTH_DATE_TOLERANCE_DAYS) {
      throw new Rule('Cette date de naissance ne correspond pas à ce profil. Vérifiez le numéro avec la famille.');
    }
    if (others.length && !wasPregnancy) throw new Rule('La famille a déjà déclaré cette naissance : enregistrez chaque bébé avec son propre numéro de profil.');
    c.stage = 'NE'; c.birth_date = birthDate;
    c.first_name = c.first_name || firstName; // le prénom déjà choisi par la famille n'est jamais remplacé
    const declaring = this.structure(u.structure_id);
    if (declaring?.commune && !c.birth_commune) {
      // Commune et quartier de naissance reconnus : ceux de la structure qui déclare la naissance
      Object.assign(c, { birth_country: declaring.country || 'Togo', birth_ville: declaring.ville ?? '', birth_commune: declaring.commune, birth_quartier: declaring.area });
    }
    if (wasPregnancy) {
      this.stepsOf(c).filter((x) => x.category === 'NAISSANCE').forEach((x) => Object.assign(x, { title: 'Naissance', status: 'DONE', date: birthDate, note: 'Naissance déclarée par le centre de santé' }));
      this.cancelPrenatalSteps(c);
      this.buildDefaultJourney(c, u.id, true);
    }
    this.dropSteps((x) => x.child_id === c.id && x.category === 'ETAT_CIVIL' && x.status !== 'DONE');
    const parent = this.s.users.find((p) => p.id === c.parent_id)!;
    const rec: DBirth = { id: this.id(), reference: this.nextRef(this.s.births, 'NAI'), child_id: c.id, health_id: u.structure_id!, mairie_id: mairie?.id ?? null, birth_date: birthDate, birth_place: place, parent_name: parent.display_name || parent.username, status: 'REGISTERED', missing_info: '', history: [], created_by_id: u.id, created_at: nowIso(), updated_at: nowIso() };
    this.addHistory(rec, 'REGISTERED', u, 'Fiche créée par le centre de santé');
    this.s.births.push(rec);
    this.newStep(c, { title: 'Enregistrement de la naissance à la mairie', category: 'ETAT_CIVIL', status: 'UPCOMING', note: 'Démarche préparée par le centre de santé', priority: 'HAUTE', confirmed_by_professional: true, created_by_id: u.id, structure_id: mairie?.id ?? null });
    if (mairie) this.transmitBirth(rec, u);
    this.log(u, 'create', 'birth', rec.reference);
    others.forEach((name) => this.recordBirth(this.addTwin(c, name, u), birthDate, name, place, u, mairie));
    return rec;
  }

  private otherBabies(b: any): string[] {
    return Array.isArray(b?.other_babies) ? b.other_babies.slice(0, 3).map((x: unknown) => String(x ?? '').trim().slice(0, 40)) : [];
  }

  /** Jumeaux, triplés : chaque bébé a son profil, son parcours et son dossier d'état civil (miroir de services.add_twin). */
  private addTwin(c: DChild, name: string, u: DUser): DChild {
    const twin: DChild = { ...c, id: this.id(), code: this.newChildCode(), first_name: name, created_at: nowIso() };
    this.s.children.push(twin);
    this.buildDefaultJourney(twin, u.id, true);
    this.newStep(twin, { title: 'Enregistrement de la naissance à la mairie', category: 'ETAT_CIVIL', status: 'TO_PLAN', note: 'À préparer avec le centre de santé (fiche pour la mairie)', created_by_id: u.id });
    return twin;
  }

  /** Arrêt d'un suivi : rendez-vous annulés, plus aucun rappel, aucune raison demandée (miroir de services.close_followup). */
  private closeFollowup(c: DChild) {
    const list = this.stepsOf(c).filter((x) => !x.referral_id && ['TO_PLAN', 'UPCOMING', 'CONFIRMED', 'LATER', 'POSTPONED'].includes(x.status));
    c.closed_steps = Object.fromEntries(list.map((x) => [x.id, [x.status, x.note] as [StepStatus, string]]));
    c.closed_at = nowIso();
    list.forEach((x) => Object.assign(x, { status: 'CANCELLED', note: 'Suivi arrêté par la famille' }));
    const t = today();
    this.s.reminders = this.s.reminders.filter((r) => r.child_id !== c.id || r.remind_on <= t);
    this.s.reminders.filter((r) => r.child_id === c.id).forEach((r) => (r.is_read = true));
  }

  private reopenFollowup(c: DChild) {
    for (const x of this.stepsOf(c)) {
      const before = c.closed_steps?.[x.id];
      if (!before || x.status !== 'CANCELLED') continue;
      [x.status, x.note] = before;
      if (x.confirmed_by_professional && x.date) Object.assign(x, { status: 'TO_PLAN', date: null, time: null, note: 'À fixer de nouveau avec la structure' });
      this.syncReminders(x);
    }
    c.closed_at = null;
    c.closed_steps = {};
  }

  private transmitBirth(rec: DBirth, u: DUser, mairie: Structure | null = null) {
    if (mairie) rec.mairie_id = mairie.id;
    if (!rec.mairie_id) throw new Rule('Choisissez la mairie destinataire.');
    rec.status = 'SENT';
    this.addHistory(rec, 'SENT', u, `Transmise à ${this.structure(rec.mairie_id)!.name}`);
    const c = this.s.children.find((x) => x.id === rec.child_id)!;
    this.stepsOf(c).filter((x) => x.category === 'ETAT_CIVIL' && x.status !== 'DONE').forEach((x) => (x.structure_id = rec.mairie_id));
    this.remind(c, "Votre démarche d'enregistrement de naissance a avancé : consultez NUNYA KIDS.");
  }

  private advanceBirth(rec: DBirth, action: string, u: DUser, note = '') {
    const [allowed, next] = BIRTH_TRANSITIONS[action];
    if (!allowed.includes(rec.status)) throw new Rule(`Action impossible depuis le statut « ${BIRTH_STATUS[rec.status]} ».`);
    if (action === 'request_info') {
      if (note.trim().length < 5) throw new Rule('Précisez les informations ou pièces à fournir.');
      rec.missing_info = note.trim();
    }
    if (!rec.handled_by_id) rec.handled_by_id = u.id; // premier geste de la mairie : la personne en devient responsable
    rec.status = next;
    this.addHistory(rec, next, u, note || (action === 'accept' ? 'Dossier accepté' : ''));
    const c = this.s.children.find((x) => x.id === rec.child_id)!;
    const st = this.stepsOf(c).find((x) => x.category === 'ETAT_CIVIL');
    if (st) {
      if (next === 'CONFIRMED') Object.assign(st, { status: 'DONE', date: today(), note: 'Enregistrement confirmé par la mairie' });
      else if (next === 'INCOMPLETE') st.note = ('Informations demandées par la mairie : ' + rec.missing_info).slice(0, 200);
    }
    if (next === 'INCOMPLETE' || next === 'CONFIRMED') this.remind(c, "Votre démarche d'enregistrement de naissance a avancé : consultez NUNYA KIDS.");
    if (action === 'accept' && rec.mairie_id) {
      this.notifyFamily(c.parent_id, rec.mairie_id, c.id, 'Enregistrement de la naissance',
        `${this.taker(u)} est en charge de votre dossier de naissance ${rec.reference}. Statut : en cours de traitement. `
        + "Ce suivi n'est pas un acte officiel d'état civil : l'acte de naissance reste délivré par la mairie selon ses procédures.");
    } else if (action === 'receive' && rec.mairie_id) {
      this.notifyFamily(c.parent_id, rec.mairie_id, c.id, 'Enregistrement de la naissance',
        `Le dossier de naissance ${rec.reference} est pris en charge par ${this.taker(u)}. Ce suivi n'est pas un acte officiel d'état civil.`);
    }
    this.log(u, action, 'birth', rec.reference);
    return rec;
  }

  // ----- demandes des familles
  private createRequest(p: { parent: DUser; to: Structure; kind: RequestKind; category: string; child?: DChild | null; message?: string; contact?: string; step?: DStep | null; wantsNew?: boolean }): DRequest {
    const r: DRequest = { id: this.id(), reference: this.nextRef(this.s.requests, 'DEM'), kind: p.kind, parent_id: p.parent.id, child_id: p.child?.id ?? null, to_id: p.to.id, step_id: p.step?.id ?? null, category: p.category, message: p.message ?? '', contact: p.contact ?? '', wants_new_appointment: !!p.wantsNew, status: 'NEW', reply: '', history: [], created_at: nowIso(), updated_at: nowIso() };
    this.addHistory(r, 'NEW', p.parent, 'Demande envoyée par la famille');
    this.s.requests.push(r);
    return r;
  }

  private advanceRequest(r: DRequest, action: string, u: DUser, reply = '') {
    const [allowed, next] = REQUEST_TRANSITIONS[action];
    if (!allowed.includes(r.status)) throw new Rule(`Action impossible depuis le statut « ${REQ_STATUS[r.status]} ».`);
    if (reply.trim()) r.reply = reply.trim().slice(0, 400);
    r.status = next;
    const taken = (next === 'IN_PROGRESS' || next === 'RESOLVED') && !r.handled_by_id;
    if (taken) r.handled_by_id = u.id;
    this.addHistory(r, next, u, reply);
    const c = r.child_id ? this.s.children.find((x) => x.id === r.child_id) : null;
    if (taken) this.takeCharge(r, u, c ?? null);
    if (c && (next === 'IN_PROGRESS' || next === 'RESOLVED')) this.remind(c, taken ? 'Une de vos demandes est prise en charge : consultez NUNYA KIDS.' : 'Une de vos demandes a avancé : consultez NUNYA KIDS.');
    this.log(u, action, 'request', r.reference);
    return r;
  }

  /** « Nom, structure » de la personne qui prend une démarche en charge (miroir de services.taker). */
  private taker(u: DUser) {
    const name = u.display_name || u.username;
    const st = this.structure(u.structure_id);
    return st && !name.includes(st.name) ? `${name}, ${st.name}` : name;
  }

  /** Message d'information dans la messagerie de la famille ; le rappel qui l'accompagne reste discret. */
  private notifyFamily(parentId: number, structureId: number, childId: number | null, subject: string, body: string) {
    let cv = this.s.convs.filter((x) => x.parent_id === parentId && x.structure_id === structureId && x.child_id === childId)
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0];
    if (!cv) { cv = { id: this.id(), parent_id: parentId, structure_id: structureId, child_id: childId, subject: subject.slice(0, 120), created_at: nowIso(), updated_at: nowIso() }; this.s.convs.push(cv); }
    this.s.messages.push({ id: this.id(), conv_id: cv.id, sender_id: null, from_family: false, kind: 'SYSTEM', body: body.slice(0, 1000), step_id: null, read_at: null, created_at: nowIso() });
    cv.updated_at = nowIso();
    return cv;
  }

  /** Première prise en charge : la famille reçoit le nom de la personne ; une demande de suivi rattache la sage-femme. */
  private takeCharge(r: DRequest, u: DUser, c: DChild | null) {
    let body = `Votre demande « ${r.category} » (${r.reference}) est prise en charge par ${this.taker(u)}.`;
    if (r.kind === 'SUIVI' && c) {
      Object.assign(c, { midwife_id: u.id, midwife_since: nowIso(), followed_id: r.to_id, followed_elsewhere: '' });
      body += ' Vos rendez-vous vous seront proposés dans cette conversation et ajoutés à votre agenda.';
    }
    this.notifyFamily(r.parent_id, r.to_id, r.child_id, r.category, body);
  }

  /** La sage-femme met fin au suivi : la famille est prévenue avec son nom (miroir de services.end_follow_up). */
  private endFollowUp(c: DChild, u: DUser, message: string) {
    let body = `Le suivi par ${this.taker(u)} est terminé.`;
    if (message) body += ` Message de la sage-femme : ${message}`;
    body += ' Vous pouvez choisir une autre structure de suivi dans « Mon quartier et mon suivi ».';
    Object.assign(c, { midwife_id: null, midwife_since: null });
    if (c.followed_id === u.structure_id) c.followed_id = null;
    if (u.structure_id) this.notifyFamily(c.parent_id, u.structure_id, c.id, 'Fin du suivi', body);
    this.remind(c, 'Votre suivi a changé : consultez NUNYA KIDS.');
    this.log(u, 'update', 'patient', c.code);
  }

  /** Structures qui suivent le profil (miroir de services.structures_in_charge). */
  private structuresInCharge(c: DChild): Structure[] {
    const t = today();
    const ids = new Set<number | null | undefined>([c.followed_id, this.userById(c.midwife_id ?? null)?.structure_id]);
    this.s.requests.filter((r) => r.child_id === c.id && OPEN_REQUESTS.includes(r.status)).forEach((r) => ids.add(r.to_id));
    this.s.referrals.filter((r) => r.child_id === c.id && r.status !== 'CLOSED').forEach((r) => { ids.add(r.to_id); ids.add(r.from_id); });
    this.stepsOf(c).filter((x) => ['UPCOMING', 'CONFIRMED', 'TO_PLAN', 'POSTPONED'].includes(x.status) && x.date && x.date >= t && x.structure_id).forEach((x) => ids.add(x.structure_id));
    this.s.convs.filter((x) => x.child_id === c.id).forEach((x) => ids.add(x.structure_id));
    return this.s.structures.filter((x) => ids.has(x.id) && x.kind !== 'COMMUNAUTAIRE').sort((a, b) => a.name.localeCompare(b.name));
  }

  /** « Signaler un déménagement » (miroir de services.report_move). */
  private reportMove(c: DChild, u: DUser, to: Place, movedOn: string | null, note: string): string[] {
    if (c.closed_at) throw new Rule('Ce suivi est arrêté.');
    const from: Place = { country: c.country ?? 'Togo', ville: c.ville ?? '', commune: c.commune ?? '', quartier: c.quartier ?? '' };
    if (to.ville === undefined) to = { ...to, ville: from.ville };
    if (from.country === to.country && from.ville === to.ville && from.commune === to.commune && from.quartier === to.quartier) throw new Rule("C'est déjà l'adresse enregistrée pour ce profil.");
    const informed = this.structuresInCharge(c);
    Object.assign(c, to);
    c.moves = [...(c.moves ?? []), { at: nowIso(), on: movedOn, from, to, note: note.slice(0, 200), informed: informed.map((x) => x.name) }];
    const when = movedOn ? `, à partir du ${movedOn.split('-').reverse().join('/')}` : '';
    const where = [to.quartier, to.commune, to.ville, to.country].filter(Boolean).join(', ');
    const body = `Déménagement signalé par la famille (${publicLabel(c)}) : ${where}${when}. `
      + (note ? `Précision de la famille : ${note.slice(0, 200)}. ` : '')
      + "Merci d'indiquer à la famille la suite du suivi : poursuite dans votre structure, ou relais vers une structure proche du nouveau domicile.";
    for (const st of informed) {
      let cv = this.s.convs.filter((x) => x.parent_id === c.parent_id && x.structure_id === st.id && x.child_id === c.id).sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0];
      if (!cv) { cv = { id: this.id(), parent_id: c.parent_id, structure_id: st.id, child_id: c.id, subject: 'Déménagement', created_at: nowIso(), updated_at: nowIso() }; this.s.convs.push(cv); }
      this.s.messages.push({ id: this.id(), conv_id: cv.id, sender_id: u.id, from_family: true, kind: 'SYSTEM', body: body.slice(0, 1000), step_id: null, read_at: null, created_at: nowIso() });
      cv.updated_at = nowIso();
    }
    return informed.map((x) => x.name);
  }

  /** Les femmes (et bébés) suivies par la sage-femme connectée (miroir de PatientsView). */
  private patients(u: DUser): Patient[] {
    const t = today();
    const rows = this.s.children.filter((c) => c.midwife_id === u.id && !c.closed_at)
      .sort((a, b) => (b.midwife_since ?? '').localeCompare(a.midwife_since ?? ''))
      .map((c) => {
        const parent = this.userById(c.parent_id);
        const cv = this.s.convs.filter((x) => x.parent_id === c.parent_id && x.structure_id === u.structure_id && x.child_id === c.id).sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0];
        const next = this.stepsOf(c).filter((x) => ['UPCOMING', 'CONFIRMED'].includes(x.status) && x.date && x.date >= t).sort(stepOrder)[0];
        const moved = c.moves?.length ? c.moves[c.moves.length - 1] : null;
        return {
          child: this.childMin(c), child_id: c.id, mother_name: parent?.display_name || parent?.username || '', pregnancy_month: pregnancyMonth(c),
          expected_date: c.stage === 'GROSSESSE' ? c.expected_date : null, commune: c.commune ?? '', quartier: c.quartier ?? '', since: c.midwife_since ?? null,
          conversation: cv?.id ?? null, next_appointment: next ? { title: next.title, date: next.date!, time: next.time ?? null, place: next.place } : null,
          moved_at: moved && c.midwife_since && moved.at > c.midwife_since ? moved.at : null,
        };
      });
    this.log(u, 'list', 'patient', String(rows.length));
    return rows;
  }

  /** Communes et quartiers connus, tirés du répertoire des structures (miroir de LocalitiesView). */
  private localities() {
    const communes = new Map<string, { name: string; country: string; quartiers: Set<string> }>();
    for (const x of this.s.structures.filter((y) => y.commune)) {
      const c = communes.get(x.commune!) ?? { name: x.commune!, country: x.country || 'Togo', quartiers: new Set<string>() };
      if (x.area) c.quartiers.add(x.area);
      communes.set(x.commune!, c);
    }
    const list = [...communes.values()].sort((a, b) => a.name.localeCompare(b.name));
    // Hiérarchie guidée : la ville, puis le quartier ; la commune est reconnue à partir du quartier.
    const villes = new Map<string, { name: string; country: string; communes: Set<string>; quartiers: Map<string, Set<string>> }>();
    for (const x of this.s.structures.filter((y) => y.commune && y.ville)) {
      const v = villes.get(x.ville!) ?? { name: x.ville!, country: x.country || 'Togo', communes: new Set<string>(), quartiers: new Map<string, Set<string>>() };
      v.communes.add(x.commune!);
      if (x.area) v.quartiers.set(x.area, (v.quartiers.get(x.area) ?? new Set<string>()).add(x.commune!));
      villes.set(x.ville!, v);
    }
    const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
    return {
      countries: [...new Set(['Togo', ...list.map((c) => c.country)])].sort(), communes: list.map((c) => ({ ...c, quartiers: [...c.quartiers].sort() })),
      villes: [...villes.values()].sort((a, b) => cmp(a.name, b.name)).map((v) => ({
        name: v.name, country: v.country, communes: [...v.communes].sort(cmp),
        quartiers: [...v.quartiers.entries()].sort((a, b) => cmp(a[0], b[0])).map(([name, cs]) => ({ name, communes: [...cs].sort(cmp) })),
      })),
    };
  }

  /** Horaires déjà pris ce jour-là : rendez-vous fixés par cette personne et rendez-vous de la patiente (miroir de services.occupied). */
  private occupied(u: DUser, day: string, c: DChild | null): [string, string, boolean][] {
    return this.s.steps.filter((x) => (x.created_by_id === u.id || (c && x.child_id === c.id)) && x.date === day && x.time && BUSY_STATUSES.includes(x.status))
      .map((x): [string, string, boolean] => [x.time!.slice(0, 5), sched.toTime(Math.min(sched.toMin(x.time!) + (x.duration_minutes || sched.DURATION), 24 * 60 - 1)), !!c && x.child_id === c.id])
      .sort((a, b) => a[0].localeCompare(b[0]));
  }

  /** Créneaux libres pour planifier un rendez-vous avec une patiente (miroir de PatientSlotsView). */
  private slots(u: DUser, c: DChild, q: URLSearchParams, err: (s: number, d: unknown) => never): SlotSuggestions {
    const duration = Number(q.get('duration') || sched.DURATION);
    if (!Number.isInteger(duration) || duration < sched.MIN_DURATION || duration > sched.MAX_DURATION) err(400, { duration: [`Entre ${sched.MIN_DURATION} et ${sched.MAX_DURATION} minutes.`] });
    const settings = { start: sched.DAY_START, end: sched.DAY_END, duration, buffer: sched.BUFFER, closed: 'dimanche' };
    const t = today(), now = hm();
    const day = q.get('date');
    if (day) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) err(400, { date: ['Date invalide.'] });
      if (day < t) err(400, { date: ['Choisissez une date à venir.'] });
      const busy = this.occupied(u, day, c);
      const open = sched.isOpen(day);
      const free = open ? sched.freeSlots(busy.map(([a, b]) => [a, b] as sched.Interval), { duration, notBefore: day === t ? now : null }) : [];
      return {
        date: day, settings, note: open ? '' : 'Pas de rendez-vous proposé le dimanche.',
        busy: busy.map(([start, end, own]) => ({ start, end, label: own ? 'Rendez-vous de cette patiente' : 'Rendez-vous déjà fixé' })),
        slots: free.map(([start, end]) => ({ date: day, start, end })),
      };
    }
    const found = sched.suggest((d) => this.occupied(u, d, c).map(([a, b]) => [a, b] as sched.Interval), t, [t, now], { duration });
    return { date: null, settings, note: '', busy: [], slots: found.map(([date, start, end]) => ({ date, start, end })) };
  }

  /** Note moyenne et nombre d'avis visibles (miroir de l'annotation de StructureViewSet). */
  private rated(x: Structure): Structure {
    const vis = (this.s.reviews ?? []).filter((r) => r.structure_id === x.id && !r.hidden);
    return { ...x, rating_avg: vis.length ? Math.round((vis.reduce((n, r) => n + r.rating, 0) / vis.length) * 10) / 10 : null, rating_count: vis.length };
  }
  private review(r: DReview, viewer: DUser): StructureReview {
    const mine = r.author_id === viewer.id;
    return { id: r.id, rating: r.rating, comment: r.comment, mine, author_label: mine ? 'Votre avis' : 'Un parent', hidden: r.hidden, created_at: r.created_at, updated_at: r.updated_at };
  }

  /** Notes et avis des familles sur un établissement de santé (miroir de StructureViewSet.reviews). */
  private reviews(method: string, st: Structure, b: any, u: DUser, err: (s: number, d: unknown) => never) {
    if (!['MATERNITE', 'SANTE'].includes(st.kind)) err(400, { detail: 'Les avis concernent les établissements de santé.' });
    const all = (this.s.reviews ??= []);
    if (method === 'GET') {
      const list = all.filter((r) => r.structure_id === st.id && (u.role === 'ADMIN' || !r.hidden || r.author_id === u.id))
        .sort((a, b) => b.updated_at.localeCompare(a.updated_at)).slice(0, 100);
      const x = this.rated(st);
      return { status: 200, body: { structure: st.id, rating_avg: x.rating_avg ?? null, rating_count: x.rating_count ?? 0, reviews: list.map((r) => this.review(r, u)) } as StructureReviews };
    }
    if (u.role !== 'PARENT') err(403, 'Les avis sont donnés par les familles.');
    const mine = all.find((r) => r.structure_id === st.id && r.author_id === u.id);
    if (method === 'DELETE') {
      if (mine) { this.s.reviews = all.filter((r) => r !== mine); this.log(u, 'delete', 'review', String(st.id)); }
      return { status: 204, body: null };
    }
    const rating = Number(b?.rating);
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) err(400, { rating: ['Choisissez une note de 1 à 5 étoiles.'] });
    const comment = String(b?.comment ?? '').split(/\s+/).filter(Boolean).join(' ');
    if (comment.length > 500) err(400, { comment: ['500 caractères au maximum.'] });
    if (PERSONAL_DATA.test(comment)) err(400, { comment: ["Retirez les numéros de téléphone et adresses e-mail : un avis est lu par d'autres familles."] });
    if (mine) { Object.assign(mine, { rating, comment, updated_at: nowIso() }); this.log(u, 'update', 'review', String(st.id)); return { status: 200, body: this.review(mine, u) }; }
    const r: DReview = { id: this.id(), structure_id: st.id, author_id: u.id, rating, comment, hidden: false, created_at: nowIso(), updated_at: nowIso() };
    all.push(r);
    this.log(u, 'create', 'review', String(st.id));
    return { status: 201, body: this.review(r, u) };
  }

  /** Réponse de la famille à un événement passé non confirmé (done | not_done | reschedule). Aucune pénalité. */
  private regularizeStep(x: DStep, outcome: string, u: DUser, reason = '', wantNew = false): DRequest | null {
    let req: DRequest | null = null;
    if (outcome === 'done') Object.assign(x, { status: 'DONE', note: 'Réalisé (confirmé par la famille)' });
    else if (outcome === 'not_done' || outcome === 'reschedule') {
      x.status = outcome === 'not_done' ? 'NOT_DONE' : 'POSTPONED';
      x.note = ((outcome === 'not_done' ? 'Non effectué' : 'Nouveau rendez-vous demandé') + (reason ? ` — ${reason}` : '')).slice(0, 200);
      const to = this.structure(x.structure_id ?? null);
      if (to && (wantNew || outcome === 'reschedule')) {
        const c = this.s.children.find((y) => y.id === x.child_id)!;
        req = this.createRequest({ parent: u, to, kind: 'REGULARISATION', category: x.title, child: c, step: x, message: reason, wantsNew: true });
      }
    } else throw new Rule('Choix inconnu.');
    this.closeReminders([x.id]);
    return req;
  }

  // ----- messagerie
  private proposeAppointment(conv: DConv, u: DUser, p: { title: string; category: Category; date: string; time: string | null; place: string; duration?: number | null }): DStep {
    const c = conv.child_id ? this.s.children.find((x) => x.id === conv.child_id) : null;
    if (!c) throw new Rule("Cette conversation n'est rattachée à aucun profil.");
    const st = this.structure(u.structure_id)!;
    const x = this.newStep(c, { title: p.title, category: p.category, status: 'UPCOMING', date: p.date, time: p.time, duration_minutes: p.duration ?? null, place: p.place || st.name, note: `Fixé par ${st.name} via la messagerie`, confirmed_by_professional: true, created_by_id: u.id, structure_id: st.id, priority: 'HAUTE' });
    const parent = this.s.users.find((y) => y.id === conv.parent_id);
    if (p.date > today()) this.scheduleReminder(x, parent?.sms_reminders ? 'SMS' : 'APP');
    const [y, m, d] = p.date.split('-');
    const when = `${d}/${m}/${y}` + (p.time ? ` à ${p.time.slice(0, 5)}` : '');
    this.s.messages.push({ id: this.id(), conv_id: conv.id, sender_id: u.id, from_family: false, kind: 'APPOINTMENT', step_id: x.id, read_at: null, created_at: nowIso(), body: `Rendez-vous ajouté à votre agenda : ${p.title}, le ${when}, lieu : ${x.place}.` });
    conv.updated_at = nowIso();
    this.log(u, 'create', 'appointment', c.code);
    return x;
  }

  // ---------- sérialisation (miroir de serializers.py)
  private structure(id: number | null) { return this.s.structures.find((x) => x.id === id) ?? null; }
  private userById(id: number | null) { return this.s.users.find((x) => x.id === id) ?? null; }
  private user(u: DUser): User {
    const { password: _p, structure_id, ...rest } = u;
    return { ...rest, role_label: ROLE_LABEL[u.role], structure: this.structure(structure_id) };
  }
  private child(c: DChild): Child {
    const rec = this.s.births.find((b) => b.child_id === c.id);
    return {
      id: c.id, code: c.code, stage: c.stage, first_name: c.first_name, display_name: displayName(c), birth_date: c.birth_date,
      expected_date: c.expected_date, pregnancy_month: pregnancyMonth(c), age_label: ageLabel(c), age_months: ageMonths(c),
      public_label: publicLabel(c), consent_sharing: c.consent_sharing, consent_date: c.consent_date,
      birth_status: rec ? { reference: rec.reference, status: rec.status, status_label: BIRTH_STATUS[rec.status] } : null, created_at: c.created_at,
      is_owner: true, closed: !!c.closed_at,
      country: c.country ?? 'Togo', ville: c.ville ?? '', commune: c.commune ?? '', quartier: c.quartier ?? '',
      birth_country: c.birth_country ?? 'Togo', birth_ville: c.birth_ville ?? '', birth_commune: c.birth_commune ?? '', birth_quartier: c.birth_quartier ?? '',
      followed_structure: this.structure(c.followed_id ?? null), followed_elsewhere: c.followed_elsewhere ?? '',
      midwife_name: this.userById(c.midwife_id ?? null)?.display_name ?? null, midwife_since: c.midwife_since ?? null, moves: c.moves ?? [],
    } as Child;
  }
  private childMin(c: DChild) { return { code: c.code, label: publicLabel(c), age_label: ageLabel(c), stage: c.stage }; }
  private referral(r: DReferral): Referral {
    const c = this.s.children.find((x) => x.id === r.child_id)!;
    const by = this.s.users.find((u) => u.id === r.created_by_id);
    return {
      id: r.id, reference: r.reference, child: this.childMin(c), from_structure: this.structure(r.from_id)!, to_structure: this.structure(r.to_id)!,
      reason: r.reason, status: r.status, status_label: REF_STATUS[r.status], consent_recorded: r.consent_recorded,
      created_by_name: by?.display_name ?? '', created_at: r.created_at, received_at: r.received_at, confirmed_at: r.confirmed_at, closed_at: r.closed_at,
    };
  }
  private step(x: DStep, pro = false): Step {
    const ref = x.referral_id ? this.s.referrals.find((r) => r.id === x.referral_id) : null;
    const c = this.s.children.find((y) => y.id === x.child_id)!;
    const priority = x.priority ?? 'NORMALE';
    const base = {
      id: x.id, title: x.title, category: x.category, category_label: CATEGORY[x.category], status: x.status, status_label: STEP_STATUS[x.status],
      date: x.date, time: x.time ?? null, duration_minutes: x.duration_minutes ?? null, priority, priority_label: priority === 'HAUTE' ? 'Importante' : 'Normale',
      place: x.place, note: x.note, confirmed_by_professional: x.confirmed_by_professional, referral: ref ? this.referral(ref) : null,
      has_reminder: this.s.reminders.some((r) => r.step_id === x.id), needs_regularization: needsRegularization(x),
      structure_name: this.structure(x.structure_id ?? null)?.name ?? null, created_at: x.created_at,
    } as Step;
    return pro ? { ...base, child_info: this.childMin(c) } : { ...base, child: x.child_id };
  }
  private reminder(r: DReminder): Reminder {
    const st = r.step_id ? this.s.steps.find((x) => x.id === r.step_id) : null;
    return { id: r.id, child: r.child_id, step: r.step_id, step_title: st?.title ?? null, remind_on: r.remind_on, channel: r.channel, channel_label: r.channel === 'SMS' ? 'SMS discret' : 'Application', message: r.message, is_read: r.is_read, created_at: r.created_at };
  }
  private content(c: DContent): Content {
    const { validated_by_id, ...rest } = c;
    const v = this.s.users.find((u) => u.id === validated_by_id);
    return { ...rest, audience: c.audience ?? 'ENFANT', category_label: CONTENT_CAT[c.category] ?? c.category, status_label: c.status === 'VALIDATED' ? 'Validé' : 'À valider', validated_by_name: v?.display_name ?? null } as Content;
  }
  private task(t: DTask): CommunityTask {
    const { agent_id: _a, ...rest } = t;
    return { ...rest, status_label: TASK_STATUS[t.status], kind_label: TASK_KIND[t.kind] };
  }
  /** La mairie reçoit d'abord une demande minimale : les détails s'affichent quand un agent accepte le dossier. */
  private birth(r: DBirth, viewer: DUser | null = null): BirthRecord {
    const c = this.s.children.find((x) => x.id === r.child_id)!;
    const hidden = viewer?.role === 'MAIRIE' && r.status === 'SENT' && !r.handled_by_id;
    const data = {
      id: r.id, reference: r.reference, child: this.childMin(c), child_first_name: c.first_name, health_structure: this.structure(r.health_id)!,
      mairie: this.structure(r.mairie_id), birth_date: r.birth_date, birth_place: r.birth_place, parent_name: r.parent_name, status: r.status,
      status_label: BIRTH_STATUS[r.status], missing_info: r.missing_info, handled_by_name: this.userById(r.handled_by_id ?? null)?.display_name ?? null,
      details_hidden: hidden, history: r.history, created_at: r.created_at, updated_at: r.updated_at,
    } as BirthRecord;
    if (!hidden) return data;
    return { ...data, child: null, child_first_name: null, birth_date: null, birth_place: null, parent_name: null, missing_info: null,
      history: r.history.map((h) => ({ ...h, note: '' })) };
  }
  /** Le service ne voit le prénom que pour une inscription ; le nom de la famille est masqué pour une régularisation. */
  private request(r: DRequest, viewer: DUser): ServiceRequest {
    const family = viewer.role === 'PARENT';
    const c = r.child_id ? this.s.children.find((x) => x.id === r.child_id) ?? null : null;
    const p = this.userById(r.parent_id);
    const st = r.step_id ? this.s.steps.find((x) => x.id === r.step_id) : null;
    // Demande de suivi : le centre sait d'abord seulement qu'un parent a écrit ; tout apparaît à la sage-femme qui l'accepte.
    const hidden = r.kind === 'SUIVI' && !family && r.handled_by_id !== viewer.id;
    if (hidden) {
      const parentName = p?.display_name || p?.username || '';
      return {
        id: r.id, reference: r.reference, kind: r.kind, kind_label: REQ_KIND[r.kind], child: null, child_first_name: null, parent_name: null,
        contact: null, to_structure: this.structure(r.to_id)!, category: r.category, message: null, wants_new_appointment: r.wants_new_appointment,
        status: r.status, status_label: REQ_STATUS[r.status], reply: r.reply, identity_hidden: true,
        history: r.history.map((h) => ({ ...h, by: h.by === parentName ? 'Un parent' : h.by })), step_info: null,
        handled_by_name: this.userById(r.handled_by_id ?? null)?.display_name ?? null, child_place: null,
        created_at: r.created_at, updated_at: r.updated_at,
      } as ServiceRequest;
    }
    return {
      identity_hidden: false,
      id: r.id, reference: r.reference, kind: r.kind, kind_label: REQ_KIND[r.kind], child: c ? this.childMin(c) : null,
      child_first_name: c && (family || r.kind === 'INSCRIPTION') ? c.first_name : null,
      parent_name: family || r.kind !== 'REGULARISATION' ? (p?.display_name || p?.username || '') : null,
      contact: r.contact || null, to_structure: this.structure(r.to_id)!, category: r.category, message: r.message,
      wants_new_appointment: r.wants_new_appointment, status: r.status, status_label: REQ_STATUS[r.status], reply: r.reply, history: r.history,
      step_info: st ? { title: st.title, date: st.date, status: st.status, status_label: STEP_STATUS[st.status] } : null,
      handled_by_name: this.userById(r.handled_by_id ?? null)?.display_name ?? null,
      child_place: r.kind === 'SUIVI' && c?.quartier ? [c.quartier, c.commune, c.ville].filter(Boolean).join(', ') : null,
      created_at: r.created_at, updated_at: r.updated_at,
    } as ServiceRequest;
  }
  private message(m: DMessage): Message {
    const s = this.userById(m.sender_id);
    return {
      id: m.id, from_family: m.from_family, kind: m.kind, kind_label: { TEXT: 'Message', APPOINTMENT: 'Rendez-vous proposé', SYSTEM: 'Information' }[m.kind],
      body: m.body, step: m.step_id, sender_name: s ? s.display_name || s.username : 'NUNYA KIDS', read_at: m.read_at, created_at: m.created_at,
    } as Message;
  }
  private convMessages(cv: DConv) { return this.s.messages.filter((m) => m.conv_id === cv.id).sort((a, b) => a.created_at.localeCompare(b.created_at)); }
  private conversation(cv: DConv, viewer: DUser): Conversation {
    const family = viewer.role === 'PARENT';
    const msgs = this.convMessages(cv);
    const c = cv.child_id ? this.s.children.find((x) => x.id === cv.child_id) : null;
    const p = this.userById(cv.parent_id);
    return {
      id: cv.id, subject: cv.subject, structure: this.structure(cv.structure_id)!, child: c ? this.childMin(c) : null,
      family_name: p?.display_name || p?.username || '', last_message: msgs.length ? this.message(msgs[msgs.length - 1]) : null,
      unread: msgs.filter((m) => m.from_family === !family && !m.read_at).length, created_at: cv.created_at, updated_at: cv.updated_at,
    } as Conversation;
  }

  // ---------- routage HTTP
  handle(method: string, path: string, query: URLSearchParams, body: any, token: string | null, clientId: string | null = null, contributor: string | null = null): { status: number; body: unknown } {
    const ok = (b: unknown, status = 200) => ({ status, body: b });
    const seg = path.replace(/^\/+|\/+$/g, '').split('/');
    const route = seg.join('/');
    const err = (status: number, detail: unknown): never => { throw new ApiError(status, typeof detail === 'string' ? { detail } : detail); };

    // --- public
    if (route === 'health') return ok({ status: 'ok', app: 'NUNYA KIDS', demo: true });
    if (route === 'sync/ping') return ok({ status: 'ok', server_time: nowIso(), demo: true });
    if (route === 'journey-template') return ok(JOURNEY_TEMPLATE);
    if (route === 'auth/login' && method === 'POST') {
      const name = String(body?.username ?? '').trim().toLowerCase();
      const failures = (this.s.failures ??= {});
      const f = failures[name];
      if (f && f.until < Date.now()) delete failures[name];
      if ((failures[name]?.n ?? 0) >= LOGIN_MAX_FAILURES) err(429, LOCKED_MESSAGE);
      const u = this.s.users.find((x) => x.username.toLowerCase() === name);
      if (!u || u.password !== body?.password || !u.is_active) {
        const n = (failures[name]?.n ?? 0) + 1;
        failures[name] = { n, until: Date.now() + LOGIN_LOCK_MS };
        this.save();
        err(n >= LOGIN_MAX_FAILURES ? 429 : 400, n >= LOGIN_MAX_FAILURES ? LOCKED_MESSAGE : 'Identifiant ou mot de passe incorrect.');
      }
      delete failures[name];
      if (body?.role && body.role !== u!.role) err(400, `Ce compte correspond au rôle « ${ROLE_LABEL[u!.role]} ».`);
      const tk = this.issueToken(u!);
      u!.last_login = nowIso();
      this.log(u!, 'login', 'session');
      this.save();
      return ok({ token: tk, user: this.user(u!) });
    }
    if (seg[0] === 'voices' && seg[1] === 'studio') return ok(this.voiceStudio(seg[2], method, body));
    if (seg[0] === 'collect') { const r = this.collect(seg.slice(1), method, query, body ?? {}, contributor); this.save(); return r; }
    if (route === 'auth/register' && method === 'POST') return ok(this.register(body), 201);

    // --- authentifié
    const me = token ? this.s.users.find((u) => u.id === this.s.tokens[token]) : undefined;
    if (!me) err(401, "Informations d'authentification non fournies.");
    const u = me!;
    const need = (...roles: Role[]) => { if (!roles.includes(u.role)) err(403, "Votre rôle ne donne pas accès à cette ressource."); };
    if (route === 'sync/batch' && method === 'POST') { const r = ok(this.syncBatch(body, token!, u)); this.save(); return r; }
    if (route === 'sync/changes' && method === 'GET') return ok(this.syncChanges(token!));
    // Identifiant client (miroir de IdempotencyMiddleware) : une action renvoyée deux fois n'a qu'un seul effet.
    const replayable = !!clientId && ['POST', 'PATCH', 'PUT', 'DELETE'].includes(method) && !/^(auth|sync|admin)(\/|$)/.test(route);
    const processed = (this.s.processed ??= {});
    if (replayable) {
      const done = processed[clientId!];
      if (done) {
        if (done.user_id !== u.id) err(409, "Identifiant d'action déjà utilisé.");
        return { status: done.status, body: done.body === undefined ? null : JSON.parse(JSON.stringify(done.body)) };
      }
    }
    let result: { status: number; body: unknown };
    try {
      result = this.route(method, seg, query, body ?? {}, u, need, err);
    } catch (e) {
      if (e instanceof Rule) err(400, { detail: e.message });
      throw e;
    }
    if (replayable && result.status < 300) {
      processed[clientId!] = { user_id: u.id, status: result.status, body: result.body == null ? null : JSON.parse(JSON.stringify(result.body)) };
    }
    this.save();
    return result;
  }

  /** Miroir de SyncBatchView : rejoue dans l'ordre les actions faites hors connexion. */
  private syncBatch(b: any, token: string, u: DUser) {
    const actions: any[] = Array.isArray(b?.actions) ? b.actions : [];
    if (!Array.isArray(b?.actions)) throw new ApiError(400, { actions: ["Liste d'actions attendue."] });
    if (actions.length > 100) throw new ApiError(400, { actions: ['100 actions au maximum par envoi.'] });
    const ordered = actions.slice().sort((x, y) => String(x?.created_at ?? '').localeCompare(String(y?.created_at ?? '')));
    const results = ordered.map((a) => {
      const client_id = String(a?.client_id ?? '').slice(0, 64);
      const method = String(a?.method ?? '').toUpperCase();
      const full = String(a?.path ?? '');
      const r = { client_id, status: 'rejected' as string, http_status: 400, data: null as unknown, message: '' };
      if (!client_id || !['POST', 'PATCH', 'PUT', 'DELETE'].includes(method) || !full.startsWith('/api/') || /^\/api\/(auth|sync|admin)\//.test(full)) {
        r.message = 'Action invalide ou non autorisée hors connexion.'; return r;
      }
      const done = this.s.processed?.[client_id];
      if (done) {
        if (done.user_id !== u.id) { r.http_status = 409; r.message = "Identifiant d'action déjà utilisé."; return r; }
        return { ...r, status: 'duplicate', http_status: done.status, data: done.body, message: "Action déjà reçue : elle n'a pas été appliquée une deuxième fois." };
      }
      const [p, qs] = full.slice(4).split('?');
      try {
        const res = this.handle(method, p, new URLSearchParams(qs ?? ''), a?.body ?? {}, token, client_id);
        return { ...r, status: 'applied', http_status: res.status, data: res.body };
      } catch (e) {
        if (e instanceof ApiError) return { ...r, http_status: e.status, data: e.body, message: apiMessage(e.body) };
        return { ...r, status: 'error', http_status: 500, message: "Erreur : l'action sera renvoyée plus tard." };
      }
    });
    const applied = results.filter((x) => x.status === 'applied').length;
    if (applied) this.log(u, 'sync', 'sync', `${applied} action(s)`);
    return { results, server_time: nowIso() };
  }

  /** Miroir de SyncChangesView (la démo renvoie l'état complet, limité à ce que l'utilisateur voit). */
  private syncChanges(token: string) {
    const out: Record<string, unknown> = {};
    const lists: [string, string][] = [['steps', 'steps'], ['reminders', 'reminders'], ['referrals', 'referrals'], ['births', 'births'],
      ['requests', 'requests'], ['conversations', 'conversations'], ['appointments', 'pro/appointments'], ['tasks', 'tasks']];
    for (const [name, path] of lists) {
      try { out[name] = this.handle('GET', path, new URLSearchParams(), null, token).body; } catch { /* rôle sans accès */ }
    }
    out['server_time'] = nowIso();
    return out;
  }

  private issueToken(u: DUser) {
    const existing = Object.entries(this.s.tokens).find(([, id]) => id === u.id);
    if (existing) return existing[0];
    const tk = 'demo-' + Math.random().toString(36).slice(2) + Date.now().toString(36);
    this.s.tokens[tk] = u.id;
    return tk;
  }

  private validateBirth(d: string | undefined) {
    if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return 'Indiquez une date de naissance valide.';
    if (d > today()) return 'La date de naissance ne peut pas être dans le futur.';
    if (daysBetween(d, today()) > 6 * 366) return 'NUNYA KIDS concerne les enfants de 0 à 6 ans.';
    return null;
  }

  /** Miroir de ChildSerializer.validate : grossesse (mois ou date prévue) ou enfant né (prénom + date). */
  private childInput(b: any): { errors: Record<string, string[]>; data: Partial<DChild> } {
    const errors: Record<string, string[]> = {};
    const stage: Stage = b?.stage === 'GROSSESSE' ? 'GROSSESSE' : 'NE';
    const data: Partial<DChild> = { stage, first_name: String(b?.first_name ?? '').trim().slice(0, 40), consent_sharing: !!b?.consent_sharing };
    if (stage === 'GROSSESSE') {
      let exp: string | null = b?.expected_date || null;
      const month = Number(b?.pregnancy_month_input ?? b?.pregnancy_month);
      if (!exp && month >= 1 && month <= 9) exp = addDays(today(), Math.round((9 - month) * 30.44 + 15));
      if (!exp || !/^\d{4}-\d{2}-\d{2}$/.test(exp)) errors['expected_date'] = ['Indiquez le mois de grossesse ou la date prévue d\'accouchement.'];
      else if (exp < addDays(today(), -30) || exp > addDays(today(), 290)) errors['expected_date'] = ['La date prévue doit se situer dans les 9 prochains mois.'];
      data.expected_date = exp; data.birth_date = null;
    } else {
      const e = this.validateBirth(b?.birth_date);
      if (e) errors['birth_date'] = [e];
      if (!data.first_name) errors['first_name'] = ["Indiquez le prénom de l'enfant."];
      data.birth_date = b?.birth_date; data.expected_date = null;
    }
    return { errors, data };
  }

  private register(b: any) {
    const errors: Record<string, string[]> = {};
    if (!b?.display_name?.trim()) errors['display_name'] = ['Ce champ est obligatoire.'];
    if (!b?.username?.trim()) errors['username'] = ['Ce champ est obligatoire.'];
    else if (this.s.users.some((u) => u.username.toLowerCase() === b.username.trim().toLowerCase())) errors['username'] = ['Cet identifiant est déjà utilisé.'];
    if (!b?.password || String(b.password).length < 8 || /^\d+$/.test(b.password)) errors['password'] = ['Choisissez au moins 8 caractères, pas seulement des chiffres.'];
    if (!b?.consent_data) errors['consent_data'] = ['Le consentement du parent ou tuteur est nécessaire.'];
    const grossesse = b?.profile_type === 'GROSSESSE';
    const ci = this.childInput(grossesse
      ? { stage: 'GROSSESSE', first_name: b?.child_first_name, expected_date: b?.expected_date, pregnancy_month_input: b?.pregnancy_month, consent_sharing: b?.consent_sharing }
      : { stage: 'NE', first_name: b?.child_first_name, birth_date: b?.child_birth_date, consent_sharing: b?.consent_sharing });
    // mêmes clés d'erreur que l'API Django pour le formulaire d'inscription
    if (ci.errors['first_name']) errors['child_first_name'] = ci.errors['first_name'];
    if (ci.errors['birth_date']) errors['child_birth_date'] = ci.errors['birth_date'];
    if (ci.errors['expected_date']) errors['expected_date'] = ci.errors['expected_date'];
    if (Object.keys(errors).length) throw new ApiError(400, errors);
    const u: DUser = { id: this.id(), username: b.username.trim(), role: 'PARENT', display_name: b.display_name.trim(), structure_id: null, phone: '', preferred_language: b.preferred_language === 'EWE' || b.preferred_language === 'KBP' ? b.preferred_language : 'FR', sms_reminders: !!b.sms_reminders, last_login: nowIso(), is_active: true, password: b.password };
    this.s.users.push(u);
    this.addChildFor(u, ci.data);
    this.log(u, 'register', 'account');
    const tk = this.issueToken(u);
    this.save();
    return { token: tk, user: this.user(u) };
  }

  /** Numéro tiré au hasard (7 chiffres + 1 chiffre de contrôle) : ni devinable, ni confondu avec un autre. */
  private newChildCode(): string {
    const base = String(1_000_000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 9_000_000));
    const code = base + checkDigit(base);
    return this.s.children.some((c) => c.code === code) ? this.newChildCode() : code;
  }
  /** Profil correspondant au numéro saisi (« n° 014 », « 14 », « 4821 7364 »…). */
  private findChild(raw: unknown): DChild | undefined {
    const digits = String(raw ?? '').replace(/\D/g, '');
    return digits ? this.s.children.find((c) => c.code === digits.padStart(3, '0') && !c.closed_at) : undefined;
  }

  private addChildFor(u: DUser, d: Partial<DChild>) {
    const c: DChild = { id: this.id(), parent_id: u.id, code: this.newChildCode(), stage: d.stage ?? 'NE', first_name: d.first_name ?? '', birth_date: d.birth_date ?? null, expected_date: d.expected_date ?? null, consent_sharing: !!d.consent_sharing, consent_date: d.consent_sharing ? nowIso() : null, created_at: nowIso() };
    this.s.children.push(c);
    this.buildDefaultJourney(c, u.id);
    return c;
  }

  private route(method: string, seg: string[], q: URLSearchParams, b: any, u: DUser, need: (...r: Role[]) => void, err: (s: number, d: unknown) => never) {
    const ok = (body: unknown, status = 200) => ({ status, body });
    const [a, b1, b2, b3] = seg;
    const id = b1 && /^\d+$/.test(b1) ? Number(b1) : null;
    const t = today();
    const myChildren = (closed = false) => this.s.children.filter((c) => c.parent_id === u.id && !!c.closed_at === closed);
    const mine = (childId: number) => myChildren().some((c) => c.id === childId);
    const pro = PRO_ROLES.includes(u.role);
    const rule = <T>(fn: () => T): T => { try { return fn(); } catch (e) { if (e instanceof Rule) err(400, { detail: e.message }); throw e; } };

    switch (a) {
      case 'auth':
        if (b1 === 'logout') { for (const [k, v] of Object.entries(this.s.tokens)) if (v === u.id) delete this.s.tokens[k]; return ok(null, 204); }
        if (b1 === 'me') {
          if (method === 'PATCH') {
            for (const k of ['display_name', 'phone', 'preferred_language', 'sms_reminders'] as const) if (k in b) (u as any)[k] = b[k];
          }
          return ok(this.user(u));
        }
        break;

      case 'journey-template':
        return ok(JOURNEY_TEMPLATE);

      case 'structures':
        if (id && b2 === 'reviews') {
          const x = this.s.structures.find((y) => y.id === id);
          if (!x) err(404, 'Introuvable.');
          return this.reviews(method, x!, b, u, err);
        }
        if (method === 'POST' || (method === 'PATCH' && id)) {
          need('ADMIN');
          const cur = method === 'PATCH' ? this.s.structures.find((x) => x.id === id) : undefined;
          if (method === 'PATCH' && !cur) err(404, 'Introuvable.');
          const v = { ...(cur ?? { kind: b.kind }), ...b };
          if (!String(v.name ?? '').trim()) err(400, { name: ['Ce champ est obligatoire.'] });
          if (!KIND_LABEL[v.kind]) err(400, { kind: ['Type de structure invalide.'] });
          const places: Record<string, string> = {};
          for (const k of ['ville', 'area', 'commune', 'country'] as const) {
            if (!(k in b) && cur) continue;
            const x = cleanPlace(b[k]);
            if (x && !PLACE_OK.test(x)) err(400, { [k]: ['Utilisez seulement des lettres, des chiffres et des tirets.'] });
            places[k] = k === 'country' ? x || 'Togo' : x;
          }
          if (b.facility && !['MATERNITE', 'SANTE'].includes(v.kind)) err(400, { facility: ["Le type d'établissement concerne les centres de santé et les maternités."] });
          const facility = FACILITY_LABEL[v.facility] ? v.facility : '';
          const fields = { name: String(v.name).trim().slice(0, 150), address_hint: v.address_hint ?? '', hours: v.hours ?? '', in_directory: !!v.in_directory, age_range: v.age_range ?? '', services: v.services ?? '', conditions: v.conditions ?? '', facility, facility_label: FACILITY_LABEL[facility] ?? '', ...places };
          if (cur) { Object.assign(cur, fields); this.log(u, 'update', 'structure', String(cur.id)); return ok(cur); }
          const st: Structure = { id: this.id(), kind: v.kind, kind_label: KIND_LABEL[v.kind], ville: '', area: '', commune: '', country: 'Togo', ...fields };
          this.s.structures.push(st);
          this.log(u, 'create', 'structure', String(st.id));
          return ok(st, 201);
        }
        {
          let list = this.s.structures.slice();
          if (q.get('messaging') === '1') list = list.filter((x) => MESSAGING_KINDS.includes(x.kind));
          if (q.get('directory') === '1') list = list.filter((x) => x.in_directory);
          const kinds = q.get('kind');
          if (kinds) list = list.filter((x) => kinds.split(',').includes(x.kind));
          const fac = q.get('facility');
          if (fac) list = list.filter((x) => fac.split(',').includes(x.facility ?? ''));
          // Ville → quartier → commune
          for (const [param, field] of [['ville', 'ville'], ['quartier', 'area'], ['commune', 'commune']] as const) {
            const v = q.get(param)?.trim().toLowerCase();
            if (v) list = list.filter((x) => (x[field] ?? '').toLowerCase() === v);
          }
          if (id) { const x = list.find((y) => y.id === id); return x ? ok(this.rated(x)) : err(404, 'Introuvable.'); }
          return ok(list.sort((x, y) => x.name.localeCompare(y.name)).map((x) => this.rated(x)));
        }

      case 'dashboard':
        return ok(this.dashboard(u));

      case 'localities':
        return ok(this.localities());

      case 'patients': {
        need('SAGE_FEMME');
        if (id && b2 === 'end' && method === 'POST') {
          const c = this.s.children.find((x) => x.id === id && x.midwife_id === u.id);
          if (!c) err(403, 'Vous ne suivez pas ce profil.');
          this.endFollowUp(c!, u, String(b.message ?? '').split(/\s+/).filter(Boolean).join(' ').slice(0, 300));
          return ok({ ended: true, child: c!.code });
        }
        if (id && b2 === 'slots' && method === 'GET') {
          const c = this.s.children.find((x) => x.id === id && x.midwife_id === u.id);
          if (!c) err(403, 'Vous ne suivez pas ce profil.');
          return ok(this.slots(u, c!, q, err));
        }
        return ok(this.patients(u));
      }

      case 'children': {
        need('PARENT');
        if (method === 'GET' && !id) return ok(myChildren(q.get('closed') === '1').map((c) => this.child(c)));
        if (method === 'POST' && !id) {
          const ci = this.childInput(b);
          if (Object.keys(ci.errors).length) err(400, ci.errors);
          const places: Partial<DChild> = {};
          for (const k of ['country', 'ville', 'commune', 'quartier'] as const) {
            const x = cleanPlace(b[k]);
            if (x && !PLACE_OK.test(x)) err(400, { [k]: ['Utilisez seulement des lettres, des chiffres et des tirets.'] });
            places[k] = k === 'country' ? x || 'Togo' : x;
          }
          return ok(this.child(Object.assign(this.addChildFor(u, ci.data), places)), 201);
        }
        const c = [...myChildren(), ...myChildren(true)].find((x) => x.id === id);
        if (!c) err(404, 'Introuvable.');
        if (b2 === 'stop' && method === 'POST') { if (!c!.closed_at) this.closeFollowup(c!); return ok(this.child(c!)); }
        if (b2 === 'resume' && method === 'POST') { if (c!.closed_at) this.reopenFollowup(c!); return ok(this.child(c!)); }
        if (b2 === 'move' && method === 'POST') {
          const place = (k: string, v: unknown) => {
            const x = cleanPlace(v);
            if (x.length < 2) err(400, { [k]: ['Ce champ est obligatoire.'] });
            if (!PLACE_OK.test(x)) err(400, { [k]: ['Utilisez seulement des lettres, des chiffres et des tirets.'] });
            return x;
          };
          const to: Place = { country: place('country', b.country || 'Togo'), commune: place('commune', b.commune), quartier: place('quartier', b.quartier) };
          if ('ville' in b) {
            const v = cleanPlace(b.ville);
            if (v && !PLACE_OK.test(v)) err(400, { ville: ['Utilisez seulement des lettres, des chiffres et des tirets.'] });
            to.ville = v;
          }
          let on: string | null = null;
          if (b.moved_on) {
            if (!/^\d{4}-\d{2}-\d{2}$/.test(String(b.moved_on))) err(400, { moved_on: ['Date invalide.'] });
            if (Math.abs(daysBetween(t, b.moved_on)) > 366) err(400, { moved_on: ["Choisissez une date proche d'aujourd'hui."] });
            on = b.moved_on;
          }
          const informed = rule(() => this.reportMove(c!, u, to, on, String(b.note ?? '').split(/\s+/).filter(Boolean).join(' ').slice(0, 200)));
          return ok({ ...this.child(c!), informed });
        }
        if (b2 === 'declare_birth' && method === 'POST') {
          // « Mon bébé est né » : le profil de grossesse devient celui de l'enfant (le parcours continue)
          if (c!.stage !== 'GROSSESSE') err(400, { detail: "Ce profil n'est pas un suivi de grossesse." });
          const e = this.validateBirth(b.birth_date);
          if (e) err(400, { birth_date: [e] });
          c!.stage = 'NE'; c!.birth_date = b.birth_date;
          if (String(b.first_name ?? '').trim()) c!.first_name = String(b.first_name).trim().slice(0, 40);
          this.stepsOf(c!).filter((x) => x.category === 'NAISSANCE').forEach((x) => Object.assign(x, { title: 'Naissance', status: 'DONE', date: c!.birth_date, note: 'Naissance indiquée par la famille' }));
          this.cancelPrenatalSteps(c!);
          this.stepsOf(c!).filter((x) => x.category === 'ETAT_CIVIL').forEach((x) => Object.assign(x, { status: 'TO_PLAN', note: 'À préparer avec le centre de santé (fiche pour la mairie)' }));
          this.buildDefaultJourney(c!, u.id, true);
          const twins = this.otherBabies(b).map((name) => this.addTwin(c!, name, u));
          return ok({ ...this.child(c!), twins: twins.map((x) => this.child(x)) });
        }
        if (b2 === 'export' && method === 'GET') {
          this.log(u, 'export', 'child', c!.code);
          return ok({
            export_date: nowIso(), note: "Données fictives de démonstration. Export prévu pour le droit d'accès du parent ou tuteur.",
            profil: this.child(c!), parcours: this.stepsOf(c!).sort(stepOrder).map((x) => this.step(x)),
            rappels: this.s.reminders.filter((r) => r.child_id === c!.id).map((r) => this.reminder(r)),
            orientations: this.s.referrals.filter((r) => r.child_id === c!.id).map((r) => this.referral(r)),
            dossier_naissance: (() => { const r = this.s.births.find((x) => x.child_id === c!.id); return r ? this.birth(r) : null; })(),
            demandes: this.s.requests.filter((r) => r.child_id === c!.id && r.parent_id === u.id).map((r) => this.request(r, u)),
            conversations: this.s.convs.filter((x) => x.child_id === c!.id && x.parent_id === u.id).map((x) => ({ ...this.conversation(x, u), messages: this.convMessages(x).map((m) => this.message(m)) })),
          });
        }
        if (method === 'GET') return ok(this.child(c!));
        if (method === 'PATCH') {
          if ('consent_sharing' in b && b.consent_sharing !== c!.consent_sharing) { c!.consent_sharing = !!b.consent_sharing; c!.consent_date = b.consent_sharing ? nowIso() : null; }
          if (typeof b.first_name === 'string' && b.first_name.trim()) c!.first_name = b.first_name.trim().slice(0, 40);
          // Localisation et structure de suivi indiquées par la famille (miroir de ChildSerializer.validate)
          const places: Record<string, string> = {};
          for (const k of ['country', 'ville', 'commune', 'quartier', 'birth_country', 'birth_ville', 'birth_commune', 'birth_quartier'] as const) {
            if (!(k in b)) continue;
            const v = cleanPlace(b[k]);
            if (v && !PLACE_OK.test(v)) err(400, { [k]: ['Utilisez seulement des lettres, des chiffres et des tirets.'] });
            if (k === 'country' && v.length < 2) err(400, { country: ['Ce champ est obligatoire.'] });
            places[k] = v;
          }
          if ('followed_structure_id' in b && b.followed_structure_id !== null) {
            if (!this.s.structures.some((x) => x.id === Number(b.followed_structure_id) && ['MATERNITE', 'SANTE'].includes(x.kind))) {
              err(400, { followed_structure_id: ['Choisissez un centre de santé, un hôpital ou une clinique de la liste.'] });
            }
          }
          Object.assign(c!, places);
          if ('followed_elsewhere' in b) c!.followed_elsewhere = String(b.followed_elsewhere ?? '').split(/\s+/).filter(Boolean).join(' ').slice(0, 160);
          if ('followed_structure_id' in b) {
            c!.followed_id = b.followed_structure_id === null ? null : Number(b.followed_structure_id);
            if (c!.followed_id) c!.followed_elsewhere = '';
          }
          if (c!.stage === 'GROSSESSE' && b.expected_date) c!.expected_date = b.expected_date;
          if (c!.stage === 'NE' && b.birth_date && b.birth_date !== c!.birth_date) {
            if (this.s.births.some((r) => r.child_id === c!.id)) err(400, { birth_date: ['Un dossier de naissance existe : demandez la correction au centre de santé.'] });
            const e = this.validateBirth(b.birth_date);
            if (e) err(400, { birth_date: [e] });
            this.stepsOf(c!).filter((x) => x.category === 'NAISSANCE' && x.date === c!.birth_date).forEach((x) => (x.date = b.birth_date));
            c!.birth_date = b.birth_date;
          }
          return ok(this.child(c!));
        }
        if (method === 'DELETE') {
          this.log(u, 'delete', 'child', c!.code);
          const refIds = this.s.referrals.filter((r) => r.child_id === c!.id).map((r) => r.id);
          this.s.referrals = this.s.referrals.filter((r) => !refIds.includes(r.id));
          this.s.steps = this.s.steps.filter((x) => x.child_id !== c!.id);
          this.s.reminders = this.s.reminders.filter((x) => x.child_id !== c!.id);
          this.s.births = this.s.births.filter((x) => x.child_id !== c!.id);
          this.s.requests = this.s.requests.filter((x) => x.child_id !== c!.id);
          const convIds = this.s.convs.filter((x) => x.child_id === c!.id).map((x) => x.id);
          this.s.messages = this.s.messages.filter((m) => !convIds.includes(m.conv_id));
          this.s.convs = this.s.convs.filter((x) => !convIds.includes(x.id));
          this.s.tasks = this.s.tasks.filter((x) => x.family_label !== `F-${c!.code}`);
          this.s.children = this.s.children.filter((x) => x.id !== c!.id);
          return ok(null, 204);
        }
        break;
      }

      case 'steps': {
        need('PARENT');
        const childQ = q.get('child');
        if (method === 'GET' && !id) {
          return ok(this.s.steps.filter((x) => mine(x.child_id) && (!childQ || x.child_id === Number(childQ))).sort(stepOrder).map((x) => this.step(x)));
        }
        if (method === 'POST' && !id) {
          if (!mine(Number(b.child))) err(400, { child: ['Enfant introuvable.'] });
          if (!b.title?.trim()) err(400, { title: ['Ce champ est obligatoire.'] });
          const c = this.s.children.find((y) => y.id === Number(b.child))!;
          const x = this.newStep(c, { title: b.title.trim(), category: b.category ?? 'EVEIL', status: b.status ?? 'TO_PLAN', date: b.date || null, time: normTime(b.time), priority: b.priority === 'HAUTE' ? 'HAUTE' : 'NORMALE', place: b.place ?? '', note: b.note ?? '', created_by_id: u.id });
          if (b.with_reminder !== false && x.date && x.date > t) this.scheduleReminder(x, u.sms_reminders ? 'SMS' : 'APP');
          return ok(this.step(x), 201);
        }
        const x = this.s.steps.find((y) => y.id === id && mine(y.child_id));
        if (!x) err(404, 'Introuvable.');
        // Action préparée hors connexion : la décision du professionnel l'emporte (miroir de _check_unchanged, 409)
        if ((b2 === 'confirm_presence' || b2 === 'regularize') && method === 'POST') {
          if (x!.status === 'CANCELLED') err(409, 'Ce rendez-vous a été annulé entre-temps. Consultez votre agenda à jour.');
          if (b.expected_date && String(x!.date ?? '') !== String(b.expected_date)) {
            const who = this.structure(x!.structure_id ?? null)?.name ?? 'la structure';
            const when = x!.date ? x!.date.split('-').reverse().join('/') : 'une date à fixer';
            err(409, `Ce rendez-vous a été déplacé au ${when} par ${who}. Votre action n'a pas été appliquée.`);
          }
        }
        if (b2 === 'confirm_presence' && method === 'POST') {
          if (!['UPCOMING', 'CONFIRMED'].includes(x!.status) || !x!.date || x!.date < t) err(400, { detail: 'Seul un rendez-vous à venir peut être confirmé.' });
          x!.status = 'CONFIRMED';
          return ok(this.step(x!));
        }
        if (b2 === 'regularize' && method === 'POST') {
          const outcome = String(b.outcome ?? '');
          if (outcome !== 'reschedule' && !needsRegularization(x!) && !(outcome === 'not_done' && x!.date && x!.date <= t)) err(400, { detail: "Cet événement n'est pas à régulariser." });
          const req = rule(() => this.regularizeStep(x!, outcome, u, String(b.reason ?? '').slice(0, 300), !!b.want_new));
          return ok({ ...this.step(x!), request: req ? this.request(req, u) : null });
        }
        if (method === 'PATCH') {
          if (x!.confirmed_by_professional) {
            for (const k of ['date', 'time', 'title', 'category', 'place', 'note', 'priority'] as const) {
              if (k in b && (k === 'time' ? normTime(b.time) : b[k]) !== (x![k] ?? null)) err(400, { [k]: [PRO_LOCKED] });
            }
            if ('status' in b && b.status !== x!.status && b.status !== 'DONE') err(400, { status: ["Ce rendez-vous a été fixé par un professionnel : vous pouvez seulement indiquer qu'il est fait."] });
          }
          for (const k of ['title', 'category', 'status', 'date', 'place', 'note', 'priority'] as const) if (k in b) (x as any)[k] = b[k] === '' && k === 'date' ? null : b[k];
          if ('time' in b) x!.time = normTime(b.time);
          this.syncReminders(x!, b.with_reminder !== false);
          return ok(this.step(x!));
        }
        if (method === 'DELETE') {
          if (x!.confirmed_by_professional) err(400, 'Une étape confirmée par un professionnel ne peut pas être supprimée.');
          this.s.steps = this.s.steps.filter((y) => y.id !== x!.id);
          this.s.reminders = this.s.reminders.filter((r) => r.step_id !== x!.id);
          return ok(null, 204);
        }
        break;
      }

      case 'reminders': {
        need('PARENT');
        const childQ = q.get('child');
        const list = this.s.reminders.filter((r) => mine(r.child_id) && (!childQ || r.child_id === Number(childQ)));
        if (b1 === 'read_all' && method === 'POST') {
          let n = 0; list.filter((r) => !r.is_read && r.remind_on <= t).forEach((r) => { r.is_read = true; n++; });
          return ok({ updated: n });
        }
        if (method === 'GET') return ok(list.sort((x, y) => x.remind_on.localeCompare(y.remind_on)).map((r) => this.reminder(r)));
        const r = list.find((x) => x.id === id);
        if (!r) err(404, 'Introuvable.');
        if (method === 'PATCH') { if ('is_read' in b) r!.is_read = !!b.is_read; if (b.channel) r!.channel = b.channel; return ok(this.reminder(r!)); }
        if (method === 'DELETE') { this.s.reminders = this.s.reminders.filter((x) => x.id !== r!.id); return ok(null, 204); }
        break;
      }

      case 'contents': {
        if (method === 'GET' && !id) {
          let list = this.s.contents.slice();
          if (u.role !== 'ADMIN') list = list.filter((c) => c.status === 'VALIDATED');
          for (const k of ['language', 'category', 'status'] as const) { const v = q.get(k); if (v) list = list.filter((c) => c[k] === v); }
          const aud = q.get('audience');
          if (aud) list = list.filter((c) => (c.audience ?? 'ENFANT') === aud);
          const term = q.get('q')?.toLowerCase();
          if (term) list = list.filter((c) => (c.title + ' ' + c.summary).toLowerCase().includes(term));
          if (q.get('audio') === '1') list = list.filter((c) => c.has_audio);
          return ok(list.sort((x, y) => x.title.localeCompare(y.title)).map((c) => this.content(c)));
        }
        need('ADMIN');
        if (method === 'POST' && !id) {
          if (!b.title?.trim() || !b.summary?.trim() || !b.body?.trim()) err(400, { detail: 'Titre, résumé et texte sont obligatoires.' });
          const c: DContent = { id: this.id(), title: b.title.trim(), summary: b.summary.trim(), body: b.body.trim(), category: b.category ?? 'EVEIL', language: b.language ?? 'FR', audience: b.audience === 'GROSSESSE' ? 'GROSSESSE' : 'ENFANT', min_age_months: Number(b.min_age_months ?? 0), max_age_months: Number(b.max_age_months ?? 72), status: 'DRAFT', validated_by_id: null, validated_at: null, has_audio: !!b.has_audio, is_demo: true, updated_at: nowIso() };
          this.s.contents.push(c);
          return ok(this.content(c), 201);
        }
        const c = this.s.contents.find((x) => x.id === id);
        if (!c) err(404, 'Introuvable.');
        if (b2 === 'validate' && method === 'POST') {
          Object.assign(c!, { status: 'VALIDATED', validated_by_id: u.id, validated_at: nowIso() });
          this.log(u, 'validate', 'content', String(c!.id));
          return ok(this.content(c!));
        }
        break;
      }

      case 'voices':
        if (b1 === 'gifts') return this.gifts(method, b2, b, u, err);
        return ok((this.s.voices ?? []).filter((v) => v.language === b1 && v.published).map(({ key, text, audio }) => ({ key, text, audio })));

      case 'videos': {
        const list: Video[] = (this.s.videos ??= [
          ...VIDEOS.map(([title, youtube_id, category, language], i): Video => ({ id: i + 1, title, youtube_id, file_url: '', category, language, audience: 'ENFANT', speaker: '', source: '', theme: '' })),
          ...PREGNANCY_VIDEOS.map(([title, youtube_id, speaker, source, theme], i): Video => ({ id: VIDEOS.length + i + 1, title, youtube_id, file_url: '', category: 'GROSSESSE', language: 'FR', audience: 'GROSSESSE', speaker, source, theme })),
        ]);
        if (!this.s.fileVideo) {
          // Ajoutée une fois ; si l'administration la retire ensuite, elle ne revient pas.
          this.s.fileVideo = true;
          if (!list.some((v) => v.file_url === FILE_VIDEO.file_url)) list.push({ ...FILE_VIDEO, id: Math.max(0, ...list.map((v) => v.id)) + 1 });
          this.save();
        }
        if (method === 'GET') {
          const aud = q.get('audience');
          return ok(aud === 'ENFANT' || aud === 'GROSSESSE' ? list.filter((v) => (v.audience ?? 'ENFANT') === aud) : list);
        }
        need('ADMIN');
        if (method === 'POST') {
          const clean = (k: string) => String(b[k] ?? '').split(/\s+/).filter(Boolean).join(' ');
          const extra = { audience: b.audience === 'GROSSESSE' ? 'GROSSESSE' as const : 'ENFANT' as const, speaker: clean('speaker').slice(0, 120), source: clean('source').slice(0, 120), theme: clean('theme').slice(0, 80) };
          if (extra.audience === 'GROSSESSE') {
            // Conseils aux femmes enceintes : on sait toujours qui parle (médecin, sage-femme) et d'où vient la vidéo.
            if (!extra.speaker && !extra.source) err(400, { speaker: ["Indiquez l'intervenant (médecin, sage-femme) ou la source de la vidéo."] });
            if (!extra.theme) err(400, { theme: ['Indiquez le thème (ex. : alimentation pendant la grossesse).'] });
          }
          const link = String(b.link || b.youtube_id || '').trim();
          const found = /^https?:\/\/(?:(?:www|m|music)\.)?(?:youtube(?:-nocookie)?\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([\w-]{11})(?![\w-])/.exec(link);
          const file = !found && VIDEO_FILE.test(link) ? link : '';
          if (!found && !file) err(400, { youtube_id: ["Collez le lien d'une vidéo YouTube, ou l'adresse d'un fichier vidéo (.mp4 ou .webm)."] });
          if (list.some((v) => (found && v.youtube_id === found[1]) || (file && v.file_url === file))) err(400, { youtube_id: ['Cette vidéo est déjà dans la liste.'] });
          const v: Video = { id: this.id(), title: b.title.trim(), youtube_id: found ? found[1] : null, file_url: file, category: extra.audience === 'GROSSESSE' ? 'GROSSESSE' : b.category, language: b.language, ...extra };
          list.push(v);
          return ok(v, 201);
        }
        if (method === 'DELETE') { this.s.videos = list.filter((v) => v.id !== id); return ok(null, 204); }
        break;
      }

      case 'referrals': {
        need('PARENT', 'SANTE', 'AGENT', 'PRESCOLAIRE', 'SOCIAL', 'SAGE_FEMME', 'MAIRIE', 'ADMIN');
        let list = this.s.referrals.slice();
        if (u.role === 'PARENT') list = list.filter((r) => mine(r.child_id));
        else if (u.role !== 'ADMIN') list = u.structure_id ? list.filter((r) => r.to_id === u.structure_id || r.from_id === u.structure_id) : [];
        if (q.get('direction') === 'in') list = list.filter((r) => r.to_id === u.structure_id);
        if (q.get('direction') === 'out') list = list.filter((r) => r.from_id === u.structure_id);
        const sq = q.get('status');
        if (sq) list = list.filter((r) => sq.split(',').includes(r.status));
        if (method === 'GET' && !id) {
          if (pro) this.log(u, 'list', 'referral');
          return ok(list.sort((x, y) => y.created_at.localeCompare(x.created_at)).map((r) => forViewer(u, this.referral(r))));
        }
        if (method === 'POST' && !id) {
          if (!['SANTE', 'SOCIAL'].includes(u.role) || !u.structure_id) err(403, 'Seuls les centres de santé et services sociaux habilités créent des orientations.');
          const child = this.findChild(b.child_code);
          if (!b.reason || String(b.reason).trim().length < 5) err(400, { reason: ['Indiquez un motif court (sans donnée de diagnostic).'] });
          if (!child) err(400, { child_code: ['Aucun profil ne correspond à ce numéro.'] });
          if (!child!.consent_sharing) err(400, { child_code: ["Le parent n'a pas donné son consentement au partage : l'orientation ne peut pas être créée dans l'application."] });
          const to = this.structure(Number(b.to_structure_id));
          if (!to) err(400, { to_structure_id: ['Service introuvable.'] });
          if (to!.id === u.structure_id) err(400, { to_structure_id: ['Choisissez un autre service que le vôtre.'] });
          return ok(this.referral(this.createReferral(child!, this.structure(u.structure_id)!, to!, String(b.reason).trim(), u)), 201);
        }
        const r = list.find((x) => x.id === id);
        if (!r) err(404, 'Introuvable.');
        if (method === 'GET') { if (pro) this.log(u, 'view', 'referral', r!.reference); return ok(forViewer(u, this.referral(r!))); }
        if (method === 'POST' && b2 && ['receive', 'confirm', 'close'].includes(b2)) {
          if (u.structure_id !== r!.to_id) err(403, 'Seul le service destinataire peut mettre à jour cette orientation.');
          const tr: Record<string, [ReferralStatus, ReferralStatus, 'received_at' | 'confirmed_at' | 'closed_at']> = {
            receive: ['CREATED', 'RECEIVED', 'received_at'], confirm: ['RECEIVED', 'CONFIRMED', 'confirmed_at'], close: ['CONFIRMED', 'CLOSED', 'closed_at'],
          };
          const [exp, next, stamp] = tr[b2];
          if (b2 === 'confirm' && r!.status === 'CREATED') r!.received_at = nowIso();
          else if (r!.status !== exp) err(400, { detail: `Transition impossible depuis le statut ${REF_STATUS[r!.status]}` });
          r!.status = next; r![stamp] = nowIso();
          const st = this.s.steps.find((x) => x.referral_id === r!.id);
          if (st && (next === 'CONFIRMED' || next === 'CLOSED')) Object.assign(st, { status: 'DONE', date: st.date ?? t, note: 'Prise en charge confirmée par le service destinataire' });
          if (b2 === 'confirm') {
            const rc = this.s.children.find((x) => x.id === r!.child_id)!;
            this.notifyFamily(rc.parent_id, r!.to_id, rc.id, 'Prise en charge de votre orientation', `Votre orientation ${r!.reference} est prise en charge par ${this.taker(u)}.`);
            this.remind(rc, 'Une de vos démarches est prise en charge : consultez NUNYA KIDS.');
          }
          this.log(u, b2, 'referral', r!.reference);
          return ok(this.referral(r!));
        }
        break;
      }

      case 'pro': {
        if (b1 !== 'appointments') break;
        need('SANTE', 'SAGE_FEMME');
        const aid = b2 && /^\d+$/.test(b2) ? Number(b2) : null;
        const isMine = (x: DStep) => x.confirmed_by_professional && !x.referral_id && this.s.users.find((y) => y.id === x.created_by_id)?.structure_id === u.structure_id;
        if (method === 'GET') {
          let list = this.s.steps.filter(isMine);
          if (q.get('scope') === 'today') list = list.filter((x) => x.date === t);
          return ok(list.sort(stepOrder).map((x) => this.step(x, true)));
        }
        if (method === 'POST' && !aid) {
          const child = this.findChild(b.child_code);
          if (!child) err(400, { child_code: ['Aucun profil ne correspond à ce numéro.'] });
          if (!child!.consent_sharing) err(400, { child_code: ['Consentement du parent requis pour inscrire ce rendez-vous.'] });
          if (!b.date) err(400, { date: ['Indiquez la date du rendez-vous.'] });
          if (!CATEGORY[b.category as Category]) err(400, { category: ['Catégorie invalide.'] });
          if (child!.stage === 'GROSSESSE' && b.category !== 'PRENATAL') err(400, { category: ['Pour un suivi de grossesse, choisissez « Suivi de grossesse ».'] });
          if (child!.stage !== 'GROSSESSE' && b.category === 'PRENATAL') err(400, { category: ['Ce profil concerne un enfant déjà né.'] });
          const st = this.structure(u.structure_id)!;
          const place = b.place || st.name;
          const fields = { date: b.date, time: normTime(b.time), priority: b.priority === 'HAUTE' ? 'HAUTE' as const : 'NORMALE' as const, status: 'UPCOMING' as StepStatus, confirmed_by_professional: true, created_by_id: u.id, structure_id: st.id };
          let x = this.s.steps.find((y) => y.child_id === child!.id && y.category === b.category && y.status === 'TO_PLAN');
          if (x) Object.assign(x, { title: b.title || x.title, place: x.place || place, note: b.note ?? x.note, ...fields });
          else x = this.newStep(child!, { title: b.title, category: b.category, place, note: b.note ?? '', ...fields });
          this.syncReminders(x);
          this.log(u, 'create', 'appointment', child!.code);
          return ok(this.step(x, true), 201);
        }
        const x = this.s.steps.find((y) => y.id === aid && isMine(y));
        if (!x) err(404, 'Introuvable.');
        if (method === 'PATCH') {
          const old = { date: x!.date, time: x!.time ?? null, place: x!.place, status: x!.status };
          for (const k of ['status', 'date', 'note', 'place', 'priority'] as const) if (k in b) (x as any)[k] = b[k];
          if ('time' in b) x!.time = normTime(b.time);
          const moved = x!.date !== old.date || (x!.time ?? null) !== old.time || x!.place !== old.place;
          // La présence confirmée (ou le report demandé) valait pour l'ancien rendez-vous : la famille confirme le nouveau.
          if (moved && !('status' in b) && (old.status === 'CONFIRMED' || old.status === 'POSTPONED')) x!.status = 'UPCOMING';
          this.syncReminders(x!);
          if (moved || (x!.status === 'CANCELLED' && old.status !== 'CANCELLED')) {
            this.remind(this.s.children.find((c) => c.id === x!.child_id)!, 'Un de vos rendez-vous a changé : consultez NUNYA KIDS.');
          }
          this.log(u, 'update', 'appointment', this.s.children.find((c) => c.id === x!.child_id)!.code);
          return ok(this.step(x!, true));
        }
        break;
      }

      case 'births': {
        need('PARENT', 'SANTE', 'MAIRIE', 'ADMIN');
        let list = this.s.births.slice();
        if (u.role === 'PARENT') list = list.filter((r) => mine(r.child_id));
        else if (u.role === 'SANTE') list = list.filter((r) => r.health_id === u.structure_id);
        else if (u.role === 'MAIRIE') list = list.filter((r) => r.mairie_id === u.structure_id && r.status !== 'REGISTERED');
        if (method === 'GET' && !id) {
          if (pro) this.log(u, 'list', 'birth');
          return ok(list.sort((x, y) => y.updated_at.localeCompare(x.updated_at)).map((r) => forViewer(u, this.birth(r, u))));
        }
        if (method === 'POST' && !id) {
          if (u.role !== 'SANTE' || !u.structure_id) err(403, 'Seul un centre de santé déclare une naissance.');
          const child = this.findChild(b.child_code);
          if (!child) err(400, { child_code: ['Aucun profil ne correspond à ce numéro.'] });
          if (!child!.consent_sharing) err(400, { child_code: ['Consentement de la famille requis pour préparer la fiche de naissance.'] });
          if (this.s.births.some((r) => r.child_id === child!.id)) err(400, { child_code: ['Une fiche de naissance existe déjà pour ce profil.'] });
          const e = this.validateBirth(b.birth_date);
          if (e) err(400, { birth_date: [e] });
          let mairie: Structure | null = null;
          if (b.mairie_id) {
            mairie = this.s.structures.find((x) => x.id === Number(b.mairie_id) && x.kind === 'MAIRIE') ?? null;
            if (!mairie) err(400, { mairie_id: ['Mairie introuvable.'] });
          }
          const place = String(b.birth_place ?? '').trim() || this.structure(u.structure_id)!.name;
          const rec = rule(() => this.recordBirth(child!, b.birth_date, String(b.first_name ?? '').trim().slice(0, 40), place, u, mairie, this.otherBabies(b)));
          return ok(this.birth(rec), 201);
        }
        const r = list.find((x) => x.id === id);
        if (!r) err(404, 'Introuvable.');
        if (method === 'GET') return ok(forViewer(u, this.birth(r!, u)));
        if (b2 === 'transmit' && method === 'POST') {
          if (u.role !== 'SANTE' || r!.status !== 'REGISTERED') err(400, { detail: 'Transmission impossible.' });
          const mairie = this.s.structures.find((x) => x.id === Number(b.mairie_id) && x.kind === 'MAIRIE') ?? null;
          rule(() => this.transmitBirth(r!, u, mairie));
          this.log(u, 'transmit', 'birth', r!.reference);
          return ok(this.birth(r!));
        }
        if (b2 === 'advance' && method === 'POST') {
          if (u.role !== 'MAIRIE' || r!.mairie_id !== u.structure_id) err(403, 'Seule la mairie destinataire met à jour ce dossier.');
          if (!b3 || !BIRTH_TRANSITIONS[b3]) err(400, { detail: 'Action inconnue.' });
          rule(() => this.advanceBirth(r!, b3, u, String(b.note ?? '').slice(0, 240)));
          return ok(this.birth(r!, u));
        }
        if (b2 === 'provided' && method === 'POST') {
          if (u.role !== 'PARENT') err(403, "Vous n'avez pas la permission d'effectuer cette action.");
          if (r!.status !== 'INCOMPLETE') err(400, { detail: "Aucune information n'est demandée pour ce dossier." });
          r!.status = 'PROCESSING';
          this.addHistory(r!, 'PROCESSING', u, 'Informations fournies par la famille. ' + String(b.note ?? '').slice(0, 200));
          return ok(this.birth(r!));
        }
        break;
      }

      case 'requests': {
        need('PARENT', 'SANTE', 'PRESCOLAIRE', 'SOCIAL', 'SAGE_FEMME', 'MAIRIE', 'ADMIN');
        let list = this.s.requests.slice();
        if (u.role === 'PARENT') list = list.filter((r) => r.parent_id === u.id);
        else if (u.role !== 'ADMIN') list = list.filter((r) => r.to_id === u.structure_id);
        const kq = q.get('kind'); if (kq) list = list.filter((r) => kq.split(',').includes(r.kind));
        const sq = q.get('status'); if (sq) list = list.filter((r) => sq.split(',').includes(r.status));
        if (method === 'GET' && !id) {
          if (pro) this.log(u, 'list', 'request');
          return ok(list.sort((x, y) => y.created_at.localeCompare(x.created_at)).map((r) => forViewer(u, this.request(r, u))));
        }
        if (method === 'POST' && !id) {
          if (u.role !== 'PARENT') err(403, 'Les demandes sont envoyées par les familles.');
          const kind = b.kind as RequestKind;
          if (!REQUEST_TARGETS[kind]) err(400, { kind: ['Type de demande invalide.'] });
          const to = this.structure(Number(b.to_structure_id));
          if (!to || !REQUEST_TARGETS[kind].includes(to.kind)) err(400, { to_structure_id: ['Choisissez un service adapté à cette demande.'] });
          let child: DChild | null = null;
          if (b.child) {
            child = myChildren().find((c) => c.id === Number(b.child)) ?? null;
            if (!child) err(400, { child: ['Profil introuvable.'] });
          }
          if (kind === 'SUIVI') {
            // Demande de suivi par une sage-femme : un profil, une seule demande en cours à la fois
            if (!child || child.closed_at) err(400, { child: ['Choisissez le profil à suivre.'] });
            if (this.s.requests.some((r) => r.child_id === child!.id && r.kind === 'SUIVI' && OPEN_REQUESTS.includes(r.status))) err(400, { detail: 'Une demande de suivi est déjà en cours pour ce profil.' });
            const r = this.createRequest({ parent: u, to: to!, kind, category: child!.stage === 'GROSSESSE' ? 'Suivi de grossesse' : "Suivi de l'enfant", child, message: String(b.message ?? '').trim().slice(0, 400), contact: String(b.contact ?? '').trim().slice(0, 60) });
            return ok(this.request(r, u), 201);
          }
          if (kind === 'INSCRIPTION') {
            if (!child || child.stage === 'GROSSESSE') err(400, { child: ["Choisissez l'enfant à inscrire."] });
            if (!to!.in_directory) err(400, { to_structure_id: ['Structure absente du répertoire.'] });
          }
          const category = String(b.category ?? '').trim().slice(0, 60);
          if (!category) err(400, { category: ['Précisez le type de besoin.'] });
          const r = this.createRequest({ parent: u, to: to!, kind, category, child, message: String(b.message ?? '').trim().slice(0, 400), contact: String(b.contact ?? '').trim().slice(0, 60) });
          return ok(this.request(r, u), 201);
        }
        const r = list.find((x) => x.id === id);
        if (!r) err(404, 'Introuvable.');
        if (method === 'GET') return ok(forViewer(u, this.request(r!, u)));
        if (b2 === 'advance' && method === 'POST') {
          if (u.role === 'PARENT' || r!.to_id !== u.structure_id) err(403, 'Seul le service destinataire traite cette demande.');
          if (!b3 || !REQUEST_TRANSITIONS[b3]) err(400, { detail: 'Action inconnue.' });
          if (r!.kind === 'SUIVI' && ['progress', 'resolve'].includes(b3) && u.role !== 'SAGE_FEMME') err(403, 'Seule une sage-femme accepte une demande de suivi.');
          rule(() => this.advanceRequest(r!, b3, u, String(b.reply ?? '')));
          return ok(this.request(r!, u));
        }
        break;
      }

      case 'conversations': {
        need('PARENT', 'SANTE', 'PRESCOLAIRE', 'SOCIAL', 'SAGE_FEMME', 'MAIRIE');
        const family = u.role === 'PARENT';
        const list = this.s.convs.filter((c) => (family ? c.parent_id === u.id : c.structure_id === u.structure_id));
        if (method === 'GET' && !id) return ok(list.sort((x, y) => y.updated_at.localeCompare(x.updated_at)).map((c) => this.conversation(c, u)));
        if (method === 'POST' && !id) {
          if (!family) err(403, 'Une conversation est ouverte par la famille.');
          const st = this.s.structures.find((x) => x.id === Number(b.structure_id) && MESSAGING_KINDS.includes(x.kind));
          if (!st) err(400, { structure_id: ['Choisissez un service.'] });
          const body = String(b.body ?? '').trim();
          const subject = String(b.subject ?? '').trim().slice(0, 120);
          if (body.length < 2 || !subject) err(400, { body: ['Indiquez un sujet et votre message.'] });
          const child = b.child ? myChildren().find((c) => c.id === Number(b.child)) ?? null : null;
          const cv: DConv = { id: this.id(), parent_id: u.id, structure_id: st!.id, child_id: child?.id ?? null, subject, created_at: nowIso(), updated_at: nowIso() };
          this.s.convs.push(cv);
          this.s.messages.push({ id: this.id(), conv_id: cv.id, sender_id: u.id, from_family: true, kind: 'TEXT', body: body.slice(0, 1000), step_id: null, read_at: null, created_at: nowIso() });
          return ok(this.conversation(cv, u), 201);
        }
        const cv = list.find((x) => x.id === id);
        if (!cv) err(404, 'Introuvable.');
        if (method === 'GET' && !b2) return ok(this.conversation(cv!, u));
        if (b2 === 'messages' && method === 'GET') {
          // Les messages de l'autre partie deviennent « lus »
          this.convMessages(cv!).filter((m) => m.from_family === !family && !m.read_at).forEach((m) => (m.read_at = nowIso()));
          if (pro) this.log(u, 'view', 'conversation', String(cv!.id));
          return ok(this.convMessages(cv!).map((m) => this.message(m)));
        }
        if (b2 === 'send' && method === 'POST') {
          const body = String(b.body ?? '').trim();
          if (!body) err(400, { body: ['Message vide.'] });
          const m: DMessage = { id: this.id(), conv_id: cv!.id, sender_id: u.id, from_family: family, kind: 'TEXT', body: body.slice(0, 1000), step_id: null, read_at: null, created_at: nowIso() };
          this.s.messages.push(m);
          cv!.updated_at = nowIso();
          const c = cv!.child_id ? this.s.children.find((x) => x.id === cv!.child_id) : null;
          if (!family && c) this.remind(c, 'Vous avez reçu un nouveau message dans NUNYA KIDS.');
          return ok(this.message(m), 201);
        }
        if (b2 === 'propose' && method === 'POST') {
          if (family || !['SANTE', 'SAGE_FEMME'].includes(u.role)) err(403, 'Seuls la sage-femme et le centre de santé fixent un rendez-vous ici.');
          const errors: Record<string, string[]> = {};
          if (!String(b.title ?? '').trim()) errors['title'] = ['Ce champ est obligatoire.'];
          if (!['PRENATAL', 'CONSULTATION', 'VACCINATION', 'NUTRITION'].includes(b.category)) errors['category'] = ['Choix invalide.'];
          if (!b.date || !/^\d{4}-\d{2}-\d{2}$/.test(b.date)) errors['date'] = ['Indiquez une date valide.'];
          else if (b.date < t) errors['date'] = ['Choisissez une date à venir.'];
          if (Object.keys(errors).length) err(400, errors);
          const c = cv!.child_id ? this.s.children.find((x) => x.id === cv!.child_id) : null;
          if (c && c.stage === 'GROSSESSE' && b.category !== 'PRENATAL') err(400, { category: ['Pour un suivi de grossesse, choisissez « Suivi de grossesse ».'] });
          const dur = b.duration == null || b.duration === '' ? null : Number(b.duration);
          if (dur !== null && (!Number.isInteger(dur) || dur < sched.MIN_DURATION || dur > sched.MAX_DURATION)) err(400, { duration: [`Entre ${sched.MIN_DURATION} et ${sched.MAX_DURATION} minutes.`] });
          const time = normTime(b.time);
          if (time) {
            // Pas de chevauchement : ni avec les rendez-vous déjà fixés par cette personne, ni avec ceux de la patiente.
            const length = dur ?? sched.DURATION;
            if (sched.toMin(time) + length > 24 * 60) err(400, { time: ['Le rendez-vous doit se terminer avant minuit.'] });
            const busy = this.occupied(u, b.date, c ?? null).map(([a, e]) => [a, e] as sched.Interval);
            const clash = sched.conflict(busy, time, length);
            if (clash) {
              const free = sched.freeSlots(busy, { duration: length, limit: 1, notBefore: b.date === t ? hm() : null });
              const hint = free.length ? ` Prochain créneau libre ce jour-là : ${free[0][0]}.` : ' Plus de créneau libre ce jour-là.';
              err(400, { time: [`Ce créneau touche un rendez-vous déjà fixé (${clash[0]} – ${clash[1]}) : il faut ${sched.BUFFER} min de battement entre deux rendez-vous.${hint}`] });
            }
          }
          const x = rule(() => this.proposeAppointment(cv!, u, { title: String(b.title).trim().slice(0, 120), category: b.category, date: b.date, time, place: String(b.place ?? '').trim().slice(0, 120), duration: dur }));
          return ok(this.step(x), 201);
        }
        break;
      }

      case 'ussd': {
        if (b1 !== 'simulate' || method !== 'POST') break;
        if (u.role !== 'PARENT') err(403, 'La simulation USSD concerne les familles.');
        return ok(this.ussd(u, b));
      }

      case 'tasks': {
        need('AGENT');
        const list = this.s.tasks.filter((x) => x.agent_id === u.id);
        if (method === 'GET') return ok(list.sort((x, y) => taskOrder(x) - taskOrder(y)).map((x) => this.task(x)));
        const x = list.find((y) => y.id === id);
        if (!x) err(404, 'Introuvable.');
        if (method === 'PATCH' && b.status) { x!.status = b.status; return ok(this.task(x!)); }
        break;
      }

      case 'admin': {
        need('ADMIN');
        if (b1 === 'users') {
          const uid = b2 && /^\d+$/.test(b2) ? Number(b2) : null;
          if (method === 'GET') return ok(this.s.users.slice().sort((x, y) => x.role.localeCompare(y.role) || x.username.localeCompare(y.username)).map((x) => this.user(x)));
          if (method === 'POST' && !uid) return ok(this.createProAccount(b, u), 201);
          const target = this.s.users.find((x) => x.id === uid);
          if (!target) err(404, 'Introuvable.');
          if (b3 === 'toggle_active' && method === 'POST') {
            if (target!.id === u.id) err(400, { detail: 'Vous ne pouvez pas désactiver votre propre compte.' });
            target!.is_active = !target!.is_active;
            this.log(u, 'toggle_active', 'user', target!.username);
            return ok(this.user(target!));
          }
        }
        if (b1 === 'voices' && method === 'POST') {
          const all = (this.s.voices ??= []);
          if (b2 === 'link') return ok({ token: b.language });
          if (b2 === 'publish') {
            const ready = all.filter((v) => v.language === b.language && !v.published && b.versions[v.key] === v.version);
            this.s.voices = all.filter((v) => !(v.published && ready.some((r) => r.key === v.key && r.language === v.language)));
            for (const v of ready) v.published = true;
            this.log(u, 'validate', 'voice', `${b.language} (${ready.length})`);
            return ok({ published: ready.length });
          }
          this.s.voices = all.filter((v) => v.language !== b.language || v.key !== b.key);
          this.log(u, 'delete', 'voice', `${b.language} ${b.key}`);
          return ok(null, 204);
        }
        if (b1 === 'collect') { const r = this.collectAdmin(b2, method, q, b, u); this.save(); return r; }
        if (b1 === 'voice-gifts') return this.giftsAdmin(method, b2, b3, q, b, u, err);
        if (b1 === 'reviews') {
          const all = (this.s.reviews ??= []);
          if (method === 'GET') {
            return ok(all.slice().sort((x, y) => y.updated_at.localeCompare(x.updated_at)).slice(0, 200)
              .map((r) => ({ ...this.review(r, u), structure: { id: r.structure_id, name: this.structure(r.structure_id)?.name ?? '' } })));
          }
          const r = all.find((x) => x.id === Number(b2));
          if (method !== 'POST' || !r || !['hide', 'show'].includes(b3)) err(400, { detail: 'Avis ou action inconnus.' });
          r!.hidden = b3 === 'hide';
          r!.updated_at = nowIso();
          this.log(u, b3, 'review', String(r!.id));
          return ok(this.review(r!, u));
        }
        if (b1 === 'impact' && method === 'GET') return ok(this.impact());
        if (b1 === 'access-logs' && method === 'GET') {
          return ok(this.s.logs.slice(0, 100).map((l): AccessLog => {
            const x = this.s.users.find((y) => y.id === l.user_id)!;
            return { id: l.id, user_name: x?.display_name ?? '?', user_role: x ? ROLE_LABEL[x.role] : '', action: l.action, action_label: ACTION_LABEL[l.action] ?? l.action, resource: l.resource, resource_label: RESOURCE_LABEL[l.resource] ?? l.resource, object_ref: l.object_ref, created_at: l.created_at };
          }));
        }
        break;
      }
    }
    return err(404, 'Point d’accès inconnu dans la démo.');
  }

  /** Miroir de VoiceGiftsView (core/voices.py) : dons de voix des familles, accord explicite, rejeu sans doublon. */
  private gifts(method: string, idPart: string | undefined, b: any, u: DUser, err: (s: number, d: unknown) => never) {
    if (u.role !== 'PARENT') err(403, "Le don de voix depuis l'assistant est réservé aux familles.");
    const all = (this.s.gifts ??= []);
    const out = (g: DGift): VoiceGift => { const { user_id, ...rest } = g; return { ...rest, status_label: GIFT_LABEL[g.status] }; };
    if (method === 'GET') return { status: 200, body: all.filter((g) => g.user_id === u.id).map(out) };
    if (method === 'DELETE') {
      const before = all.length;
      this.s.gifts = all.filter((g) => !(g.id === Number(idPart) && g.user_id === u.id));
      if (this.s.gifts.length === before) err(404, 'Introuvable.');
      return { status: 204, body: null };
    }
    if (method !== 'POST') err(405, 'Méthode non autorisée.');
    if (typeof b.client_id !== 'string' || !/^[A-Za-z0-9_-]{8,64}$/.test(b.client_id)) err(400, { client_id: ["Identifiant d'envoi invalide."] });
    const found = all.find((g) => g.user_id === u.id && g.client_id === b.client_id);
    if (found) return { status: 200, body: out(found) };
    if (b.adult !== true) err(400, { adult: ['Le don de voix est réservé aux personnes de 18 ans ou plus.'] });
    if (b.consent !== true) err(400, { consent: ['Votre accord est nécessaire pour donner votre voix.'] });
    if (!['EWE', 'KBP'].includes(b.language)) err(400, { language: ['Langue inconnue.'] });
    if (!(b.key in PHRASES)) err(400, { key: ['Phrase inconnue.'] });
    if (typeof (b.text ?? '') !== 'string' || (b.text ?? '').length > 400) err(400, { text: ['Texte trop long.'] });
    if (typeof b.audio !== 'string' || !/^data:audio\/[a-z0-9.+-]+(;[^,;]+)*;base64,./.test(b.audio)) err(400, { audio: ["Ce son n'est pas accepté. Il doit être court (30 secondes au plus)."] });
    const now = nowIso();
    const g: DGift = {
      id: this.id(), client_id: b.client_id, user_id: u.id, language: b.language, key: b.key, text: String(b.text ?? '').trim().replace(/\s+/g, ' '),
      duration_ms: Number.isInteger(b.duration_ms) && b.duration_ms > 0 ? b.duration_ms : null, status: 'NEW',
      training: b.training === true, recorded_at: typeof b.recorded_at === 'string' && b.recorded_at < now ? b.recorded_at : now, created_at: now,
    };
    all.unshift(g);
    this.log(u, 'create', 'voice', `don ${g.language} ${g.key}`);
    return { status: 201, body: out(g) };
  }

  /** Miroir de AdminVoiceGiftsView : « local:… » = le son est dans IndexedDB de ce navigateur. */
  private giftsAdmin(method: string, idPart: string | undefined, action: string | undefined, q: URLSearchParams, b: any, u: DUser, err: (s: number, d: unknown) => never) {
    const all = (this.s.gifts ??= []);
    const out = (g: DGift): VoiceGift => { const { user_id, ...rest } = g; return { ...rest, status_label: GIFT_LABEL[g.status], audio: `local:${g.client_id}` }; };
    if (method === 'GET') {
      const language = q.get('language') ?? '';
      if (!['EWE', 'KBP'].includes(language)) err(400, { language: ['Langue inconnue.'] });
      this.log(u, 'list', 'voice', `dons ${language}`);
      return { status: 200, body: all.filter((g) => g.language === language).slice(0, 100).map(out) };
    }
    const g = all.find((x) => x.id === Number(idPart));
    if (!g) err(404, 'Introuvable.');
    if (action === 'delete') {
      this.s.gifts = all.filter((x) => x !== g);
      this.log(u, 'delete', 'voice', `don ${g!.id}`);
      return { status: 204, body: null };
    }
    if (action === 'keep' || action === 'reject') {
      g!.status = action === 'keep' ? 'KEPT' : 'REJECTED';
      this.log(u, 'update', 'voice', `don ${g!.id}`);
      return { status: 200, body: out(g!) };
    }
    if (action === 'use') {
      if (g!.status === 'REJECTED') err(400, { detail: 'Ce don a été écarté.' });
      if (typeof b.audio !== 'string' || !b.audio.startsWith('data:audio/')) err(400, { detail: "Le son de ce don n'est pas sur ce navigateur." });
      const voices = (this.s.voices ??= []);
      this.s.voices = voices.filter((v) => !(v.language === g!.language && v.key === g!.key && !v.published));
      this.s.voices.push({ language: g!.language, key: g!.key, text: g!.text, audio: b.audio, speaker: "Don d'une famille", published: false, version: String(Date.now()) });
      g!.status = 'KEPT';
      this.log(u, 'update', 'voice', `${g!.language} ${g!.key}`);
      return { status: 200, body: { key: g!.key } };
    }
    return err(404, 'Point d’accès inconnu dans la démo.');
  }

  /** Miroir de core/voices.py. Le lien contient seulement la langue : les enregistrements restent dans ce navigateur. */
  private voiceStudio(language: string, method: string, b: any) {
    const all = (this.s.voices ??= []);
    if (method === 'GET') {
      const rows = all.filter((v) => v.language === language).sort((x, y) => Number(y.published) - Number(x.published));
      return { language, phrases: [...new Map(rows.map((v) => [v.key, v])).values()] };
    }
    if (b.audio && !b.audio.startsWith('data:audio/')) throw new ApiError(400, { audio: ["Ce son n'est pas accepté. Il doit être court (30 secondes au plus)."] });
    const same = (v: VoicePhrase & { language: string }) => v.language === language && v.key === b.key;
    let draft = all.find((v) => same(v) && !v.published);
    if (!draft) {
      draft = { text: '', audio: '', speaker: '', ...all.find(same), language, key: b.key, published: false, version: '' };
      all.push(draft);
    }
    if (b.audio || !draft.speaker) draft.speaker = b.speaker;
    if (b.audio) draft.audio = b.audio;
    if (b.text !== undefined) draft.text = b.text.trim();
    draft.version = String(Date.now());
    this.save();
    return draft;
  }

  // ---------- « Prêter ma voix » (miroir de core/collect.py)
  private votes(item: { rid?: number; sid?: number }) {
    const mine = (this.s.collect?.reviews ?? []).filter((r) => (item.rid ? r.rid === item.rid : r.sid === item.sid));
    const ok = mine.filter((r) => r.agree).length;
    return { ok, ko: mine.length - ok };
  }
  private collectStatus(v: { ok: number; ko: number }) {
    return v.ok >= 2 && v.ok > v.ko ? 'valide' : v.ko >= 2 && v.ko > v.ok ? 'ecarte' : 'attente';
  }
  private collectSentence(s: DCollect['sentences'][number]) { return { id: s.id, text: s.text, french: s.french, key: s.key }; }
  private collectStats() {
    const c = this.s.collect;
    const out: Record<string, unknown> = {};
    for (const l of ['EWE', 'KBP']) {
      const recs = (c?.recordings ?? []).filter((r) => r.language === l);
      out[l] = {
        contributors: (c?.people ?? []).filter((p) => p.language === l).length,
        sentences: (c?.sentences ?? []).filter((s) => s.language === l).length,
        recordings: recs.length,
        validated: recs.filter((r) => this.collectStatus(this.votes({ rid: r.id })) === 'valide').length,
      };
    }
    return out;
  }
  private collectText(b: any, name: string, required = true, size = 200) {
    const value = String(b?.[name] ?? '').split(/\s+/).filter(Boolean).join(' ');
    if (required && value.length < 2) throw new ApiError(400, { [name]: ['Écrivez au moins quelques mots.'] });
    if (value.length > size) throw new ApiError(400, { [name]: [`${size} caractères au plus.`] });
    if (/https?:|www\.|@|\.(com|org|net|tg)\b/i.test(value)) throw new ApiError(400, { [name]: ["Pas d'adresse internet ni de courriel."] });
    return value;
  }
  private collect(seg: string[], method: string, query: URLSearchParams, b: any, secret: string | null): { status: number; body: unknown } {
    const c = (this.s.collect ??= { people: [], sentences: [], recordings: [], reviews: [] });
    const lang = (v: unknown) => { if (v !== 'EWE' && v !== 'KBP') throw new ApiError(400, { language: ['Langue inconnue.'] }); return v; };
    const [what] = seg;
    if (what === 'stats') return { status: 200, body: this.collectStats() };
    if (what === 'join' && method === 'POST') {
      if (b.adult !== true) throw new ApiError(400, { adult: ['Cette page est réservée aux personnes de 18 ans ou plus.'] });
      if (b.consent !== true) throw new ApiError(400, { consent: ['Votre accord est nécessaire pour participer.'] });
      const p = { id: this.id(), secret: crypto.randomUUID(), language: lang(b.language), name: this.collectText(b, 'name', false, 40), training: b.training === true, created_at: nowIso() };
      c.people.push(p);
      return { status: 201, body: { secret: p.secret, ...this.collectProfile(p) } };
    }
    const me = secret ? c.people.find((p) => p.secret === secret) : undefined;
    if (!me) throw new ApiError(401, { detail: 'Ouvrez à nouveau la page « Prêter ma voix » pour participer.' });
    const notMine = <T extends { cid: number; language: string }>(x: T) => x.cid !== me.id && x.language === me.language;
    const rejected = (v: { ok: number; ko: number }) => this.collectStatus(v) === 'ecarte';
    if (what === 'me') {
      if (method === 'DELETE') {
        const sids = c.sentences.filter((s) => s.cid === me.id).map((s) => s.id);
        const rids = c.recordings.filter((r) => r.cid === me.id || sids.includes(r.sid)).map((r) => r.id);
        c.people = c.people.filter((p) => p !== me);
        c.sentences = c.sentences.filter((s) => !sids.includes(s.id));
        c.recordings = c.recordings.filter((r) => !rids.includes(r.id));
        c.reviews = c.reviews.filter((r) => r.cid !== me.id && !rids.includes(r.rid!) && !sids.includes(r.sid!));
        return { status: 204, body: null };
      }
      if (method === 'PATCH') {
        if ('training' in b) me.training = b.training === true;
        if ('language' in b) me.language = lang(b.language);
        if ('name' in b) me.name = this.collectText(b, 'name', false, 40);
      }
      return { status: 200, body: this.collectProfile(me) };
    }
    if (what === 'next') {
      const task = query.get('task');
      if (task === 'read') {
        const list = c.sentences.filter((s) => notMine(s) && !rejected(this.votes({ sid: s.id })) && !c.recordings.some((r) => r.sid === s.id && r.cid === me.id));
        const reads = (s: { id: number }) => c.recordings.filter((r) => r.sid === s.id).length;
        const least = Math.min(...list.map(reads));
        const pool = list.filter((s) => reads(s) === least);
        const s = pool[Math.floor(Math.random() * pool.length)];
        return { status: 200, body: { sentence: s ? this.collectSentence(s) : null } };
      }
      if (task === 'review') {
        const undecided = (v: { ok: number; ko: number }) => this.collectStatus(v) === 'attente';
        const recs = c.recordings.filter((r) => notMine(r) && undecided(this.votes({ rid: r.id })) && !c.reviews.some((v) => v.cid === me.id && v.rid === r.id));
        const r = recs[Math.floor(Math.random() * recs.length)];
        if (r) return { status: 200, body: { type: 'recording', id: r.id, audio: r.audio, sentence: this.collectSentence(c.sentences.find((s) => s.id === r.sid)!) } };
        const sents = c.sentences.filter((s) => notMine(s) && undecided(this.votes({ sid: s.id })) && !c.reviews.some((v) => v.cid === me.id && v.sid === s.id));
        const s = sents[Math.floor(Math.random() * sents.length)];
        return { status: 200, body: s ? { type: 'sentence', id: s.id, sentence: this.collectSentence(s) } : { type: null } };
      }
      if (task === 'write') {
        const done = new Set(c.sentences.filter((s) => s.language === me.language && s.key && !rejected(this.votes({ sid: s.id }))).map((s) => s.key));
        return { status: 200, body: { keys: COLLECT_KEYS.filter((k) => !done.has(k)) } };
      }
      throw new ApiError(400, { task: ['Tâche inconnue.'] });
    }
    if (method !== 'POST') throw new ApiError(404, { detail: 'Introuvable.' });
    if (what === 'sentences') {
      const key = b.key || '';
      if (key && !COLLECT_KEYS.includes(key)) throw new ApiError(400, { key: ['Phrase inconnue.'] });
      const text = this.collectText(b, 'text');
      if (c.sentences.some((s) => s.language === me.language && s.text.toLowerCase() === text.toLowerCase())) {
        throw new ApiError(400, { text: ['Cette phrase a déjà été proposée. Merci, essayez-en une autre.'] });
      }
      const s = { id: this.id(), cid: me.id, language: me.language, text, french: this.collectText(b, 'french', false), key, created_at: nowIso() };
      c.sentences.unshift(s);
      return { status: 201, body: this.collectSentence(s) };
    }
    if (what === 'recordings') {
      const s = c.sentences.find((x) => x.id === Number(b.sentence) && x.language === me.language);
      if (!s) throw new ApiError(400, { sentence: ['Phrase introuvable.'] });
      if (typeof b.audio !== 'string' || !b.audio.startsWith('data:audio/')) throw new ApiError(400, { audio: ["Ce son n'est pas accepté. Il doit être court (30 secondes au plus)."] });
      const old = c.recordings.find((r) => r.cid === me.id && r.sid === s.id);
      if (!old && c.recordings.length >= DEMO_MAX_RECORDINGS) throw new ApiError(400, { audio: [`Démonstration : ${DEMO_MAX_RECORDINGS} voix au plus dans ce navigateur.`] });
      const r = old ?? { id: this.id(), cid: me.id, sid: s.id, language: me.language, audio: '', created_at: '' };
      Object.assign(r, { audio: b.audio, created_at: nowIso() });
      if (old) c.reviews = c.reviews.filter((v) => v.rid !== r.id);
      else c.recordings.unshift(r);
      return { status: 201, body: { id: r.id } };
    }
    if (what === 'reviews') {
      if (typeof b.agree !== 'boolean') throw new ApiError(400, { agree: ['Oui ou non.'] });
      const rec = b.recording ? c.recordings.find((r) => r.id === Number(b.recording) && notMine(r)) : undefined;
      const sen = !b.recording && b.sentence ? c.sentences.find((s) => s.id === Number(b.sentence) && notMine(s)) : undefined;
      if (!rec && !sen) throw new ApiError(400, { detail: 'Élément introuvable.' });
      if (c.reviews.some((v) => v.cid === me.id && (rec ? v.rid === rec.id : v.sid === sen!.id))) throw new ApiError(400, { detail: 'Vous avez déjà donné votre avis.' });
      c.reviews.push({ cid: me.id, agree: b.agree, ...(rec ? { rid: rec.id } : { sid: sen!.id }) });
      return { status: 201, body: null };
    }
    throw new ApiError(404, { detail: 'Introuvable.' });
  }
  private collectProfile(p: DCollect['people'][number]) {
    const c = this.s.collect!;
    const recs = c.recordings.filter((r) => r.cid === p.id);
    return {
      language: p.language, name: p.name, training: p.training, recordings: recs.length,
      sentences: c.sentences.filter((s) => s.cid === p.id).length, reviews: c.reviews.filter((r) => r.cid === p.id).length,
      validated: recs.filter((r) => this.collectStatus(this.votes({ rid: r.id })) === 'valide').length,
    };
  }
  private collectAdmin(action: string | undefined, method: string, query: URLSearchParams, b: any, u: DUser): { status: number; body: unknown } {
    const c = (this.s.collect ??= { people: [], sentences: [], recordings: [], reviews: [] });
    const name = (cid: number) => c.people.find((p) => p.id === cid);
    if (!action && method === 'GET') {
      const language = query.get('language');
      if (language !== 'EWE' && language !== 'KBP') throw new ApiError(400, { language: ['Langue inconnue.'] });
      this.log(u, 'list', 'collect', language);
      return { status: 200, body: {
        stats: this.collectStats(),
        recordings: c.recordings.filter((r) => r.language === language).slice(0, 60).map((r) => {
          const v = this.votes({ rid: r.id });
          return { id: r.id, audio: r.audio, sentence: this.collectSentence(c.sentences.find((s) => s.id === r.sid)!), status: this.collectStatus(v), ...v,
            speaker: name(r.cid)?.name ?? '', training: !!name(r.cid)?.training, created_at: r.created_at };
        }),
        sentences: c.sentences.filter((s) => s.language === language).slice(0, 60).map((s) => {
          const v = this.votes({ sid: s.id });
          return { ...this.collectSentence(s), status: this.collectStatus(v), ...v, author: name(s.cid)?.name ?? '', created_at: s.created_at };
        }),
      } };
    }
    if (action === 'export') throw new ApiError(400, { detail: "L'export n'existe que sur le serveur réel." });
    if (method !== 'POST') throw new ApiError(404, { detail: 'Introuvable.' });
    if (action === 'delete') {
      const id = Number(b.id);
      if (b.type === 'recording') c.recordings = c.recordings.filter((r) => r.id !== id);
      else if (b.type === 'sentence') {
        c.sentences = c.sentences.filter((s) => s.id !== id);
        c.recordings = c.recordings.filter((r) => r.sid !== id);
      } else throw new ApiError(400, { type: ['Type inconnu.'] });
      this.log(u, 'delete', 'collect', `${b.type} ${id}`);
      return { status: 204, body: null };
    }
    if (action === 'use') {
      const r = c.recordings.find((x) => x.id === Number(b.recording));
      const s = r && c.sentences.find((x) => x.id === r.sid);
      if (!r || !s?.key) throw new ApiError(400, { recording: ["Seule une phrase de l'assistant peut être reprise."] });
      if (this.collectStatus(this.votes({ rid: r.id })) !== 'valide' || this.collectStatus(this.votes({ sid: s.id })) !== 'valide') {
        throw new ApiError(400, { recording: ['La phrase et la voix doivent d’abord être validées par les participants.'] });
      }
      const all = (this.s.voices ??= []);
      this.s.voices = all.filter((v) => !(v.language === r.language && v.key === s.key && !v.published));
      this.s.voices.push({ language: r.language, key: s.key, text: s.text, audio: r.audio, speaker: name(r.cid)?.name || 'Participant à la collecte', published: false, version: String(Date.now()) });
      this.log(u, 'update', 'voice', `${r.language} ${s.key}`);
      return { status: 200, body: { key: s.key } };
    }
    throw new ApiError(404, { detail: 'Introuvable.' });
  }

  /** Miroir de AdminUserViewSet.create + ProAccountCreateSerializer (Django). */
  private createProAccount(b: any, admin: DUser) {
    const errors: Record<string, string[]> = {};
    const username = String(b?.username ?? '').trim();
    if (!String(b?.display_name ?? '').trim()) errors['display_name'] = ['Ce champ est obligatoire.'];
    if (!/^[a-zA-Z0-9._-]{3,40}$/.test(username)) errors['username'] = ['Identifiant : 3 à 40 caractères (lettres sans accent, chiffres, point, tiret).'];
    else if (this.s.users.some((x) => x.username.toLowerCase() === username.toLowerCase())) errors['username'] = ['Cet identifiant est déjà utilisé.'];
    const role = b?.role as Role;
    if (!role || role === 'PARENT' || !ROLE_LABEL[role]) errors['role'] = ["Rôle non autorisé : les parents s'inscrivent eux-mêmes."];
    let structure: Structure | null = null;
    if (role && PRO_ROLES.includes(role)) {
      structure = this.structure(Number(b?.structure_id));
      if (!structure) errors['structure_id'] = ['Choisissez la structure de rattachement.'];
      else if (!ROLE_STRUCTURE_KINDS[role].includes(structure.kind)) errors['structure_id'] = ['Cette structure ne correspond pas au rôle choisi.'];
    }
    if (Object.keys(errors).length) throw new ApiError(400, errors);
    const password = temporaryPassword();
    const nu: DUser = { id: this.id(), username, role, display_name: String(b.display_name).trim(), structure_id: structure?.id ?? null, phone: '', preferred_language: 'FR', sms_reminders: false, last_login: null, is_active: true, password };
    this.s.users.push(nu);
    this.log(admin, 'create', 'user', username);
    return { ...this.user(nu), temporary_password: password };
  }

  /** Miroir de ImpactView : indicateurs agrégés, données fictives, aucune donnée nominative. */
  private impact(): ImpactStats {
    const t = today();
    const pct = (a: number, b: number) => (b ? Math.round((100 * a) / b) : null);
    const proSteps = this.s.steps.filter((x) => x.confirmed_by_professional && !x.referral_id && x.date && x.date < t);
    const past = proSteps.filter((x) => !['CANCELLED', 'LATER', 'TO_PLAN'].includes(x.status));
    const honored = past.filter((x) => x.status === 'DONE').length;
    const regularized = past.filter((x) => x.note.includes('confirmé par la famille') || ['NOT_DONE', 'POSTPONED'].includes(x.status)).length;
    const refs = this.s.referrals;
    const conf = refs.filter((r) => r.status === 'CONFIRMED' || r.status === 'CLOSED');
    const delays = conf.filter((r) => r.confirmed_at).map((r) => (new Date(r.confirmed_at!).getTime() - new Date(r.created_at).getTime()) / 86400000);
    const relay = this.s.tasks.filter((x) => x.kind === 'RAPPEL');
    const kids = this.s.children;
    return {
      donnees_fictives: true, note: "Données de démonstration, pas des résultats réels. Indicateurs calculés par l'application.", generated_at: nowIso(),
      profils: { grossesses_suivies: kids.filter((c) => c.stage === 'GROSSESSE').length, enfants_suivis: kids.filter((c) => c.stage === 'NE').length, consentement_partage_pct: pct(kids.filter((c) => c.consent_sharing).length, kids.length) },
      rendez_vous: {
        passes_fixes_par_un_professionnel: past.length, honores: honored, taux_honores_pct: pct(honored, past.length),
        a_regulariser: proSteps.filter(needsRegularization).length, regularises_par_la_famille: regularized,
        rappels_envoyes: this.s.reminders.filter((r) => r.step_id).length, rappels_par_sms: this.s.reminders.filter((r) => r.step_id && r.channel === 'SMS').length,
      },
      orientations: {
        creees: refs.length, confirmees: conf.length, taux_confirmation_pct: pct(conf.length, refs.length),
        delai_moyen_jours: delays.length ? Math.round((delays.reduce((a, b) => a + b, 0) / delays.length) * 10) / 10 : null,
        en_attente_plus_de_3_jours: refs.filter((r) => r.status === 'CREATED' && r.created_at.slice(0, 10) <= addDays(t, -3)).length,
      },
      naissances: {
        declarees: this.s.births.length, transmises_a_la_mairie: this.s.births.filter((r) => r.status !== 'REGISTERED').length,
        confirmees_par_la_mairie: this.s.births.filter((r) => r.status === 'CONFIRMED' || r.status === 'CLOSED').length,
        en_attente_de_la_famille: this.s.births.filter((r) => r.status === 'INCOMPLETE').length,
      },
      inclusion: {
        taches_agents_ouvertes: this.s.tasks.filter((x) => x.status !== 'DONE').length, rappels_relayes_familles_sans_smartphone: relay.length,
        rappels_relayes_termines: relay.filter((x) => x.status === 'DONE').length, demandes_des_familles: this.s.requests.length,
        parents_langue_locale: this.s.users.filter((x) => x.role === 'PARENT' && (x.preferred_language === 'EWE' || x.preferred_language === 'KBP')).length,
      },
      dimensions: this.dimensions(),
    };
  }

  /** Miroir de _dimensions (impact.py) : une étape compte par sa catégorie, une orientation par la structure qui la reçoit. */
  private dimensions(): ImpactStats['dimensions'] {
    const dims: [string, string, string[], string[]][] = [
      ['SANTE', 'Santé', ['CONSULTATION', 'VACCINATION', 'PRENATAL', 'NAISSANCE'], ['SANTE', 'MATERNITE']],
      ['NUTRITION', 'Nutrition', ['NUTRITION'], ['NUTRITION']],
      ['PRESCOLAIRE', 'Éducation préscolaire', ['PRESCOLAIRE'], ['PRESCOLAIRE', 'CRECHE']],
      ['PROTECTION', 'Protection', ['ETAT_CIVIL', 'SOCIAL'], ['SOCIAL', 'MAIRIE']],
      ['EVEIL', 'Éveil', ['EVEIL'], ['EVEIL']],
    ];
    const kindOf = (s: DStep) => {
      const r = s.referral_id ? this.s.referrals.find((x) => x.id === s.referral_id) : undefined;
      return r ? this.s.structures.find((x) => x.id === r.to_id)?.kind : undefined;
    };
    const dimOf = (s: DStep) => { const k = kindOf(s) ?? ''; return dims.find(([, , cats, kinds]) => cats.includes(s.category) || kinds.includes(k))?.[0]; };
    const total = this.s.children.length;
    return dims.map(([code, label]) => {
      const steps = this.s.steps.filter((s) => s.status !== 'CANCELLED' && dimOf(s) === code);
      const kids = new Set(steps.map((s) => s.child_id)).size;
      return { code, label, etapes: steps.length, faites: steps.filter((s) => s.status === 'DONE').length, profils_concernes_pct: total ? Math.round((100 * kids) / total) : null };
    });
  }

  /** Miroir de UssdSimulateView : *123# simulé, aucun opérateur connecté, uniquement le numéro du parent connecté. */
  private ussd(u: DUser, b: any) {
    const digits = (v: unknown) => String(v ?? '').replace(/\D/g, '');
    if (b?.phone && digits(b.phone) !== digits(u.phone)) throw new ApiError(403, { detail: 'Vous ne pouvez consulter que votre propre numéro.' });
    const raw = String(b?.input ?? '').replace(/\s+/g, '');
    let choice = '';
    if (raw && raw !== '*123#') {
      const m = /^\*123\*(\d)#$/.exec(raw) ?? /^(\d)$/.exec(raw);
      if (!m) throw new ApiError(400, { input: ['Code inconnu. Composez *123#.'] });
      choice = m[1];
    }
    const kids = this.s.children.filter((c) => c.parent_id === u.id && !c.closed_at);
    const t = today();
    const fmt = (d: string | null) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}` : 'date à fixer');
    const sms = () => {
      const r = this.s.reminders.filter((x) => kids.some((c) => c.id === x.child_id) && x.step_id && !x.is_read).sort((a, c) => a.remind_on.localeCompare(c.remind_on))[0];
      return r ? `[DÉMO] ${r.message}` : null;
    };
    if (choice === '') return { text: USSD_MENU, end: false, sms_preview: sms() };
    if (choice === '0') return { text: '[DÉMO] Au revoir. NUNYA KIDS.', end: true };
    let text: string;
    if (choice === '1') {
      // Réponses discrètes : ni prénom, ni motif, ni lieu d'un service social ou de protection (miroir de ussd.py)
      const hidden = (x: DStep) => {
        const r = this.s.referrals.find((y) => y.id === x.referral_id);
        return x.category === 'SOCIAL' || [x.structure_id, r?.to_id, r?.from_id].some((s) => this.structure(s ?? null)?.kind === 'SOCIAL');
      };
      const lines = kids.flatMap((c) => this.stepsOf(c)).filter((x) => x.date && x.date >= t && (x.status === 'UPCOMING' || x.status === 'CONFIRMED')).sort(stepOrder).slice(0, 3)
        .map((x) => `- le ${fmt(x.date)}${x.time ? ' à ' + x.time.slice(0, 5) : ''}${x.place && !hidden(x) ? ', ' + x.place.slice(0, 40) : ''}`);
      text = '[DÉMO] ' + (lines.length ? 'Vos rendez-vous :\n' + lines.join('\n') : 'Aucun rendez-vous fixé. Le centre de santé vous donnera la date.');
    } else if (choice === '2') {
      const lines = this.s.births.filter((r) => r.status !== 'CLOSED' && kids.some((c) => c.id === r.child_id)).slice(0, 3)
        .map((r) => `${r.reference} : ${BIRTH_STATUS[r.status]}.${r.status === 'INCOMPLETE' ? ' Demandé : ' + r.missing_info.slice(0, 80) : ''}`);
      text = '[DÉMO] ' + (lines.join('\n') || 'Aucun dossier de naissance en cours.') + "\nCe suivi n'est pas un acte officiel.";
    } else if (choice === '3') {
      const agent = this.s.users.filter((x) => x.role === 'AGENT' && x.is_active).sort((a, c) => a.id - c.id)[0];
      if (agent) {
        const label = `F-${kids[0]?.code ?? '000'}`;
        const task = 'Rappeler la famille (demande faite par USSD)';
        if (!this.s.tasks.some((x) => x.agent_id === agent.id && x.family_label === label && x.task === task && x.status === 'TODO')) {
          this.s.tasks.push({ id: this.id(), agent_id: agent.id, family_label: label, task, place: 'À convenir au téléphone', contact: u.phone, kind: 'RAPPEL', due_date: t, status: 'TODO' });
        }
      }
      text = '[DÉMO] Demande enregistrée : un agent communautaire vous rappellera. Merci.';
    } else return { text: '[DÉMO] Choix inconnu.\n' + USSD_MENU, end: false };
    this.log(u, 'ussd', 'ussd', choice);
    return { text, end: true };
  }

  private dashboard(u: DUser) {
    const t = today();
    if (u.role === 'PARENT') {
      return {
        role: 'PARENT',
        contents_available: this.s.contents.filter((c) => c.status === 'VALIDATED').length,
        unread_messages: this.s.messages.filter((m) => !m.from_family && !m.read_at && this.s.convs.some((c) => c.id === m.conv_id && c.parent_id === u.id)).length,
        open_requests: this.s.requests.filter((r) => r.parent_id === u.id && !['RESOLVED', 'CLOSED'].includes(r.status)).length,
        children: this.s.children.filter((c) => c.parent_id === u.id && !c.closed_at).map((c) => {
          const steps = this.stepsOf(c);
          const relevant = steps.filter((x) => x.status !== 'CANCELLED');
          const next = steps.filter((x) => x.date && x.date >= t && (x.status === 'UPCOMING' || x.status === 'CONFIRMED'))
            .sort((a, b) => a.date!.localeCompare(b.date!) || (a.time ?? '').localeCompare(b.time ?? ''))[0];
          const rec = this.s.births.find((r) => r.child_id === c.id);
          return {
            id: c.id, stage: c.stage, steps_done: relevant.filter((x) => x.status === 'DONE').length, steps_total: relevant.length,
            active_reminders: this.s.reminders.filter((r) => r.child_id === c.id && !r.is_read).length,
            open_referrals: this.s.referrals.filter((r) => r.child_id === c.id && !['CONFIRMED', 'CLOSED'].includes(r.status)).length,
            to_regularize: steps.filter(needsRegularization).length,
            next_step: next ? this.step(next) : null, days_to_next: next ? daysBetween(t, next.date!) : null,
            birth_status: rec ? { reference: rec.reference, status: rec.status, status_label: BIRTH_STATUS[rec.status], missing_info: rec.missing_info } : null,
          };
        }),
      };
    }
    if (u.role === 'ADMIN') {
      const week = daysAgoIso(7);
      return { role: u.role, stats: { users: this.s.users.length, roles: Object.keys(ROLE_LABEL).length, contents_to_validate: this.s.contents.filter((c) => c.status === 'DRAFT').length, access_logs_week: this.s.logs.filter((l) => l.created_at >= week).length } };
    }
    if (u.role === 'AGENT') {
      const tasks = this.s.tasks.filter((x) => x.agent_id === u.id);
      const open = tasks.filter((x) => x.status !== 'DONE');
      return { role: u.role, stats: { tasks_today: open.filter((x) => x.due_date <= t).length, visits: open.filter((x) => x.kind === 'VISITE').length, reminders_to_relay: open.filter((x) => x.kind === 'RAPPEL').length, done: tasks.length - open.length, audio_contents: this.s.contents.filter((c) => c.status === 'VALIDATED' && c.has_audio).length } };
    }
    const sid = u.structure_id;
    const unread = this.s.messages.filter((m) => m.from_family && !m.read_at && this.s.convs.some((c) => c.id === m.conv_id && c.structure_id === sid)).length;
    const openReq = this.s.requests.filter((r) => r.to_id === sid && !['RESOLVED', 'CLOSED'].includes(r.status)).length;
    if (u.role === 'MAIRIE') {
      const births = this.s.births.filter((r) => r.mairie_id === sid);
      return {
        role: u.role,
        notifications: births.filter((r) => r.status === 'SENT' && !r.handled_by_id).slice(0, 10).map((r) => ({
          kind: 'BIRTH', reference: r.reference, at: r.updated_at,
          text: `Nouveau dossier de naissance transmis par ${this.structure(r.health_id)?.name ?? 'un centre de santé'}. Les détails s'affichent quand vous l'acceptez.`,
        })),
        stats: {
          to_process: births.filter((r) => ['SENT', 'RECEIVED', 'PROCESSING'].includes(r.status)).length,
          incomplete: births.filter((r) => r.status === 'INCOMPLETE').length,
          confirmed: births.filter((r) => ['CONFIRMED', 'CLOSED'].includes(r.status)).length,
          received_week: births.filter((r) => r.created_at.slice(0, 10) >= addDays(t, -7) && r.status !== 'REGISTERED').length,
          unread_messages: unread,
        },
      };
    }
    if (u.role === 'SAGE_FEMME') {
      const prenatal = this.s.steps.filter((x) => x.structure_id === sid && x.category === 'PRENATAL');
      return {
        role: u.role,
        notifications: this.s.requests.filter((r) => r.to_id === sid && r.kind === 'SUIVI' && ['NEW', 'RECEIVED'].includes(r.status))
          .sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 10).map((r) => ({
            kind: 'SUIVI', reference: r.reference, at: r.created_at,
            text: "Un parent a envoyé une demande de suivi. Son nom et ses informations s'afficheront quand vous l'accepterez.",
          })),
        stats: {
          unread_messages: unread,
          conversations: this.s.convs.filter((c) => c.structure_id === sid).length,
          prenatal_upcoming: prenatal.filter((x) => x.date && x.date >= t && ['UPCOMING', 'CONFIRMED'].includes(x.status)).length,
          prenatal_to_regularize: prenatal.filter(needsRegularization).length,
          open_requests: openReq,
        },
      };
    }
    const sent = this.s.referrals.filter((r) => r.from_id === sid);
    const rec = this.s.referrals.filter((r) => r.to_id === sid);
    const monthStart = t.slice(0, 8) + '01';
    const conf = rec.filter((r) => r.confirmed_at);
    const avg = conf.length ? Math.round((conf.reduce((s, r) => s + (new Date(r.confirmed_at!).getTime() - new Date(r.created_at).getTime()), 0) / conf.length / 86400000) * 10) / 10 : null;
    const done = (r: DReferral) => r.status === 'CONFIRMED' || r.status === 'CLOSED';
    return {
      role: u.role, stats: {
        sent_month: sent.filter((r) => r.created_at.slice(0, 10) >= monthStart).length,
        sent_received: sent.filter((r) => r.status === 'RECEIVED').length,
        sent_confirmed: sent.filter(done).length,
        sent_to_follow_up: sent.filter((r) => r.status === 'CREATED' && r.created_at.slice(0, 10) <= addDays(t, -3)).length,
        in_week: rec.filter((r) => r.created_at.slice(0, 10) >= addDays(t, -7)).length,
        in_to_confirm: rec.filter((r) => r.status === 'CREATED' || r.status === 'RECEIVED').length,
        in_confirmed: rec.filter(done).length,
        in_closed: rec.filter((r) => r.status === 'CLOSED').length,
        avg_delay_days: avg,
        consent_rate: rec.length ? Math.round((100 * rec.filter((r) => r.consent_recorded).length) / rec.length) : 100,
        appointments_today: this.s.steps.filter((x) => x.confirmed_by_professional && !x.referral_id && x.date === t && this.s.users.find((y) => y.id === x.created_by_id)?.structure_id === sid).length,
        unread_messages: unread,
        open_requests: openReq,
        births_declared: this.s.births.filter((r) => r.health_id === sid).length,
      },
    };
  }
}

/** Types de structure autorisés pour chaque rôle professionnel (miroir de serializers.py). */
const ROLE_STRUCTURE_KINDS: Record<string, string[]> = {
  SANTE: ['SANTE', 'NUTRITION'], AGENT: ['COMMUNAUTAIRE'], PRESCOLAIRE: ['PRESCOLAIRE', 'EVEIL', 'CRECHE'], SOCIAL: ['SOCIAL'],
  SAGE_FEMME: ['MATERNITE', 'SANTE'], MAIRIE: ['MAIRIE'],
};

function temporaryPassword(length = 10): string {
  const alphabet = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (;;) {
    const bytes = new Uint32Array(length);
    crypto.getRandomValues(bytes);
    const pwd = Array.from(bytes, (n) => alphabet[n % alphabet.length]).join('');
    if (/\d/.test(pwd) && /[a-zA-Z]/.test(pwd)) return pwd;
  }
}

function stepOrder(a: DStep, b: DStep) {
  if (a.date && b.date) return a.date.localeCompare(b.date) || (a.time ?? '').localeCompare(b.time ?? '') || a.created_at.localeCompare(b.created_at);
  if (a.date) return -1;
  if (b.date) return 1;
  return a.created_at.localeCompare(b.created_at);
}
function taskOrder(t: DTask) {
  return { TODO: 0, PLANNED: 1, DONE: 2 }[t.status];
}

/** Même liste que backend/core/migrations/0008_videos.py. */
/** Conseils aux femmes enceintes (miroir de la migration 0015_videos_grossesse) : vidéos publiques vérifiées le 8 décembre 2026. */
const PREGNANCY_VIDEOS: [string, string, string, string, string][] = [
  ['Le suivi de grossesse par une sage-femme', 'pRvJ_OQ0kyA', 'Sage-femme du centre hospitalier de Haguenau', 'Coopération Hospitalière Nord Alsace (France)', 'Suivi de grossesse'],
  ['Le suivi par la sage-femme, pendant et après la grossesse', 'dVDUuACbopI', '', 'CPAM du Val-de-Marne, Assurance maladie (France)', 'Rôle de la sage-femme'],
  ['Grossesse : exercices et conseils', 'RdT93olNiwc', 'Céline Rumi, sage-femme', 'Doctoome (France)', 'Exercices et bien-être'],
];
/**
 * Première vidéo d'éveil en fichier, que la famille peut garder sur son téléphone pour la regarder sans internet.
 * « Giraffes at Artis » (52 s, sans paroles), par Uusijani, Wikimedia Commons, licence CC0, vérifiée le 8 décembre 2026 :
 * https://commons.wikimedia.org/wiki/File:Giraffes_at_Artis.ogv — version 480p servie par Wikimedia (lecture autorisée
 * depuis un autre site). Même vidéo dans backend/core/migrations/0016_video_eveil_fichier.py.
 */
const FILE_VIDEO: Omit<Video, 'id'> = {
  title: 'Les girafes au zoo (sans paroles)', youtube_id: null,
  file_url: 'https://upload.wikimedia.org/wikipedia/commons/transcoded/e/ec/Giraffes_at_Artis.ogv/Giraffes_at_Artis.ogv.480p.vp9.webm',
  category: 'ANIMAUX', language: 'FR', audience: 'ENFANT', speaker: '', source: 'Uusijani, Wikimedia Commons (CC0)', theme: '',
};
const VIDEOS = [
  ['Bingo', 'x5gan1pR_co', 'CHANSON', 'FR'],
  ['La Rumba 1, 2, 3', '5cGpPs05W8A', 'CHIFFRES', 'FR'],
  ['Mes 10 petits doigts', 'GNqPZJsdQ4w', 'CHIFFRES', 'FR'],
  ["La chanson de l'alphabet", 'YkFXGlHCn_o', 'LETTRES', 'FR'],
  ['La chanson des couleurs', 'BQXUWkcgbDk', 'COULEURS', 'FR'],
  ['Tête, épaules, genoux et pieds', '4Hieb4Oti8k', 'CORPS', 'FR'],
  ['Je me lave les mains', 'fQC_oU0NbFA', 'CORPS', 'FR'],
  ['Les jours de la semaine', 'E38o7eQ4fOc', 'CHANSON', 'FR'],
  ['Les enfants de Denouvimé', 'DKgKjgsOjY8', 'CHANSON', 'FR'],
  ["Soukoulou, l'école", 'Q-Dy77rn9Jo', 'CHANSON', 'GEJ'],
  ['Vivina', 'l2OEREjKXw0', 'CHANSON', 'GEJ'],
  ['Ekpon le lion est malade', 'QVNPMg1GLpw', 'CHANSON', 'GEJ'],
  ['Tutu Gbovi', 'Sxd2pA2lahc', 'CHANSON', 'EWE'],
  ['Toboli', '_ysQF5B_7gI', 'CHANSON', 'EWE'],
  ['Brille, petite étoile', 'UdiX2K5YxZ0', 'CHANSON', 'EWE'],
];

type SeedContent = Omit<DContent, 'id' | 'is_demo' | 'validated_by_id' | 'validated_at' | 'updated_at'>;
const C = (title: string, summary: string, body: string, category: string, language: 'FR' | 'EWE' | 'KBP', min: number, max: number, validated: boolean, audio: boolean, audience: 'ENFANT' | 'GROSSESSE' = 'ENFANT'): SeedContent =>
  ({ title, summary, body, category, language, audience, min_age_months: min, max_age_months: max, status: validated ? 'VALIDATED' : 'DRAFT', has_audio: audio });

/** Contenus de démonstration (identiques à seed_demo.py). */
const DEMO_CONTENTS: SeedContent[] = [
  C('Bien nourrir son enfant', 'Repères simples, à confirmer avec votre centre de santé.',
    "Proposer des repas réguliers et variés, adaptés à l'âge de l'enfant.\nSe laver les mains avant de préparer le repas et avant de nourrir l'enfant.\nDemander conseil au centre de santé pour les quantités et l'introduction de nouveaux aliments.\nEn cas de doute ou si l'enfant refuse de manger plusieurs jours, consulter un professionnel.",
    'NUTRITION', 'FR', 6, 60, true, true),
  C("Jeux d'éveil à la maison", 'Chanter, parler, jouer avec des objets du quotidien.',
    "Parler à l'enfant pendant les gestes du quotidien : le bain, le repas, le marché.\nChanter des comptines et taper des mains en rythme.\nProposer des objets sûrs à manipuler : gobelets, calebasses, boîtes à empiler.\nRegarder des images ensemble et nommer ce que l'on voit.",
    'EVEIL', 'FR', 0, 60, true, true),
  C('Se laver les mains, un geste simple', 'Quand et comment, avec des images faciles à suivre.',
    "Quand : avant de cuisiner, avant de manger, après être allé aux toilettes, après avoir changé l'enfant.\nComment : mouiller, savonner paumes, dos des mains et entre les doigts, rincer, sécher.\nApprendre le geste à l'enfant en le faisant ensemble, comme un jeu.",
    'HYGIENE', 'FR', 0, 72, true, false),
  C('Lire et raconter des histoires', 'Des moments courts chaque jour, même sans livre.',
    "Raconter des contes de la famille ou du quartier.\nLaisser l'enfant montrer, répéter, inventer la suite.\nQuelques minutes par jour suffisent : la régularité compte plus que la durée.",
    'EVEIL', 'FR', 12, 72, true, true),
  C("Préparer l'entrée au préscolaire", "Ce qu'il est utile de prévoir avec la structure d'accueil.",
    "Se renseigner auprès de la structure sur les modalités et la période d'inscription.\nVisiter les lieux avec l'enfant avant le premier jour.\nParler à l'enfant de ce qui va se passer : les autres enfants, les jeux, l'éducatrice.",
    'SERVICES', 'FR', 24, 72, true, false),
  C("Un environnement sûr pour l'enfant", 'Prévenir les accidents domestiques les plus fréquents.',
    "Ranger produits ménagers, médicaments et objets coupants hors de portée.\nSurveiller l'enfant près de l'eau, du feu et de la route.\nEn cas d'inquiétude pour la sécurité d'un enfant, s'adresser au service social ou de protection.",
    'PROTECTION', 'FR', 0, 72, true, false),
  C("Où trouver de l'aide près de chez vous", 'Centre de santé, relais communautaire, services sociaux.',
    "Le centre de santé de votre quartier assure les consultations et la vaccination.\nL'agent de santé communautaire peut vous accompagner et relayer les rappels.\nLe service social peut appuyer les démarches de la famille.",
    'SERVICES', 'FR', 0, 72, false, false),
  C("Jeux d'éveil à la maison (Éwé)", 'Version en Éwé en cours de traduction et de validation.',
    "Traduction à réaliser par un locuteur natif puis à valider par un professionnel.\nTexte de référence : version française « Jeux d'éveil à la maison ».",
    'EVEIL', 'EWE', 0, 60, false, true),
  C('Bien nourrir son enfant (Éwé)', 'Version en Éwé en cours de traduction et de validation.',
    "Traduction à réaliser par un locuteur natif puis à valider par un professionnel.\nTexte de référence : version française « Bien nourrir son enfant ».",
    'NUTRITION', 'EWE', 6, 60, false, true),
  C("Jeux d'éveil à la maison (Kabyè)", 'Version en kabyè en cours de traduction et de validation.',
    "Traduction à réaliser par un locuteur natif puis à valider par un professionnel.\nTexte de référence : version française « Jeux d'éveil à la maison ».",
    'EVEIL', 'KBP', 0, 60, false, true),
  // --- grossesse (public « GROSSESSE ») : informations générales, à valider par des professionnels
  C('Bien manger pendant ma grossesse', 'Varier les aliments chaque jour, avec des produits locaux.',
    "Chaque jour, essayer d'associer : une céréale (maïs, mil, sorgho, riz), une légumineuse (haricots, niébé, soja, arachides), des légumes (feuilles vertes comme le gboma ou l'adémè, gombo, tomate) et un fruit de saison.\nAjouter quand c'est possible une source animale : poisson (frais ou fumé), œufs, viande, lait.\nBoire régulièrement de l'eau potable.\nLes compléments, les quantités et les aliments à éviter sont à voir avec la sage-femme ou le centre de santé.",
    'NUTRITION', 'FR', 0, 0, true, true, 'GROSSESSE'),
  C('Idées de repas avec des aliments locaux', 'Des exemples simples, selon le budget de la famille.',
    "Petit budget : bouillie de mil ou de maïs enrichie d'arachide ; haricots (niébé) et gari ; pâte de maïs avec sauce gombo et un peu de poisson fumé.\nBudget moyen : riz et sauce arachide aux légumes ; akoumé avec sauce feuilles et œuf ; igname avec sauce tomate et poisson.\nEn collation : fruits de saison (orange, papaye, mangue, banane), arachides grillées.\nCes exemples sont indicatifs : ils ne remplacent pas les conseils de la sage-femme.",
    'NUTRITION', 'FR', 0, 0, true, false, 'GROSSESSE'),
  C('Hygiène des aliments pendant la grossesse', 'Des gestes simples pour éviter les infections.',
    "Se laver les mains avant de cuisiner et de manger.\nBien laver les fruits et légumes avec de l'eau potable.\nBien cuire la viande, le poisson et les œufs.\nConserver les aliments couverts et au frais quand c'est possible.",
    'HYGIENE', 'FR', 0, 0, true, true, 'GROSSESSE'),
  C("Préparer l'arrivée de bébé", "Ce qu'il est utile de prévoir avec la sage-femme.",
    "Choisir avec la sage-femme le lieu de l'accouchement et le moyen d'y aller.\nPréparer les documents qui seront utiles pour déclarer la naissance à la mairie.\nPrévoir une personne de confiance pour vous accompagner.\nEn cas de saignement, de maux de tête intenses, de fièvre ou si le bébé bouge moins : aller sans attendre au centre de santé.",
    'SERVICES', 'FR', 0, 0, true, true, 'GROSSESSE'),
  // --- nutrition de l'enfant
  C("L'allaitement et l'alimentation des premiers mois", 'Repères généraux, à confirmer avec le centre de santé.',
    "Les recommandations officielles et le centre de santé indiquent comment nourrir le bébé pendant les premiers mois.\nAllaiter à la demande, dans un endroit calme, et se reposer quand c'est possible.\nEn cas de difficulté (douleur, bébé qui tète peu ou perd du poids), demander de l'aide à la sage-femme ou au centre de santé.",
    'NUTRITION', 'FR', 0, 6, true, true),
  C('Repas de famille adaptés aux petits', "Des plats locaux à adapter à l'âge de l'enfant.",
    "Écraser ou mixer les aliments selon l'âge : bouillie de mil ou de maïs enrichie d'arachide, purée de haricots, igname écrasée.\nAjouter des légumes et, quand c'est possible, poisson émietté sans arêtes ou œuf bien cuit.\nProposer des fruits de saison écrasés.\nLe centre de santé indique à quel âge introduire chaque aliment.",
    'NUTRITION', 'FR', 6, 36, true, false),
];

/** Message lisible d'une erreur d'API (même logique que errorMessage côté interface). */
function apiMessage(body: unknown): string {
  if (body && typeof body === 'object') {
    const parts: string[] = [];
    for (const v of Object.values(body as Record<string, unknown>)) {
      if (Array.isArray(v)) parts.push(...v.map(String)); else if (typeof v === 'string') parts.push(v);
    }
    if (parts.length) return parts.join(' ');
  }
  return typeof body === 'string' ? body : 'Action refusée.';
}
