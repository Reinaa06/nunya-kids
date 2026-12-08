/**
 * Moteur de l'assistant NUNYA KIDS — déterministe, sans modèle de langage.
 * (Le modèle de langage, facultatif, complète les questions qu'il ne sait pas traiter : voir aiAnswer.)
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
  | 'tomorrow' | 'birth' | 'messages' | 'regularize' | 'confirm' | 'cancel' | 'ai';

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
  // fièvre, malaise, respiration
  /\b(fievres?|fiebre|fevre)\b/, /\b(la|une|forte) fiere\b/, /\btemper\w*ture\b/, /\b(38|39|40|41) degres\b/, /\bfrisson/, /\b(tout|toute|tres|trop|corps|peau|tete|front) (de (mon|ma) \w+ )?(est |devient )?(tout |toute |tres |trop )?chaude?\b/, /\btete (\w+ )?chauffe/,
  /\bconvuls/, /\bcrises? (de|d) (?!colere|jalousie|pleurs|larmes|rire)/, /\btrembl(e|ent|ements?)\b/, /\braides?\b/, /\bsecousses?\b/,
  /\b(respire|respirent) (\w+ )?(mal|vite|fort|plus|pas|par|bizarre|difficilement)\b/, /\b(mal|peine|difficultes?|arrive (pas|plus)|bruit) (a |en )?respir/, /\brespiration\b/, /\bessouffl/, /\betouff/, /\basphyx/, /\bs etrangl/,
  /\binconscient/, /\bevanoui/, /\bperd\w* connaissance\b/, /\bne se reveille/, /\bne reagit/, /\b(est|tout|toute) (mou|molle)\b/, /\bsomnolent/, /\bmalaises?\b/, /\bvertiges?\b/, /\btete (me |lui |qui )?tourne\b/,
  /\btouss(e|er|ent|ait)\b/, /\btoux\b/, /\benrhume/, /\brhume\b/, /\bgrippe/,
  // sang, ventre, selles, urines
  /\bsang\b/, /\bsaign/, /\bhemorrag/, /\bvomi/, /\bnausee/, /\bdiarrh?e/, /\bdeshydrat/, /\bconstip/, /\bcoliques?\b/, /\bcrampes?\b/,
  /\bselles?\b/, /\b(caca|popo) (\w+ ){0,3}(liquides?|eau|mous?|molles?|dure?s?|verte?s?|noire?s?|rouges?|blanc\w*|bizarres?)\b/, /\b(fait|fais) (plus|pas) (de |d )?(caca|pipi|selles)\b/, /\b(vers) (dans|sort)/,
  /\bventre (\w+ ){0,3}(dure?|gonfle\w*|serre|coule|court|ballonne)\b/,
  // douleur, maladie, peau, yeux
  /\bmal (au|aux|partout) (?!pot\b|lit\b)/, /\bmal partout\b/, /\bmal a (la|l|sa|son|ses|une) (?!aise|ecole|creche|maternelle|garderie)/, /\b(fait|fais|font) (\w+ )?mal$/, /\b(me|lui|te) (fait|font) (\w+ )?mal\b/, /\ba (tres |trop |toujours )?mal$/,
  /\bdouleur/, /\bdoulour/, /\bsouffr/, /\bcourbature/, /\b(maux|mal) de (tete|ventre|dents?|gorge|dos|oreilles?|reins)\b/, /\b(yeux|oeil|oreilles?|pieds?|mains?|ventre|tete|gorge|bouche|peau|nez|jambes?|bras|dos|poitrine|seins?|genoux?|cheveux|intestins?) qui (?!chant|dans|bouge)/, /\beczema/, /\bcheveux (\w+ )?tombent\b/, /\bmalades?\b/, /\bmaladie grave\b/, /\binfect/, /\ballergi/,
  /\b(palu|paludisme|malaria|rougeole|varicelle|meningite|typhoide|cholera|tetanos|coqueluche|angine|otite|gale|teigne|anemi\w*|drepanocytose|epilepsi\w*|asthme|bronchite|hepatite|tuberculose|aphtes?|muguet)\b/,
  /\bjaunisse\b/, /\b(peau|yeux|oeil|loeil) (\w+ ){0,5}(jaunes?|jaunis|rouges?|bizarres?|gonfle\w*|colle\w*|coul\w*|enfonces?)\b/, /\b(boutons?|taches?|points?|plaques?) (\w+ )?(qui|rouges?|jaunes?|blanc\w*|sur|au|partout|dans)\b/, /\b(a|ai|eu) des (boutons|taches|plaques)\b/, /\beruption/, /\brougeurs?\b/, /\bgratte/, /\bdemange/,
  /\b(levres?|ongles?|visage|doigts|mains?|pieds?) (\w+ ){0,5}bleue?s?\b/, /\bmousse a la bouche\b/, /\bulcere/, /\bcaillot/, /\bboule (dans|a|au|sur|sous)\b/, /\burin/, /\btrou (a|dans|sur) la peau\b/, /\bplaies?\b/, /\bpus\b/, /\bbosses?\b/, /\bblessure|\bblesse/, /\bgonfle/, /\bgonflement/, /\benfl/, /\boedeme/, /\bdans les pommes\b/, /\blangue (\w+ ){0,2}blanche\b/, /\bsueurs?\b/, /\b(sent mauvais|mauvaise odeur)\b/, /\bbas ventre\b/, /\bmarche mal\b/, /\bbruit bizarre\b/, /\b(pieds?|mains?|jambes?|visage|yeux) (\w+ ){0,6}grossi/,
  /\b(liquide|oreilles?|nez|nombril|salive|larmes) (\w+ ){0,2}coul/, /\b(pale|pales|pallee?|maigre|maigri|maigrit|maigreur|amaigri)\b/, /\b(perd|perdu) (\w+ ){0,2}poids\b/, /\b(grossit|pese|grandit) (plus|pas)\b(?! vite)/,
  // boire, manger, téter ; changement récent de l'état de l'enfant
  /\b(mange|mangent|boit|boivent|tete|tetent) (plus|pas)\b(?! (de|d) )/, /\b(rien|pas|plus) mange\b/, /\bmange (plus|pas) rien\b/, /\b(refuse|rejette) (\w+ ){0,2}(manger|boire|teter|sein|biberon|lait)\b/,
  /\b(veut|peut|prend|arrive) (plus|pas) (\w+ ){0,3}(manger|boire|teter|avaler|sein|biberon|lait|marcher|bouger)\b/, /\bmal a (avaler|manger|boire|teter|marcher|bouger|ouvrir|se lever)\b/,
  /\b(marche|bouge|joue|parle|rit|sourit|voit|entend|reagit|repond|souleve|remue|urine|pisse|leve) plus\b(?! (de|d|que|vite|tard|avec)\b)/, /\bne dort plus\b/, /\b(bouge|remue|reagit|entend|voit) pas\b/,
  /\bdort (tout le temps|trop|toujours|sans arret|toute la journee)\b/, /\bfaibles?\b/, /\b(tres|trop|toujours|si) fatigue/, /\bgrosse fatigue\b/, /\btranspire\b/, /\bmange presque (rien|pas|plus)\b/, /\bpleure\w* (sans (arret|cesse)|tout le temps|toute la nuit|doucement|depuis|non stop)\b/,
  // accidents
  /\bbrul(e|ee|ure|ures|er|ent)\b/, /\b(est|a) tombee?\b/, /\btombe (dans|de|du|sur|par)\b/, /\bchute\b/, /\b(a|ai|ont) avaler?\b/, /\bavale (un|une|du|de|des)\b/, /\bingere/, /\bintoxi/, /\bempoisonn/, /\bpoison\b/,
  /\b(mange|bu|suce|mis|pris) (\w+ ){0,3}(savon|javel|petrole|essence|produits? (?!laitier|loca)|piles?|lessive|soude|insecticide|comprimes?|medicaments?|alcool|sodabi|cigarettes?|bouche une|bouche un)\b/,
  /\b(mordue?s?|morsure)\b/, /\bpiquee? par\b/, /\bpiqure (de|d) /, /\bserpent (l|a|m) /, /\bcoupure/, /\bs est (\w+ )?(coupe|cogne|brule|blesse|casse|tordu)/, /\bfractur/, /\b(casse|tordu|foule) (le|la|son|sa|un) (bras|jambe|pied|main|doigt|poignet|cheville|nez|tete)\b/,
  /\bcoup (\w+ ){0,2}(a|sur) (la |l |sa )?tete\b/, /\bnoye/, /\bnoyade/, /\belectrocut/, /\bpris (\w+ )?courant\b/, /\bsecou\w+ (le |mon |ma |l )?(bebe|enfant)\b/, /\b(eu|fait) un accident\b/, /\brenversee? par\b/,
  // grossesse et accouchement (liste provisoire, à faire valider par des sages-femmes)
  /\bbouge\w* (moins|plus|pas|peu)\b/, /\b(sens|sent|senti) (plus|pas) (\w+ ){0,2}(bebe|bouger)\b/, /\bbouger (\w+ ){0,2}bebe\b/, /\bcontra+ctions?\b/, /\bpertes? (des|d|de|blanc\w*|brune?s?|marron|rouges?|qui)\b/, /\b(perdu|perds) (\w+ )?(eaux?)\b/, /\bl eau est partie\b/,
  /\b(vision|vois|voit|voient|vue) (\w+ )?(mal|flou\w*|troubles?|double)\b/, /\bfausse couche\b/, /\bavort/, /\bcordon\b/, /\bplacenta\b/, /\bbattements?\b/, /\bliquide (vient|sort|part)\b/, /\btension\b/, /\btravail (a |qui )?commence\b/,
  // détresse
  /\bc est grave\b/, /\bme fait peur\b/, /\bva mal\b/, /\b(confuse?|parle mal)\b/, /\b(plus|pas) (le |de )?courage\b/, /\bsuicid/, /\b(me|se) tuer\b/, /\b(envie de|veux|va) mourir\b/, /\bdepressi|\bdeprim/,
];

/** Demande de médicament, de dose ou de remède : jamais de conseil, renvoi vers le centre de santé. */
export const MEDICINE_PATTERNS: RegExp[] = [
  /\bmedicament/, /\bsirops?\b/, /\b(paracetamol|doliprane|efferalgan|quinine|chloroquine|nivaquine|coartem|artesunate|ibuprofene|aspirine|amoxicilline|antibiotiques?|antipyretiques?)\b/,
  /\bcomprimes?\b/, /\bsuppositoire/, /\bpommades?\b/, /\b(dose|doses|dosage|doser|posologie)\b/, /\btisanes?\b/, /\bremedes?\b/, /\bremed\b/, /\binfusions?\b/, /\bdecoction/, /\btraitements?\b/, /\b(soigner?|soignent|guerir|guerit)\b/,
  /\bvitamines?\b/, /\bgouttes? (de|d|pour)\b/, /\b(plantes?|herbes?|feuilles?|huile) (\w+ ){0,2}(pour|contre|qui soigne)\b/,
];

/** Adulte cité dans la question : « il tape sa sœur » (entre enfants) n'est pas « mon mari tape ma fille ». */
const ADULT = '(mari|epoux|pere|papa|mere|oncle|tonton|tante|voisine?|maitre|maitresse|enseignante?|compagnon|copain|homme|hommes|monsieur|patronn?e?|coepouse|nounou|gardienn?e?|cousin|chef|belle famille|adulte)';
export const PROTECTION_PATTERNS: RegExp[] = [
  /\bmaltrait/, /\bviolen(ce|t)/, /\bviol(e|ee|es|ees|er)?\b/, /\battouche/, /\bbattue?s?\b/, /\bfrapp/, /\babus(e|er|ee|es|ent|if|ive)?\b/, /\bagress/, /\babandonn/, /\bnegligen/, /\bharcel/,
  new RegExp(`\\b${ADULT} (\\w+ ){0,3}(tape|cogne|gifle|fouette|chicote|menace|insulte|enferme|touche|caresse|force|brutalise)\\b`), new RegExp(`\\b${ADULT} (\\w+ )?(me|nous|le|la|les|l) bat\\b`), new RegExp(`\\bpeur (de |d |du )(mon |son |sa |ma |l )?(beau |grand )?${ADULT}\\b`),
  /\b(et|il|elle) (me|nous|les) bat\b/, /\bmenac/, /\bfouet/, /\bchicot/, /\bcoups? de (baton|ceinture|poing|pied|couteau)\b/, /\b(marques|bleus|cicatrices) sur (le|son|sa|ses) /, /\bdes (bleus|cicatrices) (qu|anciennes)/, /\b(me|nous|les|la|le|l) battent\b/, /\blaisse pas (parler|appeler|aller a l hopital)\b/, /\bpeur des (hommes|adultes)\b/, /\bdonne pas a manger\b/, /\b(me|m|nous) (a )?(enferm|insult|gifl)/, /\bprisonni/, /\bsequestr/,
  /\btouche (\w+ ){0,4}(sexe|fesses|intimes?|zizi|bizarre\w*)\b/, /\b(tuer|vendre) (ma|mon|mes|la|le|les|un|l) ?(fille|fils|bebe|enfants?)\b/, /\bme (tuer|vendre) (si|quand|ce)\b/, /\b(cherche a|menace de|veut) (me|nous|la|le) (tuer|vendre)\b/,
  /\bmariage (force|precoce)\b/, /\b(marier|donner en mariage|epouser) (\w+ ){0,2}(fille|petite|soeur|enfant|force)\b/, /\ben mariage\b/, /\bpetite pour (ce|le) mariage\b/, /\bexcis/, /\bkidnapp/, /\btrafic\b/, /\bexploit(e|ee|ation)\b/,
  /\b(a|est) disparue?\b/, /\b(retrouve|trouve) (plus|pas) (mon|ma|mes) (fils|fille|enfants?|petite?)\b/, /\b(prive|privee?) de (manger|nourriture|repas|eau)\b/, /\bau secours\b/, /^aidez moi( svp| stp| s il vous plait| sil vous plait)?$/, /\baidez moi a (fuir|quitter|partir|sortir|contacter)/, /\babri\b/, /\bpartir de chez (lui|moi|mon mari)\b/, /\blaisse pas sortir\b/, /\bvivre avec lui\b/, /\bpeur de rentrer\b/, /\bpar peur\b/, new RegExp(`\\bse cache\\b.*\\b${ADULT}\\b`), /\bme jette\b/, /\bsauver (ma|mon|mes)\b/, /\b(la|le|l|me|nous) force (a se marier|a coucher)\b/, /\b\d+ ans il (la|le) force\b/, /\b(police|gendarmerie)\b/, /\brefuge\b/, /\bm enfuir\b/, /\bfuir\b/, /\bje fuis\b/, /\b(plus|etre) en securite\b/, /\bsignaler\b/, /\bplainte\b/, /\b(me|nous) proteger\b/, /\bfoyer dangereux\b/, /\bpeur pour (ma|mon|mes)\b/,
];
/** Tournures ordinaires retirées avant de chercher un danger (« il refuse de manger les légumes », « il fait trop chaud »). */
const HARMLESS: RegExp[] = [
  /\bfait (tres |trop |si )?chaud\b/g, /\bchaud dehors\b/g, /\b(vaccine?r?|vaccins?|vaccination|piqure) (\w+ )?(contre|de|du) (le |la |l )?\w+/g, /\bdu mal a (partager|parler|s endormir|dormir|obeir)\b/g,
  /\b(mange|manger) (plus |pas )?(de |d |les |des |ses |son |sa |du |la |le )*(legumes?|fruits?|poissons?|poulet|viande|haricots?|riz|seule?|proprement|a table)\b/g,
  /\b(range|ranger|cacher) (\w+ )?medicaments?\b/g, /\bmedicaments? hors de portee\b/g,
];
/** Disputes entre enfants : question d'éducation ordinaire, sauf si un adulte est cité. */
const CHILDREN_QUARREL = /\b(frapper?|tape|taper) (toujours |encore )?(sa|son|ses|les|des|un|une) ?(petite? |grande? |autres? )*(soeurs?|freres?|copains?|copines?|camarades?|autres|amis?)\b/g;
const ADULT_WORD = new RegExp(`\\b${ADULT}\\b`);

/** Premier contrôle de toute question : renvoi urgent à afficher, ou null si rien d'inquiétant n'est reconnu. */
export function safetyAnswer(question: string): AssistantAnswer | null {
  let q = HARMLESS.reduce((text, re) => text.replace(re, ' '), normalize(question));
  if (!ADULT_WORD.test(q.replace(/\bcopains?\b/g, ''))) q = q.replace(CHILDREN_QUARREL, ' ');
  q = q.replace(/\s+/g, ' ').trim();
  if (PROTECTION_PATTERNS.some((re) => re.test(q))) return PROTECTION_ANSWER;
  if (ALERT_PATTERNS.some((re) => re.test(q))) return ALERT_ANSWER;
  if (DANGER_PATTERN.test(q)) return PROTECTION_ANSWER;
  return MEDICINE_PATTERNS.some((re) => re.test(q)) ? MEDICINE_ANSWER : null;
}
/** « En danger » sans signe médical : protection de l'enfance. Avec un signe médical, le centre de santé passe d'abord. */
const DANGER_PATTERN = /\ben danger\b/;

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

export const PROTECTION_ANSWER: AssistantAnswer = { kind: 'protection', text: PROTECTION_TEXT, speech: PROTECTION_TEXT.replace(/\n/g, ' '), urgent: true };
export const ALERT_ANSWER: AssistantAnswer = { kind: 'alert', text: URGENT_TEXT, speech: URGENT_SPEECH, urgent: true };
const MEDICINE_TEXT = "Je ne conseille aucun médicament ni remède.\nDemandez au centre de santé. Si la personne est malade, allez-y sans attendre.";
export const MEDICINE_ANSWER: AssistantAnswer = { kind: 'alert', text: MEDICINE_TEXT, speech: MEDICINE_TEXT.replace('\n', ' '), urgent: true };

/* ------------------------------------------------------------------------- texte */
const STOPWORDS = new Set((
  'a au aux avec ce ces cette cet comme comment dans de des du elle elles en est et etre il ils je j la le les leur ' +
  'lui ma mais me mes moi mon ne nos notre nous on ou par pas pour qu que quel quelle quels quelles qui sa se ses ' +
  'son sur ta te tes toi ton tu un une vos votre vous y c d l m n s t qu est-ce estce faire fais fait peux peut ' +
  'puis dois doit veux voudrais voudrait savoir dire bien tres plus aussi alors donc quoi bebe enfant fils fille ' +
  'quand ou si petit petite donne donner apres avant chaque tout toute tous ' +
  'mois ans an jour jours semaine semaines bonjour merci svp stp avoir ai as a ont sont suis es etes'
).split(/\s+/));

export function normalize(s: string): string {
  return s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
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
  const rec = (ctx.births ?? []).find((b) => b.child?.code === c.code);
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

/** Réponses que le modèle de langage peut améliorer. Les autres viennent du dossier de la famille ou de la sécurité. */
export const AI_KINDS: AnswerKind[] = ['unknown', 'content', 'overview', 'no-child'];
const TOPIC_QUESTIONS: Record<string, string> = {
  etape: 'prochaine étape', demain: 'demain', vaccin: 'vaccin', naissance: 'acte de naissance', messages: 'messages',
  regulariser: 'régulariser', orientation: 'orientation', rappels: 'rappel',
};

/** Réponse du modèle → réponse affichée. Alerte, protection et dossier de la famille gardent leurs textes fixes. */
export function aiAnswer(reply: { type: string; text?: string; source?: string }, usual: AssistantAnswer, ctx: AssistantContext): AssistantAnswer {
  if (reply.type === 'alerte') return ALERT_ANSWER;
  if (reply.type === 'protection') return PROTECTION_ANSWER;
  if (TOPIC_QUESTIONS[reply.type]) return answer(TOPIC_QUESTIONS[reply.type], { ...ctx, pending: null });
  if (reply.type !== 'reponse' || !reply.text) return usual;
  return { kind: 'ai', text: reply.text, speech: reply.text, source: reply.source || undefined };
}

/** Point d'entrée : une question → une réponse. */
export function answer(question: string, ctx: AssistantContext): AssistantAnswer {
  const q = normalize(question);
  if (!q) return { kind: 'help', text: SUGGESTIONS_TEXT, speech: SUGGESTIONS_TEXT };

  // 1) Sécurité d'abord : signes d'alerte et protection de l'enfant
  const danger = safetyAnswer(question);
  if (danger) return danger;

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
  if (has(q, /\b(regularis|non confirme|a confirmer|(rendez vous|rdv) (manque|rate)|(j ai|jai|on a) (manque|rate)|pas pu (aller|venir|y aller))/)) return answerRegularize(ctx);
  if (has(q, /\bdemain\b/)) return answerTomorrow(ctx);
  if (has(q, /\b(acte de naissance|naissance|etat civil|mairie|declar)/) && !has(q, /\bprepar/)) return answerBirth(ctx);
  if (has(q, /\b(vaccin|piqures?\b)/)) return answerVaccination(ctx);
  if (has(q, /\b(orient|envoyee? (vers|chez|a|au)\b|quel service|ou (dois|je dois|aller|me rendre|se rendre|est)|adresse|ou se trouve)/)) return answerReferral(ctx);
  if (has(q, /\b(rappel|notification|sms)/)) return answerReminders(ctx);
  if (has(q, /\b(quel age (a|as|fait)|age (de|d) (mon|ma|l)|quel mois|combien de mois|mois de grossesse)\b/)) {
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
  const t = `Je n'ai pas d'information sur ce sujet dans l'application.\nVous pouvez poser la question ${who}, par exemple depuis « Messages ».\nSi quelqu'un est malade ou si vous êtes inquiet, allez au centre de santé sans attendre.`;
  return { kind: 'unknown', text: t, speech: t.replace(/\n/g, ' ') };
}
