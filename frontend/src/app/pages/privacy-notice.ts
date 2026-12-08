import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { environment } from '../../environments/environment';
import { ApiService } from '../core/api.service';
import { PrivacyInfo } from '../core/models';
import { Logo } from '../shared/icon';
import { PageHeader } from '../shared/ui';

const UNKNOWN = 'À préciser avant l’ouverture du site aux familles';

/** Information obligatoire avant toute inscription (loi n° 2019-014, article 35). Durées : backend/core/privacy.py. */
@Component({
  selector: 'nk-privacy-notice',
  imports: [Logo, PageHeader, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `.notice{padding:var(--s1) var(--s5) var(--s5);font-size:var(--t-md);line-height:1.65} .notice ul{margin:0 0 var(--s2);padding-left:20px} .notice p{margin:0 0 8px} .notice p:last-child{margin:0}
    .page{max-width:860px;margin:0 auto;display:flex;flex-direction:column;gap:18px}`,
  template: `
  <div class="top-bar"><a class="logo" routerLink="/"><nk-logo [size]="40" /><div><b>NUNYA KIDS</b><small>Retour à l'accueil</small></div></a></div>
  <div class="main page">
    <nk-page-header title="Vos données personnelles" subtitle="Ce que NUNYA KIDS enregistre, pourquoi, pour combien de temps, et vos droits" />
    @if (demo) { <div class="alert alert-info">Vous êtes sur la démonstration : toutes les données sont fictives et restent dans votre navigateur.
      Cette page décrit le fonctionnement prévu du service réel.</div> }

    <div class="card"><div class="card-header"><h2 class="card-title">Qui est responsable ?</h2></div><div class="notice">
      <p><b>Responsable :</b> {{ info().controller || unknown }}</p>
      <p><b>Pour exercer vos droits :</b> {{ info().contact || unknown }}</p>
      <p><b>Hébergement des données :</b> {{ info().hosting || unknown }}</p></div></div>

    <div class="card"><div class="card-header"><h2 class="card-title">Ce que nous enregistrons</h2></div><div class="notice"><ul>
      <li><b>Pour le parent :</b> nom affiché, identifiant, langue, et numéro de téléphone si vous le donnez.</li>
      <li><b>Pour l'enfant :</b> prénom et date de naissance. Pour une grossesse : date prévue.</li>
      <li><b>Pour le suivi :</b> rendez-vous, rappels, orientations, dossier de naissance, demandes et messages.</li>
      <li><b>Pour la localisation, si vous l'indiquez :</b> pays, commune et quartier où vit l'enfant, lieu de naissance, structure de suivi et déménagements signalés. Jamais d'adresse précise.</li>
      <li><b>Pour la sécurité :</b> type d'appareil connecté et journal des consultations.</li></ul>
      <p>Aucun diagnostic, aucun résultat médical, aucune photo. Mais suivre une grossesse ou demander une aide sociale est une information
        sensible : nous ne l'enregistrons qu'avec votre accord.</p></div></div>

    <div class="card"><div class="card-header"><h2 class="card-title">Pourquoi, et qui peut les voir</h2></div><div class="notice">
      <p>Ces informations servent uniquement à organiser le parcours de votre enfant, de la grossesse à 6 ans. Elles ne sont ni vendues, ni utilisées pour de la publicité.</p>
      <ul><li><b>Centre de santé et sage-femme :</b> le numéro du profil, l'âge et les rendez-vous qu'ils fixent. Pour une naissance : le prénom de l'enfant et votre nom. La sage-femme qui accepte votre demande de suivi voit aussi votre nom, votre quartier et votre commune.</li>
        <li><b>Services qui vous suivent :</b> votre nouveau quartier et votre nouvelle commune, si vous signalez un déménagement.</li>
        <li><b>Mairie :</b> la fiche de naissance transmise par le centre de santé.</li>
        <li><b>Service social, crèche, préscolaire :</b> l'orientation ou la demande qui leur est adressée.</li>
        <li><b>Service à qui vous écrivez :</b> votre nom et vos messages.</li>
        <li><b>Agent communautaire :</b> votre numéro, si vous demandez à être rappelé.</li>
        <li><b>Fournisseur de SMS :</b> votre numéro et un texte sans information sur l'enfant.</li></ul>
      <p>Si vous parlez à l'assistant, votre navigateur peut envoyer le son à son fournisseur, parfois hors du Togo. Vous pouvez toujours écrire à la place.</p>
      <p>Si vous activez les réponses par intelligence artificielle, vos questions et l'âge de l'enfant sont envoyés à Groq, aux États-Unis, sans les prénoms connus ni les numéros de téléphone. Groq peut les garder 30 jours au plus. Vous pouvez désactiver ce choix à tout moment.</p>
      <p>Les personnes qui prêtent leur voix en éwé ou en kabyè donnent leur accord avant d'enregistrer. Leur nom n'est pas montré aux familles, et leurs enregistrements sont retirés sur demande.</p>
      <p>Les vidéos pour enfants viennent de YouTube (Google) : ouvrir leur page lui transmet l'adresse internet de votre appareil. Aucune information sur votre enfant n'est envoyée.</p></div></div>

    <div class="card"><div class="card-header"><h2 class="card-title">Ce qui est obligatoire</h2></div><div class="notice">
      <p>Un identifiant, un mot de passe, et soit le prénom et la date de naissance de l'enfant, soit la date prévue de la grossesse : sans cela, le profil ne peut pas être créé.</p>
      <p>Le téléphone, les SMS et le partage avec les services sont facultatifs. Sans partage, les professionnels ne peuvent pas inscrire de rendez-vous dans l'application.</p></div></div>

    <div class="card"><div class="card-header"><h2 class="card-title">Combien de temps</h2></div><div class="notice"><ul>
      <li><b>Profil de l'enfant :</b> jusqu'à ses 7 ans. Nous vous prévenons alors, et il est effacé 30 jours plus tard.</li>
      <li><b>Suivi de grossesse sans naissance déclarée :</b> un an après la date prévue, avec le même délai de 30 jours.</li>
      <li><b>Suivi arrêté :</b> un an, puis effacement sans message.</li>
      <li><b>Compte sans aucune utilisation :</b> deux ans. Un SMS vous prévient si votre numéro est vérifié, et le compte est effacé 30 jours plus tard.</li>
      <li><b>Journal des consultations :</b> un an.</li></ul></div></div>

    <div class="card"><div class="card-header"><h2 class="card-title">Si vous prêtez votre voix</h2></div><div class="notice">
      <p>La page « <a class="link" routerLink="/preter-ma-voix">Prêter ma voix</a> » réunit, sans compte, des phrases écrites et des voix en éwé et en kabyè.
        Elle est réservée aux personnes de 18 ans ou plus. Une voix est une donnée personnelle.</p><ul>
      <li><b>Ce qui est gardé :</b> vos phrases, vos enregistrements, vos avis, un prénom ou surnom facultatif et la date de vos accords.
        Pas de nom complet, de téléphone ni de courriel. Votre navigateur garde un code secret qui vous reconnaît.</li>
      <li><b>Accord obligatoire :</b> vos envois sont écoutés par d'autres participants et par l'équipe ; ceux qui sont validés peuvent servir à l'assistant des familles.</li>
      <li><b>Accord facultatif :</b> servir plus tard à entraîner une intelligence artificielle. Seuls les envois validés, sans votre surnom, entrent dans les fichiers préparés pour cela.
        Vous pouvez retirer cet accord à tout moment : vos envois sortent alors de tout prochain fichier. Une intelligence artificielle déjà entraînée ne peut pas oublier ce qu'elle a appris.</li>
      <li><b>Tout effacer :</b> bouton « Effacer tous mes envois » sur la page, depuis le même téléphone.</li></ul>
      <p><b>Depuis l'assistant</b> (familles connectées) : quand vous choisissez l'éwé ou le kabyè, l'assistant vous propose de donner votre voix.
        Rien n'est enregistré sans votre accord. Ce qui est gardé : la phrase dite, le son, la phrase écrite si vous l'ajoutez, la date de votre accord
        et votre choix pour l'intelligence artificielle. Le son est d'abord gardé sur votre téléphone, puis envoyé à l'équipe, qui l'écoute avant tout usage ;
        votre nom n'est jamais montré. Vous pouvez retirer chaque don dans l'assistant ; il est aussi effacé avec votre compte et figure dans la copie de vos données.
        Aujourd'hui, aucun fichier d'entraînement n'est préparé à partir de ces dons.</p></div></div>

    <div class="card"><div class="card-header"><h2 class="card-title">Vos droits</h2></div><div class="notice"><ul>
      <li><b>Voir et copier</b> vos données : « Confidentialité et langue » ou « Mon compte ».</li>
      <li><b>Corriger</b> une information, <b>retirer</b> votre accord de partage, <b>effacer</b> un profil : « Confidentialité et langue ».</li>
      <li><b>Effacer tout votre compte :</b> « Mon compte ».</li></ul>
      <p>Si nous ne répondons pas sous un mois, vous pouvez saisir l'Instance de protection des données à caractère personnel (IPDCP) :
        <a class="link" href="https://ipdcp.tg" target="_blank" rel="noopener">ipdcp.tg</a>, contact&#64;ipdcp.tg, +228 22 25 13 34.</p>
      <p class="small muted">Loi togolaise n° 2019-014 du 29 octobre 2019.</p></div></div>
  </div>`,
})
export class PrivacyNoticePage {
  protected readonly demo = environment.demo;
  protected readonly unknown = UNKNOWN;
  protected readonly info = signal<PrivacyInfo>({ controller: '', contact: '', hosting: '' });
  constructor() {
    if (!this.demo) inject(ApiService).privacyInfo().subscribe({ next: (i) => this.info.set(i), error: () => {} });
  }
}
