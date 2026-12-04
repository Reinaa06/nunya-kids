import { ChangeDetectionStrategy, Component, computed, effect, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { map } from 'rxjs';
import { environment } from '../../environments/environment';
import { AuthService } from '../core/auth.service';
import { demoDb } from '../core/demo/demo-backend.interceptor';
import { ROLE_HOME, Role } from '../core/models';
import { OfflineService } from '../core/offline/offline.service';
import { DisplaySettings } from './display-settings';
import { Icon, Logo } from './icon';
import { ConfirmService, ToastService } from './ui';

export interface NavItem { label: string; icon: string; link: string; exact?: boolean; /** affiché dans la barre du bas sur mobile */ bottom?: boolean; }
export interface NavSection { title: string; items: NavItem[]; }

export const NAV: Record<Role, { subtitle: string; sections: NavSection[] }> = {
  PARENT: {
    subtitle: 'Parent · Profil familial',
    sections: [
      { title: 'Mon espace', items: [
        { label: 'Tableau de bord', icon: 'home', link: '/famille', exact: true, bottom: true },
        { label: 'Assistant NUNYA', icon: 'mic', link: '/famille/assistant', bottom: true },
        { label: 'Parcours', icon: 'journey', link: '/famille/parcours', bottom: true },
        { label: 'Agenda', icon: 'calendar', link: '/famille/rendez-vous', bottom: true },
        { label: 'Rappels', icon: 'bell', link: '/famille/rappels' },
        { label: 'À régulariser', icon: 'clock', link: '/famille/regulariser' },
        { label: 'Messages', icon: 'chat', link: '/famille/messages', bottom: true },
      ] },
      { title: 'Services', items: [
        { label: 'Santé', icon: 'heart', link: '/famille/sante' },
        { label: 'Vaccination', icon: 'syringe', link: '/famille/vaccination' },
        { label: 'Nutrition', icon: 'leaf', link: '/famille/nutrition' },
        { label: 'Services sociaux', icon: 'family', link: '/famille/social' },
        { label: 'Protection', icon: 'lock', link: '/famille/protection' },
        { label: 'Préscolaire et crèches', icon: 'school', link: '/famille/prescolaire' },
        { label: "Univers d'éveil", icon: 'sun', link: '/famille/eveil' },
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
        { label: 'Orientations', icon: 'send', link: '/sante', exact: true },
        { label: 'Rendez-vous', icon: 'calendar', link: '/sante/rendez-vous' },
        { label: 'Naissances', icon: 'baby', link: '/sante/naissances' },
        { label: 'Demandes', icon: 'clipboard', link: '/sante/demandes' },
        { label: 'Messages', icon: 'chat', link: '/sante/messages' },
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
      { title: 'Mon activité', items: [{ label: 'Tâches du jour', icon: 'clipboard', link: '/agent', exact: true }] },
      { title: 'Ressources', items: [
        { label: 'Contenus audio', icon: 'audio', link: '/agent/audio' },
        { label: 'Conseils à relayer', icon: 'book', link: '/agent/conseils' },
      ] },
    ],
  },
  PRESCOLAIRE: {
    subtitle: 'Accueil petite enfance',
    sections: [
      { title: 'Mon activité', items: [
        { label: 'Orientations reçues', icon: 'send', link: '/prescolaire', exact: true },
        { label: "Demandes d'inscription", icon: 'clipboard', link: '/prescolaire/demandes' },
        { label: 'Messages', icon: 'chat', link: '/prescolaire/messages' },
        { label: "Activités d'éveil", icon: 'sun', link: '/prescolaire/activites' },
      ] },
    ],
  },
  SOCIAL: {
    subtitle: 'Protection de l’enfant',
    sections: [
      { title: 'Mon activité', items: [
        { label: 'Orientations reçues', icon: 'send', link: '/social', exact: true },
        { label: 'Demandes des familles', icon: 'clipboard', link: '/social/demandes' },
        { label: 'Messages', icon: 'chat', link: '/social/messages' },
        { label: 'Règles de partage', icon: 'shield', link: '/social/regles' },
      ] },
    ],
  },
  SAGE_FEMME: {
    subtitle: 'Sage-femme · maternité',
    sections: [
      { title: 'Mon activité', items: [
        { label: 'Suivi des grossesses', icon: 'heart', link: '/sagefemme', exact: true },
        { label: 'Messages', icon: 'chat', link: '/sagefemme/messages' },
        { label: 'Consultations', icon: 'calendar', link: '/sagefemme/rendez-vous' },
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
        { label: 'Utilisateurs', icon: 'users', link: '/admin', exact: true },
        { label: 'Rôles et permissions', icon: 'key', link: '/admin/roles' },
        { label: "Journal d'accès", icon: 'eye', link: '/admin/journal' },
        { label: "Indicateurs d'impact", icon: 'chart', link: '/admin/impact' },
      ] },
      { title: 'Contenus', items: [
        { label: 'Contenus à valider', icon: 'book', link: '/admin/contenus' },
        { label: 'Vidéos pour les enfants', icon: 'play', link: '/admin/videos' },
        { label: 'Voix éwé et kabyè', icon: 'mic', link: '/admin/voix' },
        { label: 'Parcours type', icon: 'journey', link: '/admin/parcours-type' },
      ] },
    ],
  },
};

@Component({
  selector: 'nk-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, Icon, Logo, DisplaySettings],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
  <a class="skip-link" href="#contenu" (click)="skip($event)">Aller au contenu</a>
  <div class="app-shell">
    @if (demo) {
      <div class="demo-banner">Prototype de démonstration · données entièrement fictives
        <button class="link" (click)="resetDemo()">Réinitialiser la démo</button>
        <button class="link" (click)="off.setSimulated(!off.simulated())">{{ off.simulated() ? 'Rétablir la connexion' : 'Simuler hors connexion' }}</button></div>
    }
    @if (off.offline()) {
      <div class="offline-bar" role="status">Hors connexion{{ off.simulated() ? ' (simulation)' : '' }} : vous pouvez continuer, vos actions partiront au retour du réseau.
        <a [routerLink]="syncLink()">{{ off.pending().length ? off.pending().length + ' en attente' : 'Détails' }}</a></div>
    }
    <div class="top-bar">
      <a class="logo" routerLink="/" title="Retour à l'accueil"><nk-logo [size]="34" />
        <div><span>NUNYA KIDS</span><small>{{ roleLabel() }}</small></div></a>
      <div class="user-chip">
        @if (off.offline() || off.pending().length || off.rejected().length) {
          <a class="net-chip" [class.off]="off.offline()" [routerLink]="syncLink()" [attr.aria-label]="netLabel()" [title]="netLabel()">
            <nk-icon [name]="off.offline() ? 'offline' : 'sync'" [size]="14" />
            <span class="hide-sm">{{ off.offline() ? 'Hors connexion' : 'À synchroniser' }}</span>
            @if (off.pending().length + off.rejected().length) { <span class="count">{{ off.pending().length + off.rejected().length }}</span> }
          </a>
        }
        <nk-display-settings />
        @if (demo) { <div class="avatar-circle" aria-hidden="true">{{ initials() }}</div> }
        @else { <a class="avatar-circle" [routerLink]="auth.accountLink()" title="Mon compte" aria-label="Mon compte">{{ initials() }}</a> }
        <span class="who">{{ auth.user()?.display_name }}</span>
        <button (click)="logout()" title="Se déconnecter" aria-label="Se déconnecter"><nk-icon name="logout" [size]="14" /><span class="hide-sm">Déconnexion</span></button>
      </div>
    </div>
    <div class="app-body">
      <aside class="sidebar" aria-label="Menu de votre espace">
        <div class="sidebar-avatar"><div class="avatar-circle">{{ initials() }}</div>
          <div><div class="avatar-name">{{ auth.user()?.display_name }}</div><div class="avatar-role">{{ nav().subtitle }}</div></div></div>
        @for (sec of nav().sections; track sec.title) {
          <div class="sidebar-section">{{ sec.title }}</div>
          @for (it of sec.items; track it.link) {
            <a class="nav-item" [routerLink]="it.link" routerLinkActive="active" [routerLinkActiveOptions]="{ exact: !!it.exact }">
              <nk-icon [name]="it.icon" [size]="17" /> {{ it.label }}</a>
          }
        }
        @if (!demo) {
          <a class="nav-item" [routerLink]="auth.accountLink()" routerLinkActive="active"><nk-icon name="key" [size]="17" /> Mon compte</a>
        }
        <div class="sidebar-foot">Chaque acteur ne voit que les informations nécessaires à sa mission. Accès journalisés.</div>
      </aside>
      <main class="main" id="contenu" tabindex="-1"><router-outlet /></main>
    </div>
    <div class="bottom-nav" role="navigation" aria-label="Navigation principale">
      @for (it of flat(); track it.link) {
        <a [routerLink]="it.link" routerLinkActive="active" [routerLinkActiveOptions]="{ exact: !!it.exact }">
          <nk-icon [name]="it.icon" [size]="20" />{{ short(it.label) }}</a>
      }
    </div>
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
  /** Barre du bas (mobile) : les entrées marquées, sinon les cinq premières. */
  protected readonly flat = computed(() => {
    const all = this.nav().sections.flatMap((s) => s.items);
    const marked = all.filter((i) => i.bottom);
    return marked.length ? marked : all.slice(0, 5);
  });
  protected readonly roleLabel = computed(() => this.auth.user()?.structure?.name ?? this.nav().subtitle);
  protected readonly initials = computed(() => {
    const n = this.auth.user()?.display_name ?? '';
    return n.replace(/\(.*\)/, '').trim().split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase() || 'NK';
  });
  protected readonly off = inject(OfflineService);
  private readonly confirm = inject(ConfirmService);
  protected readonly syncLink = computed(() => `${ROLE_HOME[this.role()]}/synchronisation`);
  protected readonly netLabel = computed(() => {
    const n = this.off.pending().length;
    return (this.off.offline() ? 'Hors connexion' : 'Connexion disponible') + (n ? ` · ${n} action${n > 1 ? 's' : ''} en attente d'envoi` : '');
  });

  constructor() {
    // Message après une synchronisation (actions envoyées ou refusées)
    effect(() => { const r = this.off.lastReport(); if (r) { this.toast.ok(r); this.off.lastReport.set(null); } });
    let seen = this.off.queuedTick();
    effect(() => {
      const n = this.off.queuedTick();
      if (n > seen) this.toast.show("Hors connexion : action gardée sur ce téléphone, envoyée au retour du réseau.", 'ok');
      seen = n;
    });
  }

  protected async logout() {
    const n = this.off.pending().length;
    if (n && !(await this.confirm.ask(`${n} action${n > 1 ? 's' : ''} n'${n > 1 ? 'ont' : 'a'} pas encore été envoyée${n > 1 ? 's' : ''}. Si vous vous déconnectez maintenant, ${n > 1 ? 'elles seront perdues' : 'elle sera perdue'}.`, 'Se déconnecter quand même'))) return;
    this.auth.logout();
  }

  protected skip(ev: Event) {
    ev.preventDefault(); // le routage utilise « # » : on déplace le focus sans changer d'URL
    (document.getElementById('contenu') as HTMLElement | null)?.focus();
  }

  protected short(label: string) {
    return label.replace("de l'enfant", '').replace(' et langue', '').replace(' du jour', '').replace(' et permissions', '').replace(' vocal', '')
      .replace('Tableau de bord', 'Accueil').replace('Assistant NUNYA', 'NUNYA').replace(' des familles', '').replace(' des grossesses', '').trim();
  }

  protected resetDemo() {
    demoDb().reset();
    this.auth.clear();
    this.toast.ok('Démo réinitialisée : reconnectez-vous avec un compte de démonstration.');
    this.router.navigateByUrl('/connexion');
  }
}
