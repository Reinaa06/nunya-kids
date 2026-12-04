import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { errorMessage } from '../core/api.service';
import { AuthService } from '../core/auth.service';
import { CodeSent, DeviceSession } from '../core/models';
import { Icon } from '../shared/icon';
import { downloadJson } from '../shared/text';
import { ConfirmService, Modal, PageHeader, ToastService } from '../shared/ui';

/** Les 8 derniers chiffres : « +228 90 12 34 56 » et « 90123456 » désignent le même numéro. */
const digits = (phone: string) => phone.replace(/\D/g, '').slice(-8);

/** « Mon compte » : téléphone, mot de passe et appareils connectés, pour tous les rôles. */
@Component({
  selector: 'nk-account',
  imports: [DatePipe, FormsModule, Icon, Modal, PageHeader, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `:host{display:flex;flex-direction:column;gap:20px} .account-form{display:flex;flex-direction:column;gap:14px;max-width:520px}`,
  template: `
  <nk-page-header title="Mon compte" [subtitle]="'Identifiant : ' + (auth.user()?.username ?? '')" />

  @if (setup().length) {
    <div class="alert alert-warn" role="status"><nk-icon name="shield" [size]="18" />
      <span>Avant de commencer, sécurisez votre compte : {{ setup().includes('password') ? 'remplacez le mot de passe provisoire'
        : setup().includes('phone') ? 'vérifiez votre numéro de téléphone' : parent() ? 'lisez les informations sur vos données' : 'signez votre engagement de confidentialité' }}.</span></div>
  }

  @if (setup().includes('terms') && setup().length === 1) {
    <div class="card"><div class="card-header"><span class="card-title">{{ parent() ? 'Vos données personnelles' : 'Engagement de confidentialité' }}</span></div>
      <div class="card-pad" style="font-size:14px;line-height:1.6">
        @if (parent()) {
          <p style="margin-bottom:12px">Les informations sur l'utilisation de vos données ont changé. <a class="link" routerLink="/donnees-personnelles" target="_blank">Les lire</a></p>
        } @else {
          <p>Vous allez accéder à des informations sur des enfants et leurs familles. En continuant, vous vous engagez à :</p>
          <ul style="margin:8px 0 12px;padding-left:20px"><li>consulter uniquement les dossiers utiles à votre mission ;</li>
            <li>ne communiquer ces informations à aucune autre personne ;</li>
            <li>ne prêter ni votre compte, ni votre mot de passe ;</li>
            <li>signaler tout de suite une perte de téléphone ou un accès anormal.</li></ul>
          <p class="small muted" style="margin-bottom:12px">Vos consultations sont journalisées. Loi n° 2019-014, article 51.</p>
        }
        <button class="btn btn-primary" [disabled]="busy()" (click)="acceptTerms()">{{ parent() ? "J'accepte" : "Je m'engage" }}</button>
      </div></div>
  }

  @if (!setup().includes('password')) {
    <div class="card">
      <div class="card-header"><span class="card-title">Téléphone</span>
        <span class="badge" [class]="'badge ' + (auth.user()?.phone_verified ? 'badge-success' : 'badge-warn')">{{ auth.user()?.phone_verified ? 'Vérifié' : 'Non vérifié' }}</span></div>
      <div class="card-pad">
        <p class="small muted" style="margin:0 0 12px">{{ parent()
          ? 'Un numéro vérifié vous permet de retrouver votre compte si vous oubliez votre mot de passe.'
          : 'Un code est envoyé à ce numéro pour confirmer vos connexions.' }}</p>
        @if (!auth.user()?.sms_available) {
          <p class="small" style="margin:0">L'envoi de SMS n'est pas encore disponible.</p>
        } @else if (sent(); as s) {
          <form class="account-form" (ngSubmit)="confirmPhone(s)">
            <div class="form-group"><label for="ph2">Code reçu par SMS au {{ s.phone_hint }}</label>
              <input id="ph2" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" [(ngModel)]="code" required></div>
            @if (phoneError()) { <div class="form-error" role="alert">{{ phoneError() }}</div> }
            <div class="row"><button class="btn btn-primary" type="submit" [disabled]="busy()">Vérifier</button>
              <button class="btn btn-secondary" type="button" (click)="sent.set(null)">Changer de numéro</button></div>
          </form>
        } @else {
          <form class="account-form" (ngSubmit)="sendCode()">
            <div class="form-group"><label for="ph1">Numéro de téléphone mobile</label>
              <input id="ph1" name="phone" type="tel" autocomplete="tel" placeholder="90 12 34 56" [ngModel]="phone()" (ngModelChange)="phone.set($event)" required></div>
            @if (needsPassword()) {
              <div class="form-group"><label for="ph3">Votre mot de passe</label>
                <input id="ph3" name="phone_password" type="password" autocomplete="current-password" [(ngModel)]="phonePassword" required></div>
            }
            @if (phoneError()) { <div class="form-error" role="alert">{{ phoneError() }}</div> }
            <div><button class="btn btn-primary" type="submit" [disabled]="busy()">Recevoir un code</button></div>
          </form>
        }
      </div>
    </div>
  }

  <div class="card">
    <div class="card-header"><span class="card-title">Mot de passe</span></div>
    <form class="account-form card-pad" (ngSubmit)="changePassword()">
      <div class="form-group"><label for="pw1">{{ setup().includes('password') ? 'Mot de passe provisoire' : 'Mot de passe actuel' }}</label>
        <input id="pw1" name="current" type="password" autocomplete="current-password" [(ngModel)]="current" required></div>
      <div class="form-group"><label for="pw2">Nouveau mot de passe (8 caractères minimum, pas seulement des chiffres)</label>
        <input id="pw2" name="next" type="password" autocomplete="new-password" [(ngModel)]="next" required></div>
      @if (passwordError()) { <div class="form-error" role="alert">{{ passwordError() }}</div> }
      <div><button class="btn btn-primary" type="submit" [disabled]="busy()">Changer le mot de passe</button></div>
      <p class="small muted" style="margin:0">Vos autres appareils seront déconnectés.</p>
    </form>
  </div>

  <div class="card">
    <div class="card-header"><span class="card-title">Appareils connectés</span>
      @if (devices().length > 1) { <button class="btn btn-secondary btn-sm" (click)="close()">Déconnecter les autres</button> }</div>
    <ul class="sync-list">
      @for (d of devices(); track d.id) {
        <li><nk-icon name="phone" [size]="18" />
          <div><strong>{{ d.device }}</strong><div class="small muted">Dernière utilisation : {{ d.last_used_at | date: 'd MMM à HH:mm' }}</div></div>
          @if (d.current) { <span class="badge badge-success">Cet appareil</span> }
          @else { <button class="btn btn-ghost btn-sm" (click)="close(d)" [attr.aria-label]="'Déconnecter ' + d.device">Déconnecter</button> }</li>
      }
    </ul>
  </div>

  @if (parent()) {
    <div class="card"><div class="card-header"><span class="card-title">Mes données</span></div>
      @if (!setup().includes('password')) {
        <div class="setting"><div class="grow"><div class="list-title">Télécharger toutes mes données</div>
          <div class="list-sub">Votre compte, vos profils, vos messages, et les services qui les ont consultés.</div></div>
          <button class="btn btn-secondary btn-sm" (click)="exportAll()">Télécharger</button></div>
        <div class="setting"><div class="grow"><div class="list-title">Effacer mon compte</div>
          <div class="list-sub">Efface votre compte, les profils que vous avez créés et vos messages. L'autre parent ne verra plus ces profils.</div></div>
          <button class="btn btn-danger btn-sm" (click)="deleting.set(true)">Effacer</button></div>
      }
      <div class="card-pad"><a class="link small" routerLink="/donnees-personnelles">Vos données et vos droits en détail</a></div></div>
  }
  @if (deleting()) {
    <nk-modal title="Effacer mon compte" (closed)="deleting.set(false)">
      <p style="font-size:13.5px;line-height:1.6">Tout sera effacé définitivement. Si une démarche est en cours à la mairie ou dans un service, terminez-la sur place.</p>
      <div class="form-group"><label for="del1">Votre mot de passe</label>
        <input id="del1" type="password" autocomplete="current-password" [(ngModel)]="deletePassword"></div>
      @if (deleteError()) { <div class="form-error" role="alert">{{ deleteError() }}</div> }
      <div foot class="row"><button class="btn btn-secondary" (click)="deleting.set(false)">Annuler</button>
        <button class="btn btn-danger" [disabled]="busy() || !deletePassword" (click)="deleteAccount()">Effacer définitivement</button></div>
    </nk-modal>
  }`,
})
export class AccountPage {
  protected readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  private readonly ask = inject(ConfirmService);
  protected readonly setup = computed(() => this.auth.user()?.setup_required ?? []);
  protected readonly parent = computed(() => this.auth.role() === 'PARENT');
  protected readonly devices = signal<DeviceSession[]>([]);
  protected readonly busy = signal(false);

  protected readonly phone = signal(this.auth.user()?.phone ?? '');
  protected readonly sent = signal<CodeSent | null>(null);
  protected readonly phoneError = signal('');
  /** Le numéro donné à l'inscription se vérifie sans mot de passe ; un autre numéro le demande. */
  protected readonly needsPassword = computed(() => {
    const u = this.auth.user();
    return !!u?.phone_verified || !u?.phone || digits(this.phone()) !== digits(u.phone);
  });
  protected phonePassword = '';
  protected code = '';

  protected readonly passwordError = signal('');
  protected current = '';
  protected next = '';

  protected readonly deleting = signal(false);
  protected readonly deleteError = signal('');
  protected deletePassword = '';

  constructor() {
    this.loadDevices();
  }

  protected acceptTerms() {
    this.busy.set(true);
    this.auth.acceptTerms().subscribe({
      next: () => { this.busy.set(false); this.done('Merci, c’est enregistré.'); },
      error: (e) => { this.busy.set(false); this.toast.error(errorMessage(e)); },
    });
  }
  protected exportAll() {
    this.auth.exportAccount().subscribe({
      next: (data) => { downloadJson('nunya-kids-mes-donnees.json', data); this.toast.ok('Fichier téléchargé.'); },
      error: (e) => this.toast.error(errorMessage(e)),
    });
  }
  protected deleteAccount() {
    this.deleteError.set('');
    this.busy.set(true);
    this.auth.deleteAccount(this.deletePassword).subscribe({
      next: () => this.toast.show('Votre compte et vos données sont effacés.', 'info'),
      error: (e) => { this.busy.set(false); this.deleteError.set(errorMessage(e)); },
    });
  }

  private loadDevices() {
    this.auth.sessions().subscribe({ next: (l) => this.devices.set(l), error: () => {} });
  }

  protected sendCode() {
    this.phoneError.set('');
    this.busy.set(true);
    this.auth.sendPhoneCode(this.phone(), this.needsPassword() ? this.phonePassword : undefined).subscribe({
      next: (s) => { this.busy.set(false); this.code = ''; this.phonePassword = ''; this.sent.set(s); },
      error: (e) => { this.busy.set(false); this.phoneError.set(errorMessage(e)); },
    });
  }

  protected confirmPhone(s: CodeSent) {
    this.phoneError.set('');
    this.busy.set(true);
    this.auth.confirmPhone(s.challenge, this.code).subscribe({
      next: (u) => { this.busy.set(false); this.sent.set(null); this.phone.set(u.phone); this.done('Numéro vérifié.'); },
      error: (e) => { this.busy.set(false); this.phoneError.set(errorMessage(e)); },
    });
  }

  protected changePassword() {
    this.passwordError.set('');
    this.busy.set(true);
    this.auth.changePassword(this.current, this.next).subscribe({
      next: () => { this.busy.set(false); this.current = this.next = ''; this.loadDevices(); this.done('Mot de passe changé.'); },
      error: (e) => { this.busy.set(false); this.passwordError.set(errorMessage(e)); },
    });
  }

  /** Après la dernière étape obligatoire, la personne arrive dans son espace. */
  private done(text: string) {
    this.toast.ok(text);
    if (this.mustFinish && !this.setup().length) this.router.navigateByUrl(this.auth.homeFor());
  }
  private readonly mustFinish = this.setup().length > 0;

  protected async close(d?: DeviceSession) {
    if (!d && !(await this.ask.ask('Tous vos autres appareils seront déconnectés.', 'Déconnecter'))) return;
    this.auth.closeSession(d?.id).subscribe({
      next: () => { this.toast.ok(d ? 'Appareil déconnecté.' : 'Autres appareils déconnectés.'); this.loadDevices(); },
      error: (e) => this.toast.error(errorMessage(e)),
    });
  }
}
