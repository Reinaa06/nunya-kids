import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { map } from 'rxjs';
import { environment } from '../../environments/environment';
import { AuthService } from '../core/auth.service';
import { demoDb } from '../core/demo/demo-backend.interceptor';
import { LoadState } from '../core/load-state';
import { ROLE_HOME, Role } from '../core/models';
import { OfflineService } from '../core/offline/offline.service';
import { DisplaySettings } from './display-settings';
import { Icon, Logo } from './icon';
import { ConfirmService, Modal, ToastService } from './ui';
import { VoiceGiftService } from '../core/assistant/voice-gift.service';

export interface NavItem { label: string; /** nom court, pour la barre du bas */ short?: string; icon: string; link: string; exact?: boolean; /** affiché dans la barre du bas sur mobile */ bottom?: boolean; }
export interface NavSection { title: string; items: NavItem[]; }

export const NAV: Record<Role, { subtitle: string; sections: NavSection[] }> = {
  PARENT: {
    subtitle: 'Parent · Profil familial',
    sections: [
      { title: 'Mon espace', items: [
        { label: 'Tableau de bord', short: 'Accueil', icon: 'home', link: '/famille', exact: true, bottom: true },
        { label: 'Assistant NUNYA', short: 'NUNYA', icon: 'mic', link: '/famille/assistant', bottom: true },
        { label: 'Parcours', icon: 'journey', link: '/famille/parcours' },
        { label: 'Agenda', icon: 'calendar', link: '/famille/rendez-vous', bottom: true },
        { label: 'Rappels', icon: 'bell', link: '/famille/rappels' },
        { label: 'À régulariser', icon: 'clock', link: '/famille/regulariser' },
        { label: 'Messages', icon: 'chat', link: '/famille/messages', bottom: true },
      ] },
      { title: 'Services', items: [
        { label: 'Mon quartier et mon suivi', icon: 'pin', link: '/famille/suivi' },
        { label: 'Établissements de santé', icon: 'heart', link: '/famille/etablissements' },
        { label: 'Santé', icon: 'heart', link: '/famille/sante' },
        { label: 'Vaccination', icon: 'syringe', link: '/famille/vaccination' },
        { label: 'Nutrition', icon: 'leaf', link: '/famille/nutrition' },
        { label: 'Services sociaux', icon: 'family', link: '/famille/social' },
        { label: 'Protection', icon: 'lock', link: '/famille/protection' },
        { label: 'Préscolaire et crèches', icon: 'school', link: '/famille/prescolaire' },
        { label: "Univers d'éveil", icon: 'sun', link: '/famille/eveil' },
        { label: 'Vidéos grossesse', icon: 'play', link: '/famille/videos-grossesse' },
        { label: 'Conseils', icon: 'book', link: '/famille/conseils' },
        { label: 'Orientations', icon: 'send', link: '/famille/orientations' },
        // Simulation : le vrai service USSD se compose sur le téléphone, il n'a pas de page.
        ...(environment.demo ? [{ label: 'Téléphone simple (*123#)', icon: 'keypad', link: '/famille/telephone' } as const] : []),
      ] },
      { title: 'Compte', items: [{ label: 'Confidentialité et langue', icon: 'lock', link: '/famille/confidentialite' }] },
    ],
  },
  SANTE: {
    subtitle: 'Professionnel · centre de santé',
    sections: [
      { title: 'Mon activité', items: [
        { label: 'Orientations', icon: 'send', link: '/sante', exact: true, bottom: true },
        { label: 'Rendez-vous', short: 'Agenda', icon: 'calendar', link: '/sante/rendez-vous', bottom: true },
        { label: 'Naissances', icon: 'baby', link: '/sante/naissances' },
        { label: 'Demandes', icon: 'clipboard', link: '/sante/demandes', bottom: true },
        { label: 'Messages', icon: 'chat', link: '/sante/messages', bottom: true },
      ] },
      { title: 'Ressources', items: [
        { label: 'Conseils pour les familles', icon: 'book', link: '/sante/contenus' },
        { label: 'Parcours type', icon: 'journey', link: '/sante/parcours-type' },
      ] },
    ],
  },
  AGENT: {
    subtitle: 'Relais de proximité',
    sections: [
      { title: 'Mon activité', items: [{ label: 'Tâches du jour', short: 'Tâches', icon: 'clipboard', link: '/agent', exact: true }] },
      { title: 'Ressources', items: [
        { label: 'Contenus audio', short: 'Audio', icon: 'audio', link: '/agent/audio' },
        { label: 'Conseils à relayer', short: 'Conseils', icon: 'book', link: '/agent/conseils' },
      ] },
    ],
  },
  PRESCOLAIRE: {
    subtitle: 'Accueil petite enfance',
    sections: [
      { title: 'Mon activité', items: [
        { label: 'Orientations reçues', short: 'Orientations', icon: 'send', link: '/prescolaire', exact: true },
        { label: "Demandes d'inscription", short: 'Demandes', icon: 'clipboard', link: '/prescolaire/demandes' },
        { label: 'Messages', icon: 'chat', link: '/prescolaire/messages' },
        { label: "Activités d'éveil", short: 'Éveil', icon: 'sun', link: '/prescolaire/activites' },
      ] },
    ],
  },
  SOCIAL: {
    subtitle: 'Protection de l’enfant',
    sections: [
      { title: 'Mon activité', items: [
        { label: 'Orientations reçues', short: 'Orientations', icon: 'send', link: '/social', exact: true },
        { label: 'Demandes des familles', short: 'Demandes', icon: 'clipboard', link: '/social/demandes' },
        { label: 'Messages', icon: 'chat', link: '/social/messages' },
        { label: 'Règles de partage', short: 'Règles', icon: 'shield', link: '/social/regles' },
      ] },
    ],
  },
  SAGE_FEMME: {
    subtitle: 'Sage-femme · maternité',
    sections: [
      { title: 'Mon activité', items: [
        { label: 'Suivi des grossesses', short: 'Grossesses', icon: 'heart', link: '/sagefemme', exact: true },
        { label: 'Mes patientes', short: 'Patientes', icon: 'users', link: '/sagefemme/patientes' },
        { label: 'Messages', icon: 'chat', link: '/sagefemme/messages' },
        { label: 'Consultations', short: 'Agenda', icon: 'calendar', link: '/sagefemme/rendez-vous' },
        { label: 'Demandes', icon: 'clipboard', link: '/sagefemme/demandes' },
      ] },
      { title: 'Ressources', items: [{ label: 'Conseils pour les familles', icon: 'book', link: '/sagefemme/conseils' }] },
    ],
  },
  MAIRIE: {
    subtitle: 'Mairie · état civil',
    sections: [
      { title: 'Mon activité', items: [
        { label: 'Naissances', icon: 'clipboard', link: '/mairie', exact: true },
        { label: 'Messages', icon: 'chat', link: '/mairie/messages' },
      ] },
    ],
  },
  ADMIN: {
    subtitle: 'Gestion des accès',
    sections: [
      { title: 'Supervision', items: [
        { label: 'Utilisateurs', short: 'Comptes', icon: 'users', link: '/admin', exact: true, bottom: true },
        { label: 'Structures et lieux', icon: 'pin', link: '/admin/structures' },
        { label: 'Rôles et permissions', icon: 'key', link: '/admin/roles' },
        { label: "Journal d'accès", short: 'Journal', icon: 'eye', link: '/admin/journal', bottom: true },
        { label: "Indicateurs d'impact", short: 'Impact', icon: 'chart', link: '/admin/impact', bottom: true },
      ] },
      { title: 'Contenus', items: [
        { label: 'Contenus à valider', short: 'Contenus', icon: 'book', link: '/admin/contenus', bottom: true },
        { label: 'Vidéos pour les enfants', icon: 'play', link: '/admin/videos' },
        { label: 'Voix éwé et kabyè', icon: 'mic', link: '/admin/voix' },
        { label: 'Collecte des voix', icon: 'users', link: '/admin/collecte' },
        { label: 'Parcours type', icon: 'journey', link: '/admin/parcours-type' },
      ] },
    ],
  },
};

@Component({
  selector: 'nk-shell',
  imports: [DatePipe, RouterOutlet, RouterLink, RouterLinkActive, Icon, Logo, DisplaySettings, Modal],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(window:popstate)': 'menu.set(false)' },
  template: `
  <a class="skip-link" href="#contenu" (click)="skip($event)">Aller au contenu</a>
  <div class="app-shell" [class.demo-mode]="demo">
    <div class="app-head">
      @if (demo) {
        <div class="demo-banner"><b>Données fictives</b>
          <button type="button" [attr.aria-pressed]="off.simulated()" (click)="off.setSimulated(!off.simulated())">
            <nk-icon [name]="off.simulated() ? 'sync' : 'offline'" [size]="15" />{{ off.simulated() ? 'Rétablir la connexion' : 'Simuler hors connexion' }}</button>
          <button type="button" class="hide-sm" (click)="resetDemo()"><nk-icon name="replay" [size]="15" />Réinitialiser la démo</button></div>
      }
      <header class="top-bar">
        <a class="logo" routerLink="/" title="Retour à l'accueil"><nk-logo [size]="40" />
          <div><b>NUNYA KIDS</b><small>{{ roleLabel() }}</small></div></a>
        <div class="user-chip">
          <a class="net-chip" [class.wait]="off.offline() || waiting()" [routerLink]="syncLink()" [attr.aria-label]="netLabel()" [title]="netLabel()">
            <nk-icon [name]="off.offline() ? 'offline' : waiting() ? 'sync' : 'check'" [size]="16" />{{ netText() }}</a>
          <nk-display-settings />
          @if (demo) { <div class="avatar-circle hide-sm" aria-hidden="true">{{ initials() }}</div> }
          @else { <a class="avatar-circle hide-sm" [routerLink]="auth.accountLink()" title="Mon compte" aria-label="Mon compte">{{ initials() }}</a> }
          <button type="button" class="a11y-btn hide-sm" (click)="logout()"><nk-icon name="logout" [size]="16" />Déconnexion</button>
        </div>
      </header>
      @if (off.offline()) {
        <div class="offline-bar" role="status"><nk-icon name="offline" [size]="17" />
          <span>Hors connexion@if (off.offlineSince(); as t) { depuis {{ t | date: 'HH:mm' }}}. Vos actions partiront au retour du réseau.</span></div>
      }
    </div>
    <div class="app-body">
      <aside class="sidebar" aria-label="Menu de votre espace">
        <div class="sidebar-avatar"><div class="avatar-circle">{{ initials() }}</div>
          <div><div class="avatar-name">{{ auth.user()?.display_name }}</div><div class="avatar-role">{{ nav().subtitle }}</div></div></div>
        @for (sec of nav().sections; track sec.title) {
          <div class="sidebar-section">{{ sec.title }}</div>
          @for (it of sec.items; track it.link) {
            <a class="nav-item" [routerLink]="it.link" routerLinkActive="active" [routerLinkActiveOptions]="{ exact: !!it.exact }">
              <nk-icon [name]="it.icon" [size]="18" /> {{ it.label }}</a>
          }
        }
        @if (!demo) {
          <a class="nav-item" [routerLink]="auth.accountLink()" routerLinkActive="active"><nk-icon name="key" [size]="18" /> Mon compte</a>
        }
        <div class="sidebar-foot">Chaque acteur ne voit que les informations nécessaires à sa mission. Accès journalisés.</div>
      </aside>
      <main class="main" id="contenu" tabindex="-1">
        @if (load.failed() && !off.offline()) {
          <div class="alert alert-warn load-error" role="alert"><nk-icon name="alert" [size]="18" />
            <span class="grow">Des informations n'ont pas pu être chargées.</span>
            <button type="button" class="btn btn-secondary btn-sm" (click)="retry()">Réessayer</button></div>
        }
        <router-outlet /></main>
    </div>
    <div class="bottom-nav" role="navigation" aria-label="Navigation principale">
      @for (it of flat(); track it.link) {
        <a [routerLink]="it.link" routerLinkActive="active" [routerLinkActiveOptions]="{ exact: !!it.exact }">
          <nk-icon [name]="it.icon" [size]="22" />{{ it.short ?? it.label }}</a>
      }
      <button type="button" aria-haspopup="dialog" (click)="menu.set(true)"><nk-icon name="menu" [size]="22" />Menu</button>
    </div>
    @if (menu()) {
      <nk-modal title="Menu" (closed)="menu.set(false)">
        <div class="menu-list">
          @for (sec of nav().sections; track sec.title) {
            <div class="sidebar-section">{{ sec.title }}</div>
            @for (it of sec.items; track it.link) {
              <a class="nav-item" [routerLink]="it.link" routerLinkActive="active" [routerLinkActiveOptions]="{ exact: !!it.exact }" (click)="menu.set(false)">
                <nk-icon [name]="it.icon" [size]="20" /> {{ it.label }}</a>
            }
          }
          <div class="sidebar-section">{{ auth.user()?.display_name }}</div>
          @if (demo) { <button type="button" class="nav-item" (click)="menu.set(false); resetDemo()"><nk-icon name="replay" [size]="20" /> Réinitialiser la démo</button> }
          @else { <a class="nav-item" [routerLink]="auth.accountLink()" (click)="menu.set(false)"><nk-icon name="key" [size]="20" /> Mon compte</a> }
          <button type="button" class="nav-item" (click)="menu.set(false); logout()"><nk-icon name="logout" [size]="20" /> Se déconnecter</button>
        </div>
      </nk-modal>
    }
  </div>`,
})
export class Shell {
  protected readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  protected readonly demo = environment.demo;
  private readonly role = toSignal(this.route.data.pipe(map((d) => d['role'] as Role)), { initialValue: 'PARENT' as Role });
  protected readonly nav = computed(() => NAV[this.role()]);
  protected readonly menu = signal(false);
  private readonly items = computed(() => this.nav().sections.flatMap((s) => s.items));
  /** Barre du bas (mobile) : les quatre pages principales, puis le bouton « Menu » qui donne accès à tout. */
  protected readonly flat = computed(() => {
    const all = this.items();
    const marked = all.filter((i) => i.bottom);
    return marked.length ? marked : all.slice(0, 4);
  });
  protected readonly roleLabel = computed(() => this.auth.user()?.structure?.name ?? this.nav().subtitle);
  protected readonly initials = computed(() => {
    const n = this.auth.user()?.display_name ?? '';
    return n.replace(/\(.*\)/, '').trim().split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase() || 'NK';
  });
  protected readonly off = inject(OfflineService);
  protected readonly load = inject(LoadState);
  private readonly confirm = inject(ConfirmService);
  /** Démarré avec l'espace connecté : les dons de voix en attente partent au retour du réseau, sur n'importe quelle page. */
  private readonly voiceGifts = inject(VoiceGiftService);
  protected readonly syncLink = computed(() => `${ROLE_HOME[this.role()]}/synchronisation`);
  protected readonly waiting = computed(() => this.off.pending().length + this.off.rejected().length);
  protected readonly netText = computed(() => {
    const n = this.waiting();
    return n ? `${n} en attente` : this.off.offline() ? 'Hors connexion' : 'En ligne';
  });
  protected readonly netLabel = computed(() => {
    const n = this.off.pending().length;
    return (this.off.offline() ? 'Hors connexion' : 'Connexion disponible') + (n ? ` · ${n} action${n > 1 ? 's' : ''} en attente d'envoi` : '');
  });

  constructor() {
    // Message après une synchronisation (actions envoyées ou refusées)
    effect(() => { const r = this.off.lastReport(); if (r) { this.toast.show(r); this.off.lastReport.set(null); } });
    let seen = this.off.queuedTick();
    effect(() => {
      const n = this.off.queuedTick();
      if (n > seen) this.toast.queued("En attente d'envoi : l'action partira au retour du réseau.");
      seen = n;
    });
  }

  protected async logout() {
    const n = this.off.pending().length;
    if (n && !(await this.confirm.ask(`${n} action${n > 1 ? 's' : ''} n'${n > 1 ? 'ont' : 'a'} pas encore été envoyée${n > 1 ? 's' : ''}. Si vous vous déconnectez maintenant, ${n > 1 ? 'elles seront perdues' : 'elle sera perdue'}.`, 'Se déconnecter quand même'))) return;
    this.auth.logout();
  }

  /** Recharge l'écran en cours : les actions en attente sont gardées sur l'appareil. */
  protected retry() { location.reload(); }

  protected skip(ev: Event) {
    ev.preventDefault(); // le routage utilise « # » : on déplace le focus sans changer d'URL
    (document.getElementById('contenu') as HTMLElement | null)?.focus();
  }

  protected resetDemo() {
    demoDb().reset();
    this.auth.clear();
    this.toast.ok('Démo réinitialisée : reconnectez-vous avec un compte de démonstration.');
    this.router.navigateByUrl('/connexion');
  }
}
