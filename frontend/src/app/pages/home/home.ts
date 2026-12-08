import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { environment } from '../../../environments/environment';
import { Icon, Logo } from '../../shared/icon';
import { DIMENSIONS, DOMAINS } from '../../shared/dimensions';
import { addDaysIso, DateBlock } from '../../shared/ui';

const demo = environment.demo;

/** Page d'accueil publique. */
@Component({
  selector: 'nk-home',
  imports: [RouterLink, DatePipe, DateBlock, Icon, Logo],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './home.html',
})
export class HomePage {
  protected readonly demo = demo;
  /** Sur téléphone, les fonctions se déplient au toucher. */
  protected readonly wide = window.innerWidth > 1000;
  /** Exemple fictif : date toujours à venir, jamais un dimanche. */
  protected readonly example = addDaysIso(new Date(addDaysIso(6)).getDay() === 0 ? 7 : 6);
  protected readonly start = demo ? { role: 'PARENT' } : { tab: 'inscription' };
  protected readonly links = [
    { id: 'probleme', label: 'Le problème' }, { id: 'solution', label: 'La solution' }, { id: 'dimensions', label: 'Les 5 dimensions' }, { id: 'acteurs', label: 'Les acteurs' },
    ...(demo ? [{ id: 'mise-en-oeuvre', label: 'Mise en œuvre' }] : []), { id: 'garanties', label: 'Garanties' },
  ];

  protected readonly dimensions = DIMENSIONS;
  protected readonly domains = DOMAINS;

  protected readonly stages = [
    { when: 'Grossesse', title: 'Les consultations', text: 'La sage-femme fixe les rendez-vous, la maman reçoit un rappel discret.' },
    { when: 'Naissance', title: 'La mairie', text: 'Le centre de santé transmet la fiche. La famille suit la démarche, qui reste un suivi et non un acte officiel.' },
    { when: 'De 0 à 2 ans', title: 'La santé', text: 'Vaccinations et consultations, aux dates fixées par le centre de santé.' },
    { when: 'De 3 à 5 ans', title: 'L’éveil', text: 'Orientation vers une crèche, un jardin d’enfants ou un service d’accompagnement.' },
    { when: '6 ans', title: 'Le primaire', text: 'L’entrée à l’école est préparée, sans étape oubliée.' },
  ];

  protected readonly facts = [
    { n: '23 %', text: 'des enfants de moins de cinq ans présentent un retard de croissance.', src: 'UNICEF Data, profil Togo (estimation modélisée)', url: 'https://data.unicef.org/country/tgo/' },
    { n: '20 %', text: 'des enfants de 36 à 59 mois fréquentent un programme d’éducation de la petite enfance.', src: 'UNICEF Data, profil Togo', url: 'https://data.unicef.org/country/tgo/' },
    { n: '19 %', text: 'des enfants de 24 à 59 mois ont bénéficié d’au moins quatre activités de stimulation précoce au cours des trois derniers jours.', src: 'UNICEF Data, profil Togo', url: 'https://data.unicef.org/country/tgo/' },
    { n: '45,2 %', text: 'taux brut de scolarisation préscolaire en 2024, contre 37,3 % en 2019.', src: 'UNICEF Togo, Éducation', url: 'https://www.unicef.org/togo/education-et-d%C3%A9veloppement' },
  ];

  protected readonly features = [
    { title: 'Pour la famille', items: [
      { icon: 'journey', t: 'Le parcours de l’enfant', d: 'Étapes et rendez-vous saisis par le parent ou confirmés par un professionnel autorisé : consultations, vaccinations, nutrition, éveil.' },
      { icon: 'mic', t: 'Un assistant en trois langues', d: 'Le parent touche une image ou pose sa question. En éwé et en kabyè, des voix humaines enregistrées, jamais de traduction automatique. Signe d’alerte : renvoi immédiat vers le centre de santé.' },
      { icon: 'bell', t: 'Des rappels discrets', d: `Dans l’application, et par SMS si un accord avec un opérateur le permet${demo ? ' (simulé dans le prototype)' : ''}. Jamais de donnée sensible dans le message.` },
      { icon: 'book', t: 'Des conseils pratiques', d: 'Nutrition, hygiène, éveil et protection. ' + (demo ? 'Contenus de démonstration ; dans le pilote, chacun sera validé et daté par un professionnel.' : 'Chaque contenu doit être validé et daté par un professionnel.') },
    ] },
    { title: 'Entre les services', items: [
      { icon: 'baby', t: 'De la grossesse à la mairie', d: 'Le même profil suit la grossesse puis l’enfant. La famille voit où en est l’enregistrement de la naissance.' },
      { icon: 'send', t: 'Des orientations suivies', d: 'Une fiche minimale part vers le service, qui confirme la prise en charge. La famille sait où aller.' },
      { icon: 'key', t: 'Un accès limité par rôle', d: 'Chaque agent ne voit que les tâches et les orientations qui le concernent. Chaque consultation est journalisée.' },
      { icon: 'lock', t: 'La protection des mineurs', d: 'Le minimum de données, l’accord du parent, et la suppression ou la rectification à sa demande.' },
    ] },
    { title: 'Même sans smartphone ni internet', items: [
      { icon: 'offline', t: 'Hors connexion', d: 'L’application s’ouvre sans réseau. Les actions sont gardées sur le téléphone et envoyées une seule fois au retour du réseau.' },
      { icon: 'keypad', t: 'Téléphone simple (*123#)', d: `Prochain rendez-vous, état de l’acte de naissance ou demande de rappel par USSD (${demo ? 'simulation, ' : ''}opérateur à associer).` },
      { icon: 'family', t: 'Des relais de proximité', d: 'Les agents communautaires transmettent les rappels de vive voix. Un service essentiel ne dépend jamais de l’application.' },
    ] },
  ];

  protected readonly actors = [
    { icon: 'family', name: 'Parents et tuteurs', d: 'Suivent le parcours, reçoivent rappels et orientations', q: { role: 'PARENT' } },
    { icon: 'heart', name: 'Sages-femmes', d: 'Suivent les grossesses et fixent les consultations', q: { compte: 'sagefemme' } },
    { icon: 'syringe', name: 'Centres de santé', d: 'Confirment les rendez-vous et créent des orientations', q: { role: 'SANTE' } },
    { icon: 'clipboard', name: 'Mairies (état civil)', d: 'Reçoivent les fiches de naissance et informent la famille', q: { compte: 'mairie' } },
    { icon: 'home', name: 'Agents communautaires', d: 'Relaient les rappels et accompagnent les familles', q: { role: 'AGENT' } },
    { icon: 'school', name: 'Crèches et préscolaire', d: 'Confirment l’accueil des enfants orientés', q: { role: 'PRESCOLAIRE' } },
    { icon: 'shield', name: 'Services sociaux', d: 'Suivent les orientations selon leurs missions', q: { role: 'SOCIAL' } },
    { icon: 'key', name: 'Administration', d: 'Gère les rôles, les contenus, le journal d’accès et les indicateurs', q: { role: 'ADMIN' } },
  ];

  protected readonly steps = [
    { t: 'Comprendre et valider', d: 'Rencontrer parents, agents de santé, structures préscolaires et acteurs sociaux' },
    { t: 'Concevoir', d: 'Parcours utilisateurs, maquettes, rôles, autorisations et messages d’information' },
    { t: 'Construire un prototype', d: 'De la grossesse à 6 ans, naissance et mairie, assistant en trois langues, hors connexion' },
    { t: 'Tester', d: 'Essai avec un petit groupe volontaire, retours et corrections' },
    { t: 'Préparer un pilote', d: 'Périmètre limité, responsabilités, formation et support avant toute mise en service' },
  ];

  protected readonly rules = [
    { t: 'Aucun diagnostic', d: 'L’application ne formule aucun diagnostic et ne recommande aucun traitement. Elle complète les carnets officiels, sans les remplacer.' },
    { t: 'Confidentialité des enfants', d: 'Accord du parent, accès par rôle, journal des accès, suppression ou rectification à la demande.' },
    { t: 'Information fiable', d: `${demo ? 'Dans le pilote, les contenus de santé et de nutrition seront validés et datés par des professionnels' : 'Les contenus de santé et de nutrition doivent être validés et datés par des professionnels'}. Aucun conseil médical personnalisé automatisé.` },
    { t: 'Langage simple', d: 'Pictogrammes, voix enregistrées en éwé et en kabyè, essais avec les familles et accompagnement par des relais de proximité.' },
    { t: 'Accords avec les institutions', d: 'Aucun accès aux systèmes d’une structure sans accord formel. Démarrage par un pilote limité.' },
    ...(demo ? [{ t: 'Démonstration fictive', d: 'Le prototype présenté au concours utilise uniquement des données fictives. Aucune donnée réelle d’enfant n’est collectée.' }] : []),
  ];
}
