/**
 * Les 5 dimensions de la petite enfance suivies par NUNYA KIDS, et les domaines du développement de l'enfant
 * qu'elles soutiennent. Repère de conception : le cadre « Nurturing Care » (soins attentifs) de l'OMS, de
 * l'UNICEF et de la Banque mondiale (2018). Ce lien est un principe de conception, pas une mesure : l'application
 * ne mesure ni n'évalue le développement d'un enfant et ne pose aucun diagnostic.
 *
 * Même correspondance côté serveur : DIMENSIONS dans backend/core/impact.py.
 */
export type DimensionCode = 'SANTE' | 'NUTRITION' | 'PRESCOLAIRE' | 'PROTECTION' | 'EVEIL';
export type Domain = 'Physique' | 'Cognitif' | 'Langage' | 'Socio-émotionnel';

export interface Dimension {
  code: DimensionCode;
  label: string;
  icon: string;
  /** Domaines du développement que la dimension soutient. */
  domains: Domain[];
  /** Pourquoi cette dimension compte pour le développement. */
  why: string;
  /** Ce que fait concrètement l'application. */
  app: string;
}

export const DOMAINS: Domain[] = ['Physique', 'Cognitif', 'Langage', 'Socio-émotionnel'];

export const DIMENSIONS: Dimension[] = [
  { code: 'SANTE', label: 'Santé', icon: 'heart', domains: ['Physique', 'Cognitif'],
    why: 'Un enfant suivi dès la grossesse grandit en meilleure santé, avec plus d’énergie pour jouer et apprendre.',
    app: 'Consultations prénatales et de l’enfant, vaccinations aux dates fixées par le centre de santé, suivi par une sage-femme, rappels discrets.' },
  { code: 'NUTRITION', label: 'Nutrition', icon: 'leaf', domains: ['Physique', 'Cognitif'],
    why: 'Bien manger pendant la grossesse et les premières années nourrit la croissance du corps et du cerveau.',
    app: 'Étapes nutrition du parcours, conseils avec des aliments locaux, orientation vers un service de nutrition.' },
  { code: 'PRESCOLAIRE', label: 'Éducation préscolaire', icon: 'school', domains: ['Cognitif', 'Langage', 'Socio-émotionnel'],
    why: 'La crèche et le jardin d’enfants préparent à l’école : parler, compter, vivre avec les autres.',
    app: 'Répertoire des crèches et jardins d’enfants, demandes d’inscription, orientation confirmée par la structure, entrée au primaire préparée.' },
  { code: 'PROTECTION', label: 'Protection', icon: 'shield', domains: ['Socio-émotionnel'],
    why: 'Un enfant déclaré à la naissance et entouré en sécurité peut faire confiance et s’exprimer.',
    app: 'Suivi de la déclaration de naissance jusqu’à la mairie, informations et orientation vers le service social avec l’accord du parent (pas un signalement officiel).' },
  { code: 'EVEIL', label: 'Éveil', icon: 'smile', domains: ['Langage', 'Cognitif', 'Socio-émotionnel', 'Physique'],
    why: 'Parler, chanter, jouer et lire avec l’enfant développent le langage, la pensée, les émotions et la motricité.',
    app: 'Activités d’éveil adaptées à l’âge, chansons et vidéos (même sans internet), orientation vers un service d’éveil.' },
];
