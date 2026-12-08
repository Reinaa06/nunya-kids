export type Role = 'PARENT' | 'SANTE' | 'AGENT' | 'PRESCOLAIRE' | 'SOCIAL' | 'SAGE_FEMME' | 'MAIRIE' | 'ADMIN';

export interface Structure {
  id: number;
  name: string;
  kind: string;
  kind_label: string;
  area: string;
  address_hint: string;
  /** Localisation : ville → quartier (area) → commune, pays ; type d'établissement pour les lieux où exercent les sages-femmes. */
  ville?: string;
  commune?: string;
  country?: string;
  facility?: '' | 'CMS' | 'HOPITAL' | 'CLINIQUE';
  facility_label?: string;
  in_directory?: boolean;
  age_range?: string;
  services?: string;
  conditions?: string;
  hours?: string;
  /** Répertoire : note moyenne (1 à 5) et nombre d'avis visibles des familles. */
  rating_avg?: number | null;
  rating_count?: number;
}
/** Avis d'un parent sur un établissement de santé (jamais le nom de l'auteur). */
export interface StructureReview {
  id: number; rating: number; comment: string; mine: boolean; author_label: string; hidden: boolean;
  created_at: string; updated_at: string; structure?: { id: number; name: string };
}
export interface StructureReviews { structure: number; rating_avg: number | null; rating_count: number; reviews: StructureReview[]; }
/** Créneaux proposés à la sage-femme (core/scheduling.py, shared/scheduling.ts). */
export interface SlotSuggestions {
  date: string | null; note: string;
  settings: { start: string; end: string; duration: number; buffer: number; closed: string };
  busy: { start: string; end: string; label: string }[];
  slots: { date: string; start: string; end: string }[];
}

export interface User {
  id: number;
  username: string;
  display_name: string;
  role: Role;
  role_label: string;
  structure: Structure | null;
  phone: string;
  preferred_language: Lang;
  sms_reminders: boolean;
  last_login: string | null;
  is_active: boolean;
  /** Absents dans la démonstration, qui n'envoie pas de SMS. */
  phone_verified?: boolean;
  sms_available?: boolean;
  /** Assistant intelligent : proposé par le serveur, et accepté par la famille. */
  ai_available?: boolean;
  ai_answers?: boolean;
  /** À terminer avant d'accéder aux données (mot de passe provisoire, téléphone d'un professionnel). */
  setup_required?: ('password' | 'phone' | 'terms')[];
}

/** Responsable du traitement des données (réglages du serveur). */
export interface PrivacyInfo { controller: string; contact: string; hosting: string }

export interface AuthResponse {
  token: string;
  user: User;
}

/** Code envoyé par SMS : `challenge` identifie la demande. */
export interface CodeSent { challenge: string; phone_hint: string; }
/** Connexion d'un professionnel : le mot de passe est bon, il reste le code SMS. */
export interface CodeRequired extends CodeSent { code_required: true; }

export interface DeviceSession { id: number; device: string; created_at: string; last_used_at: string; current: boolean; }

export type Stage = 'GROSSESSE' | 'NE';

export interface BirthStatus { reference: string; status: BirthStatusCode; status_label: string; missing_info?: string; }

export interface Child {
  id: number;
  code: string;
  stage: Stage;
  first_name: string;
  display_name: string;
  birth_date: string | null;
  expected_date: string | null;
  pregnancy_month: number | null;
  public_label: string;
  birth_status: BirthStatus | null;
  age_label: string;
  age_months: number;
  consent_sharing: boolean;
  consent_date: string | null;
  created_at: string;
  /** Faux pour le deuxième parent : il suit le profil sans le gérer. */
  is_owner?: boolean;
  owner_name?: string;
  second_parent_name?: string | null;
  closed?: boolean;
  /** Date d'effacement annoncée (fin du parcours). */
  deletion_on?: string | null;
  /** Où vit l'enfant aujourd'hui (ville → quartier → commune), et où il est né (reconnu à la déclaration de naissance). */
  country?: string;
  ville?: string;
  commune?: string;
  quartier?: string;
  birth_country?: string;
  birth_ville?: string;
  birth_commune?: string;
  birth_quartier?: string;
  /** Structure de suivi : choisie dans la liste (ou acceptée par une sage-femme), ou écrite par la famille. */
  followed_structure?: Structure | null;
  followed_structure_id?: number | null;
  followed_elsewhere?: string;
  midwife_name?: string | null;
  midwife_since?: string | null;
  moves?: ChildMove[];
}

export interface Place { country: string; ville?: string; commune: string; quartier: string; }
export interface ChildMove { at: string; on: string | null; from: Place; to: Place; note: string; informed: string[]; }
export interface Localities {
  countries: string[]; communes: { name: string; country: string; quartiers: string[] }[];
  /** Hiérarchie guidée : ville, puis quartier ; la commune est reconnue à partir du quartier. */
  villes?: { name: string; country: string; communes: string[]; quartiers: { name: string; communes: string[] }[] }[];
}
/** Une femme (ou un bébé) suivie par la sage-femme connectée. */
export interface Patient {
  child: ChildMinimal; child_id: number; mother_name: string; pregnancy_month: number | null; expected_date: string | null;
  commune: string; quartier: string; since: string | null; conversation: number | null;
  next_appointment: { title: string; date: string; time: string | null; place: string } | null; moved_at: string | null;
}

export interface ChildMinimal {
  code: string;
  label: string;
  age_label: string;
  stage?: Stage;
}

export type StepStatus = 'DONE' | 'UPCOMING' | 'CONFIRMED' | 'TO_PLAN' | 'LATER' | 'POSTPONED' | 'NOT_DONE' | 'CANCELLED';
export type Category = 'PROFIL' | 'CONSULTATION' | 'VACCINATION' | 'NUTRITION' | 'EVEIL' | 'ORIENTATION' | 'PRESCOLAIRE'
  | 'PRENATAL' | 'NAISSANCE' | 'ETAT_CIVIL' | 'SOCIAL';

export interface Step {
  id: number;
  child?: number;
  child_info?: ChildMinimal;
  title: string;
  category: Category;
  category_label: string;
  status: StepStatus;
  status_label: string;
  date: string | null;
  time: string | null;
  /** Durée prévue en minutes (planification des créneaux). */
  duration_minutes?: number | null;
  priority: 'NORMALE' | 'HAUTE';
  priority_label: string;
  place: string;
  note: string;
  confirmed_by_professional: boolean;
  referral: Referral | null;
  has_reminder: boolean;
  needs_regularization: boolean;
  structure_name: string | null;
  created_at: string;
}

export interface Reminder {
  id: number;
  child: number;
  step: number | null;
  step_title: string | null;
  remind_on: string;
  channel: 'APP' | 'SMS';
  channel_label: string;
  message: string;
  is_read: boolean;
  created_at: string;
}

export type ReferralStatus = 'CREATED' | 'RECEIVED' | 'CONFIRMED' | 'CLOSED';

export interface Referral {
  id: number;
  reference: string;
  child: ChildMinimal;
  from_structure: Structure;
  to_structure: Structure;
  reason: string;
  status: ReferralStatus;
  status_label: string;
  consent_recorded: boolean;
  created_by_name: string;
  created_at: string;
  received_at: string | null;
  confirmed_at: string | null;
  closed_at: string | null;
}

/** Réponse du modèle de langage : un texte, ou le sujet auquel l'application répond elle-même. */
export interface AiReply { type: string; text?: string; source?: string; }

/** Vidéo éducative pour les enfants, lue par YouTube. */
/** Phrase de l'assistant en éwé ou en kabyè. `version` change à chaque enregistrement. */
export interface VoicePhrase { key: string; text: string; audio: string; speaker: string; published: boolean; version: string; }
/** Don de voix d'une famille depuis l'assistant (core/voices.py). « audio » : seulement pour l'administration. */
export interface VoiceGift {
  id: number; client_id: string; language: 'EWE' | 'KBP'; key: string; text: string; duration_ms: number | null;
  status: 'NEW' | 'KEPT' | 'REJECTED'; status_label: string; training: boolean; recorded_at: string; created_at: string; audio?: string;
}
/** « Prêter ma voix » (core/collect.py). */
export type CollectLanguage = 'EWE' | 'KBP';
export interface CollectProfile { language: CollectLanguage; name: string; training: boolean; recordings: number; sentences: number; reviews: number; validated: number; }
export interface CollectSentence { id: number; text: string; french: string; key: string; }
export interface CollectReviewItem { type: 'recording' | 'sentence' | null; id?: number; audio?: string; sentence?: CollectSentence; }
export type CollectStatus = 'valide' | 'attente' | 'ecarte';
export type CollectStats = Record<CollectLanguage, { contributors: number; sentences: number; recordings: number; validated: number }>;
export interface CollectAdmin {
  stats: CollectStats;
  recordings: { id: number; audio: string; sentence: CollectSentence; status: CollectStatus; ok: number; ko: number; speaker: string; training: boolean; created_at: string }[];
  sentences: (CollectSentence & { status: CollectStatus; ok: number; ko: number; author: string; created_at: string })[];
}
/** Vidéo YouTube (internet nécessaire) ou fichier vidéo (file_url) que la famille peut garder sur son téléphone. */
export interface Video {
  id: number; title: string; youtube_id: string | null; file_url?: string; category: string; language: string;
  /** Enfants, ou conseils pour les femmes enceintes (médecin, sage-femme) : information générale, jamais une consultation. */
  audience?: 'ENFANT' | 'GROSSESSE'; speaker?: string; source?: string; theme?: string;
}

export interface Content {
  id: number;
  title: string;
  summary: string;
  body: string;
  category: string;
  category_label: string;
  language: Lang;
  audience: 'ENFANT' | 'GROSSESSE';
  min_age_months: number;
  max_age_months: number;
  status: 'DRAFT' | 'VALIDATED';
  status_label: string;
  validated_by_name: string | null;
  validated_at: string | null;
  has_audio: boolean;
  is_demo: boolean;
  updated_at: string;
}

export interface CommunityTask {
  id: number;
  family_label: string;
  task: string;
  place: string;
  /** Numéro à rappeler, quand la famille l'a demandé. */
  contact?: string;
  kind: string;
  kind_label: string;
  due_date: string;
  status: 'TODO' | 'PLANNED' | 'DONE';
  status_label: string;
}

export interface AccessLog {
  id: number;
  user_name: string;
  user_role: string;
  action: string;
  action_label?: string;
  resource: string;
  resource_label?: string;
  object_ref: string;
  created_at: string;
}

export interface JourneyPhase {
  n: number;
  title: string;
  desc: string;
  period: string;
  actors: string;
  min: number;
  max: number;
}

export interface ParentChildStats {
  id: number;
  stage: Stage;
  to_regularize: number;
  birth_status: BirthStatus | null;
  steps_done: number;
  steps_total: number;
  active_reminders: number;
  open_referrals: number;
  next_step: Step | null;
  days_to_next: number | null;
}

export interface ParentDashboard {
  role: 'PARENT';
  children: ParentChildStats[];
  contents_available: number;
  unread_messages: number;
  open_requests: number;
}

export type BirthStatusCode = 'REGISTERED' | 'SENT' | 'RECEIVED' | 'INCOMPLETE' | 'PROCESSING' | 'CONFIRMED' | 'CLOSED';

export interface HistoryEntry { status: string; at: string; by: string; note: string; }

export interface BirthRecord {
  id: number;
  reference: string;
  /** Vides (null) pour la mairie tant qu'aucun agent n'a accepté le dossier (details_hidden). */
  child: ChildMinimal | null;
  child_first_name: string | null;
  health_structure: Structure;
  mairie: Structure | null;
  birth_date: string | null;
  birth_place: string | null;
  parent_name: string | null;
  status: BirthStatusCode;
  status_label: string;
  missing_info: string | null;
  handled_by_name?: string | null;
  details_hidden?: boolean;
  history: HistoryEntry[];
  created_at: string;
  updated_at: string;
}

export type RequestKind = 'SOCIAL' | 'PROTECTION' | 'INSCRIPTION' | 'REGULARISATION' | 'SUIVI';
export type RequestStatus = 'NEW' | 'RECEIVED' | 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED';

export interface ServiceRequest {
  id: number;
  reference: string;
  kind: RequestKind;
  kind_label: string;
  child: ChildMinimal | null;
  child_first_name: string | null;
  parent_name: string | null;
  contact: string | null;
  to_structure: Structure;
  category: string;
  message: string | null;
  wants_new_appointment: boolean;
  status: RequestStatus;
  status_label: string;
  reply: string;
  /** Personne qui a pris la demande en charge. */
  handled_by_name?: string | null;
  /** Quartier et commune du profil (demande de suivi). */
  child_place?: string | null;
  /** Demande de suivi pas encore acceptée par cette sage-femme : ni nom, ni contact, ni message, ni profil. */
  identity_hidden?: boolean;
  history: HistoryEntry[];
  step_info: { title: string; date: string | null; status: string; status_label: string } | null;
  created_at: string;
  updated_at: string;
}

export interface Message {
  id: number;
  from_family: boolean;
  kind: 'TEXT' | 'APPOINTMENT' | 'SYSTEM';
  kind_label: string;
  body: string;
  step: number | null;
  sender_name: string;
  read_at: string | null;
  created_at: string;
}

export interface Conversation {
  id: number;
  subject: string;
  structure: Structure;
  child: ChildMinimal | null;
  family_name: string;
  last_message: Message | null;
  unread: number;
  created_at: string;
  updated_at: string;
}

export interface ProDashboard {
  role: Role;
  stats: Record<string, number | null>;
  /** Notifications minimales (sans identité) : demande de suivi, dossier de naissance à accepter. */
  notifications?: { kind: 'SUIVI' | 'BIRTH'; reference: string; at: string; text: string }[];
}

export const ROLE_HOME: Record<Role, string> = {
  PARENT: '/famille',
  SANTE: '/sante',
  AGENT: '/agent',
  PRESCOLAIRE: '/prescolaire',
  SOCIAL: '/social',
  SAGE_FEMME: '/sagefemme',
  MAIRIE: '/mairie',
  ADMIN: '/admin',
};

export const ROLE_OPTIONS: { role: Role; label: string; icon: string; demoUser: string }[] = [
  { role: 'PARENT', label: 'Parent', icon: 'family', demoUser: 'akouvi' },
  { role: 'PARENT', label: 'Maman enceinte', icon: 'baby', demoUser: 'efua' },
  { role: 'PARENT', label: 'Nouveau-né', icon: 'baby', demoUser: 'kafui' },
  { role: 'SAGE_FEMME', label: 'Sage-femme', icon: 'heart', demoUser: 'sagefemme' },
  { role: 'SANTE', label: 'Centre de santé', icon: 'heart', demoUser: 'sante' },
  { role: 'MAIRIE', label: 'Mairie', icon: 'clipboard', demoUser: 'mairie' },
  { role: 'AGENT', label: 'Agent communautaire', icon: 'home', demoUser: 'agent' },
  { role: 'PRESCOLAIRE', label: 'Préscolaire', icon: 'school', demoUser: 'prescolaire' },
  { role: 'PRESCOLAIRE', label: 'Crèche', icon: 'school', demoUser: 'creche' },
  { role: 'SOCIAL', label: 'Service social', icon: 'shield', demoUser: 'social' },
  { role: 'ADMIN', label: 'Admin', icon: 'key', demoUser: 'admin' },
];

/** Langues de l'application : français, éwé, kabyè. */
export type Lang = 'FR' | 'EWE' | 'KBP';
export const LANG_LABEL: Record<Lang, string> = { FR: 'Français', EWE: 'Éwé', KBP: 'Kabyè' };

/** Indicateurs d'impact (administration) : données de démonstration, jamais nominatives. */
export interface ImpactStats {
  donnees_fictives: boolean;
  note: string;
  generated_at: string;
  profils: { grossesses_suivies: number; enfants_suivis: number; consentement_partage_pct: number | null };
  rendez_vous: { passes_fixes_par_un_professionnel: number; honores: number; taux_honores_pct: number | null; a_regulariser: number;
    regularises_par_la_famille: number; rappels_envoyes: number; rappels_par_sms: number };
  orientations: { creees: number; confirmees: number; taux_confirmation_pct: number | null; delai_moyen_jours: number | null;
    en_attente_plus_de_3_jours: number };
  naissances: { declarees: number; transmises_a_la_mairie: number; confirmees_par_la_mairie: number; en_attente_de_la_famille: number };
  inclusion: { taches_agents_ouvertes: number; rappels_relayes_familles_sans_smartphone: number; rappels_relayes_termines: number;
    demandes_des_familles: number; parents_langue_locale: number };
  /** Les 5 dimensions de la petite enfance (voir shared/dimensions.ts). */
  dimensions: { code: string; label: string; etapes: number; faites: number; profils_concernes_pct: number | null }[];
}

/** Réponse du service USSD simulé (*123#). */
export interface UssdReply { text: string; end: boolean; sms_preview?: string | null; }

/** Résultat du rejeu d'une action faite hors connexion. */
export interface SyncResult {
  client_id: string;
  status: 'applied' | 'duplicate' | 'rejected' | 'error';
  http_status: number;
  data: unknown;
  message: string;
}
