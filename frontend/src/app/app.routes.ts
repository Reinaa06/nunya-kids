import { Routes } from '@angular/router';
import { environment } from '../environments/environment';
import { roleGuard, setupGuard } from './core/guards';
import { Shell } from './shared/shell';

const lib = () => import('./shared/library').then((m) => m.Library);
const parcoursType = () => import('./pages/journey-template').then((m) => m.JourneyTemplatePage);
const messages = () => import('./pages/messages').then((m) => m.MessagesPage);
const requests = () => import('./pages/pro/requests').then((m) => m.ProRequestsPage);
const births = () => import('./pages/pro/births').then((m) => m.BirthsPage);
const svc = () => import('./pages/famille/services');

export const routes: Routes = [
  { path: '', title: 'NUNYA KIDS', loadComponent: () => import('./pages/home/home').then((m) => m.HomePage) },
  { path: 'connexion', title: 'Connexion · NUNYA KIDS', loadComponent: () => import('./pages/auth/login').then((m) => m.LoginPage) },
  { path: 'parcours-type', title: 'Parcours type · NUNYA KIDS', loadComponent: parcoursType, data: { standalone: true } },
  { path: 'voix/:token', title: 'Voix · NUNYA KIDS', loadComponent: () => import('./pages/voice-studio').then((m) => m.VoiceStudioPage) },
  { path: 'preter-ma-voix', title: 'Prêter ma voix · NUNYA KIDS', loadComponent: () => import('./pages/contribute').then((m) => m.ContributePage) },
  { path: 'donnees-personnelles', title: 'Vos données · NUNYA KIDS', loadComponent: () => import('./pages/privacy-notice').then((m) => m.PrivacyNoticePage) },

  {
    path: 'famille', component: Shell, canActivate: [roleGuard('PARENT')], data: { role: 'PARENT' },
    children: [
      { path: '', title: 'Tableau de bord · NUNYA KIDS', loadComponent: () => import('./pages/famille/dashboard').then((m) => m.FamilyDashboard) },
      { path: 'parcours', title: 'Parcours · NUNYA KIDS', loadComponent: () => import('./pages/famille/journey').then((m) => m.JourneyPage) },
      { path: 'rendez-vous', title: 'Rendez-vous · NUNYA KIDS', loadComponent: () => import('./pages/famille/family-pages').then((m) => m.AppointmentsPage) },
      { path: 'rappels', title: 'Rappels · NUNYA KIDS', loadComponent: () => import('./pages/famille/family-pages').then((m) => m.RemindersPage) },
      { path: 'assistant', title: 'Assistant · NUNYA KIDS', loadComponent: () => import('./pages/famille/assistant').then((m) => m.AssistantPage) },
      { path: 'conseils', title: 'Conseils · NUNYA KIDS', loadComponent: lib },
      { path: 'orientations', title: 'Orientations · NUNYA KIDS', loadComponent: () => import('./pages/famille/family-pages').then((m) => m.FamilyReferralsPage) },
      { path: 'confidentialite', title: 'Confidentialité · NUNYA KIDS', loadComponent: () => import('./pages/famille/family-pages').then((m) => m.PrivacyPage) },
      { path: 'messages', title: 'Accompagnement · NUNYA KIDS', loadComponent: messages },
      { path: 'regulariser', title: 'À régulariser · NUNYA KIDS', loadComponent: () => import('./pages/famille/events').then((m) => m.RegularizePage) },
      { path: 'sante', title: 'Santé · NUNYA KIDS', loadComponent: () => svc().then((m) => m.FamilySantePage) },
      { path: 'vaccination', title: 'Vaccination · NUNYA KIDS', loadComponent: () => svc().then((m) => m.FamilyVaccinationPage) },
      { path: 'nutrition', title: 'Nutrition · NUNYA KIDS', loadComponent: () => svc().then((m) => m.FamilyNutritionPage) },
      { path: 'social', title: 'Services sociaux · NUNYA KIDS', loadComponent: () => svc().then((m) => m.FamilySocialPage) },
      { path: 'protection', title: 'Protection · NUNYA KIDS', loadComponent: () => svc().then((m) => m.FamilyProtectionPage) },
      { path: 'prescolaire', title: 'Préscolaire · NUNYA KIDS', loadComponent: () => svc().then((m) => m.FamilyPrescolairePage) },
      { path: 'suivi', title: 'Mon quartier et mon suivi · NUNYA KIDS', loadComponent: () => import('./pages/famille/suivi').then((m) => m.FamilySuiviPage) },
      { path: 'eveil', title: "Univers d'éveil · NUNYA KIDS", loadComponent: () => import('./pages/famille/eveil').then((m) => m.EveilPage) },
      { path: 'etablissements', title: 'Établissements de santé · NUNYA KIDS', loadComponent: () => import('./pages/famille/etablissements').then((m) => m.EtablissementsPage) },
      { path: 'videos-grossesse', title: 'Vidéos grossesse · NUNYA KIDS', loadComponent: () => import('./pages/famille/pregnancy-videos').then((m) => m.PregnancyVideosPage) },
      ...(environment.demo ? [{ path: 'telephone', title: 'Téléphone simple · NUNYA KIDS', loadComponent: () => import('./pages/famille/ussd').then((m) => m.UssdPage) }] : []),
    ],
  },
  {
    path: 'sante', component: Shell, canActivate: [roleGuard('SANTE')], data: { role: 'SANTE' },
    children: [
      { path: '', title: 'Orientations · NUNYA KIDS', loadComponent: () => import('./pages/pro/sante').then((m) => m.SanteReferralsPage) },
      { path: 'rendez-vous', title: 'Rendez-vous · NUNYA KIDS', loadComponent: () => import('./pages/pro/sante').then((m) => m.SanteAppointmentsPage) },
      { path: 'naissances', title: 'Naissances · NUNYA KIDS', loadComponent: births },
      { path: 'demandes', title: 'Demandes · NUNYA KIDS', loadComponent: requests },
      { path: 'messages', title: 'Messages · NUNYA KIDS', loadComponent: messages },
      { path: 'contenus', loadComponent: lib, data: { title: 'Conseils pour les familles', subtitle: 'Les contenus que voient les familles' } },
      { path: 'parcours-type', loadComponent: parcoursType },
    ],
  },
  {
    path: 'agent', component: Shell, canActivate: [roleGuard('AGENT')], data: { role: 'AGENT' },
    children: [
      { path: '', title: 'Tâches · NUNYA KIDS', loadComponent: () => import('./pages/pro/inbox').then((m) => m.AgentTasksPage) },
      { path: 'audio', loadComponent: lib, data: { title: 'Contenus audio', subtitle: 'À faire écouter aux familles · disponibles hors connexion', audioOnly: true } },
      { path: 'conseils', loadComponent: lib, data: { title: 'Conseils à relayer', subtitle: 'À relayer auprès des familles' } },
    ],
  },
  {
    path: 'prescolaire', component: Shell, canActivate: [roleGuard('PRESCOLAIRE')], data: { role: 'PRESCOLAIRE' },
    children: [
      { path: '', title: 'Orientations reçues · NUNYA KIDS', loadComponent: () => import('./pages/pro/inbox').then((m) => m.InboxPage), data: { kind: 'prescolaire' } },
      { path: 'demandes', title: 'Inscriptions · NUNYA KIDS', loadComponent: requests },
      { path: 'messages', title: 'Messages · NUNYA KIDS', loadComponent: messages },
      { path: 'activites', loadComponent: lib, data: { title: "Activités d'éveil", subtitle: 'Idées à partager avec les familles' } },
    ],
  },
  {
    path: 'social', component: Shell, canActivate: [roleGuard('SOCIAL')], data: { role: 'SOCIAL' },
    children: [
      { path: '', title: 'Orientations reçues · NUNYA KIDS', loadComponent: () => import('./pages/pro/inbox').then((m) => m.InboxPage), data: { kind: 'social' } },
      { path: 'demandes', title: 'Demandes · NUNYA KIDS', loadComponent: requests },
      { path: 'messages', title: 'Messages · NUNYA KIDS', loadComponent: messages },
      { path: 'regles', title: 'Règles de partage · NUNYA KIDS', loadComponent: () => import('./pages/pro/inbox').then((m) => m.SharingRulesPage) },
    ],
  },
  {
    path: 'sagefemme', component: Shell, canActivate: [roleGuard('SAGE_FEMME')], data: { role: 'SAGE_FEMME' },
    children: [
      { path: '', title: 'Suivi des grossesses · NUNYA KIDS', loadComponent: () => import('./pages/pro/sagefemme').then((m) => m.SageFemmeHome) },
      { path: 'patientes', title: 'Mes patientes · NUNYA KIDS', loadComponent: () => import('./pages/pro/patients').then((m) => m.PatientsPage) },
      { path: 'messages', title: 'Messages · NUNYA KIDS', loadComponent: messages },
      { path: 'rendez-vous', title: 'Consultations prénatales · NUNYA KIDS', loadComponent: () => import('./pages/pro/sante').then((m) => m.SanteAppointmentsPage) },
      { path: 'demandes', title: 'Demandes · NUNYA KIDS', loadComponent: requests },
      { path: 'conseils', loadComponent: lib, data: { title: 'Conseils pour les familles', subtitle: 'Les contenus que voient les familles' } },
    ],
  },
  {
    path: 'mairie', component: Shell, canActivate: [roleGuard('MAIRIE')], data: { role: 'MAIRIE' },
    children: [
      { path: '', title: 'Naissances · NUNYA KIDS', loadComponent: births },
      { path: 'messages', title: 'Messages · NUNYA KIDS', loadComponent: messages },
    ],
  },
  {
    path: 'admin', component: Shell, canActivate: [roleGuard('ADMIN')], data: { role: 'ADMIN' },
    children: [
      { path: '', title: 'Utilisateurs · NUNYA KIDS', loadComponent: () => import('./pages/admin/admin').then((m) => m.AdminUsersPage) },
      { path: 'roles', title: 'Rôles · NUNYA KIDS', loadComponent: () => import('./pages/admin/admin').then((m) => m.AdminRolesPage) },
      { path: 'journal', title: "Journal d'accès · NUNYA KIDS", loadComponent: () => import('./pages/admin/admin').then((m) => m.AdminLogsPage) },
      { path: 'contenus', title: 'Contenus · NUNYA KIDS', loadComponent: () => import('./pages/admin/admin').then((m) => m.AdminContentsPage) },
      { path: 'voix', title: 'Voix · NUNYA KIDS', loadComponent: () => import('./pages/admin/voices').then((m) => m.AdminVoicesPage) },
      { path: 'collecte', title: 'Collecte des voix · NUNYA KIDS', loadComponent: () => import('./pages/admin/collect').then((m) => m.AdminCollectPage) },
      { path: 'structures', title: 'Structures et lieux · NUNYA KIDS', loadComponent: () => import('./pages/admin/structures').then((m) => m.AdminStructuresPage) },
      { path: 'videos', title: 'Vidéos · NUNYA KIDS', loadComponent: () => import('./pages/admin/videos').then((m) => m.AdminVideosPage) },
      { path: 'impact', title: "Indicateurs d'impact · NUNYA KIDS", loadComponent: () => import('./pages/admin/impact').then((m) => m.ImpactPage) },
      { path: 'parcours-type', loadComponent: parcoursType },
    ],
  },
  { path: '**', redirectTo: '' },
];

// Pages communes à chaque espace : « À synchroniser » (actions faites hors connexion) et « Mon compte »
for (const r of routes) {
  if (r.component === Shell) {
    r.canActivateChild = [setupGuard];
    r.children = [...(r.children ?? []),
      // La démonstration n'a ni SMS ni vrais appareils connectés : la page n'y aurait pas de sens.
      ...(environment.demo ? [] : [{ path: 'compte', title: 'Mon compte · NUNYA KIDS', loadComponent: () => import('./pages/account').then((m) => m.AccountPage) }]),
      { path: 'synchronisation', title: 'À synchroniser · NUNYA KIDS', loadComponent: () => import('./shared/sync-page').then((m) => m.SyncPage) }];
  }
}
