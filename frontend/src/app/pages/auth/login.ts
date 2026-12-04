import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { environment } from '../../../environments/environment';
import { errorMessage } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { ROLE_OPTIONS, Role } from '../../core/models';
import { DisplaySettings } from '../../shared/display-settings';
import { Icon, Logo } from '../../shared/icon';
import { ToastService } from '../../shared/ui';

@Component({
  selector: 'nk-login',
  imports: [FormsModule, RouterLink, Icon, Logo, DisplaySettings],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
  <div class="login-page" style="min-height:100vh">
    <main class="login-box" id="contenu">
      <div style="display:flex;justify-content:flex-end;margin:-24px -20px 4px 0"><nk-display-settings [onLight]="true" /></div>
      <div class="login-logo">
        <a routerLink="/" style="display:flex;justify-content:center;margin-bottom:10px" title="Accueil" aria-label="NUNYA KIDS : retour à l’accueil"><nk-logo [size]="52" /></a>
        <h1>NUNYA KIDS</h1><p>UN PARCOURS COORDONNÉ POUR QU’AUCUN ENFANT NE SOIT OUBLIÉ</p>
      </div>

      @if (expired()) {
        <div class="alert alert-info" role="status"><nk-icon name="lock" [size]="16" />
          <span>Votre connexion a expiré. Reconnectez-vous : vos actions en attente sont gardées.</span></div>
      }
      <div class="login-tabs" role="tablist">
        <button role="tab" [class.sel]="tab() === 'login'" (click)="tab.set('login'); back()">Se connecter</button>
        <button role="tab" [class.sel]="tab() === 'register'" (click)="tab.set('register'); error.set('')">Créer un profil famille</button>
      </div>

      @if (tab() === 'login' && step() === 'code') {
        <form class="login-form" (ngSubmit)="confirmLogin()">
          <div class="form-group"><label for="lc1">Code reçu par SMS au {{ phoneHint() }}</label>
            <input id="lc1" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" [(ngModel)]="code" required></div>
          @if (error()) { <div class="form-error" role="alert">{{ error() }}</div> }
          <button class="btn btn-primary" type="submit" [disabled]="busy()">{{ busy() ? 'Connexion…' : 'Confirmer' }}</button>
          <button class="link" style="font-size:13px" type="button" (click)="back()">Retour</button>
        </form>
      } @else if (tab() === 'login' && step() === 'forgot') {
        <form class="login-form" (ngSubmit)="forgot()">
          <p class="small muted" style="margin:0">Nous envoyons un code au téléphone vérifié de votre compte famille.
            Professionnels : adressez-vous à votre administration.</p>
          <div class="form-group"><label for="lf1">Identifiant ou numéro de téléphone</label>
            <input id="lf1" name="username" autocomplete="username" [(ngModel)]="username" required></div>
          @if (error()) { <div class="form-error" role="alert">{{ error() }}</div> }
          <button class="btn btn-primary" type="submit" [disabled]="busy()">Recevoir un code</button>
          <button class="link" style="font-size:13px" type="button" (click)="back()">Retour</button>
        </form>
      } @else if (tab() === 'login' && step() === 'reset') {
        <form class="login-form" (ngSubmit)="reset()">
          <div class="alert alert-info" role="status"><nk-icon name="info" [size]="16" /><span>{{ info() }}</span></div>
          <div class="form-group"><label for="lr1">Code reçu par SMS</label>
            <input id="lr1" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" [(ngModel)]="code" required></div>
          <div class="form-group"><label for="lr2">Nouveau mot de passe (8 caractères minimum, pas seulement des chiffres)</label>
            <input id="lr2" name="new_password" type="password" autocomplete="new-password" [(ngModel)]="newPassword" required></div>
          @if (error()) { <div class="form-error" role="alert">{{ error() }}</div> }
          <button class="btn btn-primary" type="submit" [disabled]="busy()">Changer le mot de passe</button>
          <button class="link" style="font-size:13px" type="button" (click)="back()">Retour</button>
        </form>
      } @else if (tab() === 'login') {
        @if (demo) {
        <p style="font-size:12px;color:var(--ink3);margin-bottom:12px;font-weight:700;letter-spacing:.5px;text-transform:uppercase">Connexion en tant que</p>
        <div class="role-selector">
          @for (o of roles; track o.label) {
            <button type="button" class="role-opt" [class.sel]="picked() === o.label" [attr.aria-pressed]="picked() === o.label" (click)="pickRole(o)">
              <nk-icon [name]="o.icon" [size]="20" />{{ o.label }}</button>
          }
        </div>
        }
        <form class="login-form" style="margin-top:18px" (ngSubmit)="login()">
          <div class="form-group"><label for="lg1">Identifiant ou numéro de téléphone</label>
            <input id="lg1" name="username" autocomplete="username" [(ngModel)]="username" required></div>
          <div class="form-group"><label for="lg2">Mot de passe</label>
            <input id="lg2" name="password" type="password" autocomplete="current-password" [(ngModel)]="password" required></div>
          @if (error()) { <div class="form-error" role="alert">{{ error() }}</div> }
          <button class="btn btn-primary" type="submit" [disabled]="busy()">{{ busy() ? 'Connexion…' : 'Se connecter →' }}</button>
          @if (!demo) { <button class="link" style="font-size:13px" type="button" (click)="go('forgot')">Mot de passe oublié ?</button> }
          @if (demo) { <div class="demo-accounts"><b>Comptes de démonstration</b> : choisissez un rôle ci-dessus, l'identifiant se remplit.
            Mot de passe commun : <span class="mono">demo1234</span>. Autre compte : <span class="mono">nutrition</span> (service de nutrition).</div> }
        </form>
      } @else {
        <form class="login-form" (ngSubmit)="register()">
          <div class="alert alert-info"><nk-icon name="shield" [size]="16" />
            <span>Nous ne demandons que le minimum : un prénom et une date (naissance ou date prévue). Aucune donnée médicale.</span></div>
          <div class="seg" role="radiogroup" aria-label="Type de profil">
            <button type="button" role="radio" [attr.aria-checked]="reg.profile_type === 'ENFANT'" [class.sel]="reg.profile_type === 'ENFANT'" (click)="reg.profile_type = 'ENFANT'">
              <nk-icon name="baby" [size]="18" /> Mon enfant est né</button>
            <button type="button" role="radio" [attr.aria-checked]="reg.profile_type === 'GROSSESSE'" [class.sel]="reg.profile_type === 'GROSSESSE'" (click)="reg.profile_type = 'GROSSESSE'">
              <nk-icon name="heart" [size]="18" /> Je suis enceinte</button>
          </div>
          <div class="form-group"><label for="r1">Votre prénom (parent ou tuteur)</label>
            <input id="r1" name="display_name" [(ngModel)]="reg.display_name" required></div>
          <div class="form-group"><label for="r2">Identifiant ou numéro de téléphone</label>
            <input id="r2" name="username" autocomplete="username" [(ngModel)]="reg.username" required></div>
          <div class="form-group"><label for="r3">Mot de passe (8 caractères minimum, pas seulement des chiffres)</label>
            <input id="r3" name="password" type="password" autocomplete="new-password" [(ngModel)]="reg.password" required></div>
          @if (reg.profile_type === 'ENFANT') {
            <div class="form-grid">
              <div class="form-group"><label for="r4">Prénom de l'enfant</label>
                <input id="r4" name="child_first_name" [(ngModel)]="reg.child_first_name" required></div>
              <div class="form-group"><label for="r5">Date de naissance</label>
                <input id="r5" name="child_birth_date" type="date" [max]="today" [(ngModel)]="reg.child_birth_date" required></div>
            </div>
          } @else {
            <div class="form-grid">
              <div class="form-group"><label for="r7">Mois de grossesse</label>
                <select id="r7" name="pregnancy_month" [(ngModel)]="reg.pregnancy_month">
                  <option [ngValue]="null">Je préfère indiquer la date prévue</option>
                  @for (m of months; track m) { <option [ngValue]="m">{{ m }}{{ m === 1 ? 'er' : 'e' }} mois</option> }
                </select></div>
              <div class="form-group"><label for="r8">Date prévue d'accouchement (si connue)</label>
                <input id="r8" name="expected_date" type="date" [min]="today" [(ngModel)]="reg.expected_date"></div>
            </div>
            <div class="form-group"><label for="r9">Prénom choisi pour le bébé (facultatif)</label>
              <input id="r9" name="baby_name" [(ngModel)]="reg.child_first_name"></div>
            <p class="small muted">Les rendez-vous de suivi de grossesse sont fixés par la sage-femme ou le centre de santé.
              Au moment de la naissance, le même profil devient celui de l'enfant.</p>
          }
          <div class="form-group"><label for="r6">Langue préférée</label>
            <select id="r6" name="lang" [(ngModel)]="reg.preferred_language">
              <option value="FR">Français</option><option value="EWE">Éwé (assistant vocal, traduction à valider)</option><option value="KBP">Kabyè (assistant vocal, traduction à valider)</option></select></div>
          <label class="check-line"><input type="checkbox" name="sms" [(ngModel)]="reg.sms_reminders">
            Recevoir aussi les rappels par SMS discret (sans information sur l'enfant).</label>
          <label class="check-line"><input type="checkbox" name="cs" [(ngModel)]="reg.consent_sharing">
            J'accepte que les services autorisés (centre de santé, éveil, service social) reçoivent une fiche
            d'orientation minimale et inscrivent nos rendez-vous. Facultatif, modifiable à tout moment.</label>
          <label class="check-line"><input type="checkbox" name="cd" [(ngModel)]="reg.consent_data" required>
            Je suis le parent ou le représentant légal et j'accepte l'enregistrement de ces informations minimales.
            Je peux les rectifier ou les supprimer quand je le souhaite.</label>
          <p class="small" style="margin:0"><a class="link" routerLink="/donnees-personnelles" target="_blank">Ce qui est enregistré, pour combien de temps, et vos droits</a></p>
          @if (error()) { <div class="form-error" role="alert">{{ error() }}</div> }
          <button class="btn btn-primary" type="submit" [disabled]="busy()">{{ busy() ? 'Création…' : 'Créer mon profil →' }}</button>
        </form>
      }
      @if (demo) {
        <p style="text-align:center;font-size:12px;color:var(--ink3);margin-top:14px">
          Prototype de démonstration · aucune donnée réelle d’enfant · fonctionne sans serveur</p>
      }
    </main>
  </div>`,
})
export class LoginPage {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  protected readonly roles = ROLE_OPTIONS;
  protected readonly demo = environment.demo;
  protected readonly today = new Date().toISOString().slice(0, 10);
  protected readonly tab = signal<'login' | 'register'>('login');
  protected readonly role = signal<Role>('PARENT');
  protected readonly picked = signal('Parent');
  protected readonly months = [1, 2, 3, 4, 5, 6, 7, 8, 9];
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly expired = signal(false);
  /** Étapes de la connexion : mot de passe, code SMS d'un professionnel, mot de passe oublié. */
  protected readonly step = signal<'password' | 'code' | 'forgot' | 'reset'>('password');
  protected readonly phoneHint = signal('');
  protected readonly info = signal('');
  private challenge = '';
  protected code = '';
  protected newPassword = '';
  // Comptes préremplis : démonstration seulement.
  protected username = this.demo ? 'akouvi' : '';
  protected password = this.demo ? 'demo1234' : '';
  protected reg = {
    display_name: '', username: '', password: '', child_first_name: '', child_birth_date: '',
    profile_type: 'ENFANT' as 'ENFANT' | 'GROSSESSE', pregnancy_month: null as number | null, expected_date: '',
    preferred_language: 'FR', sms_reminders: false, consent_sharing: false, consent_data: false,
  };

  constructor() {
    const route = inject(ActivatedRoute);
    // On suit les paramètres (et pas seulement l'instantané) : le composant est réutilisé
    // quand on revient sur /connexion avec un autre rôle.
    route.queryParamMap.pipe(takeUntilDestroyed()).subscribe((q) => {
      const r = q.get('role') as Role | null;
      const u = q.get('compte');
      const opt = ROLE_OPTIONS.find((o) => o.demoUser === u) ?? ROLE_OPTIONS.find((o) => o.role === r);
      if (opt) this.pickRole(opt);
      // Compte de démonstration sans bouton dédié (ex. « nutrition ») : l'identifiant est prérempli tel quel.
      this.expired.set(q.has('expiree'));
      if (this.demo && u && !ROLE_OPTIONS.some((o) => o.demoUser === u)) { this.username = u; this.password = 'demo1234'; }
      this.tab.set(q.get('tab') === 'inscription' ? 'register' : 'login');
      if (this.auth.isLoggedIn() && !r && !q.get('tab')) this.router.navigateByUrl(this.auth.homeFor());
    });
  }

  protected pickRole(o: (typeof ROLE_OPTIONS)[number]) {
    this.role.set(o.role);
    this.picked.set(o.label);
    if (!this.demo) return;
    this.username = o.demoUser;
    this.password = 'demo1234';
    this.error.set('');
  }

  protected login() {
    this.error.set('');
    this.busy.set(true);
    // Le rôle est déduit du compte : on ne bloque plus un identifiant qui ne correspond pas au bouton choisi.
    this.auth.login(this.username.trim(), this.password).subscribe({
      next: (r) => {
        this.busy.set(false);
        if ('token' in r) { this.enter(); return; }
        this.challenge = r.challenge;
        this.phoneHint.set(r.phone_hint);
        this.go('code');
      },
      error: (e) => this.fail(e),
    });
  }

  private enter() {
    this.busy.set(false);
    this.router.navigateByUrl(this.auth.homeFor());
  }
  private fail(e: unknown) {
    this.busy.set(false);
    this.error.set(errorMessage(e));
  }
  protected go(step: 'password' | 'code' | 'forgot' | 'reset') {
    this.error.set('');
    this.code = this.newPassword = '';
    this.step.set(step);
  }
  protected back() { this.go('password'); }

  protected confirmLogin() {
    this.error.set('');
    this.busy.set(true);
    this.auth.confirmLogin(this.challenge, this.code).subscribe({ next: () => this.enter(), error: (e) => this.fail(e) });
  }
  protected forgot() {
    this.error.set('');
    this.busy.set(true);
    this.auth.forgotPassword(this.username.trim()).subscribe({
      next: (r) => { this.busy.set(false); this.challenge = r.challenge; this.info.set(r.detail); this.go('reset'); },
      error: (e) => this.fail(e),
    });
  }
  protected reset() {
    this.error.set('');
    this.busy.set(true);
    this.auth.resetPassword(this.challenge, this.code, this.newPassword).subscribe({
      next: () => { this.toast.ok('Mot de passe changé.'); this.enter(); },
      error: (e) => this.fail(e),
    });
  }

  protected register() {
    this.error.set('');
    if (!this.reg.consent_data) {
      this.error.set('Le consentement du parent ou tuteur est nécessaire pour créer le profil.');
      return;
    }
    this.busy.set(true);
    const r = this.reg;
    const body = r.profile_type === 'GROSSESSE'
      ? { ...r, child_birth_date: null, expected_date: r.expected_date || null, pregnancy_month: r.expected_date ? null : r.pregnancy_month }
      : { ...r, expected_date: null, pregnancy_month: null };
    this.auth.register(body).subscribe({
      next: () => {
        this.busy.set(false);
        this.toast.ok(r.profile_type === 'GROSSESSE' ? 'Suivi de grossesse créé. Voici les premières étapes.' : 'Profil créé. Voici les premières étapes du parcours.');
        this.router.navigateByUrl('/famille');
      },
      error: (e) => {
        this.busy.set(false);
        this.error.set(errorMessage(e));
      },
    });
  }
}
