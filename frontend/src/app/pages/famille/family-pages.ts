import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { environment } from '../../../environments/environment';
import { ApiService, errorMessage } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { Child, LANG_LABEL, Lang, Referral, Reminder, Step } from '../../core/models';
import { Icon } from '../../shared/icon';
import { ConfirmService, Empty, Modal, PageHeader, StatusBadge, ToastService, todayIso } from '../../shared/ui';
import { FamilyStore } from './family.store';
import { downloadJson } from '../../shared/text';
import { OtherProfiles, ProfileOptions } from './profile-options';
import { StepEditor, categoryIcon } from './journey';
import { ReferralTracker } from './referral-tracker';
import { EventRow } from './events';
import { de } from '../../shared/text';

// =========================================================================== rendez-vous
@Component({
  selector: 'nk-appointments',
  imports: [DatePipe, Icon, PageHeader, StatusBadge, Empty, StepEditor, EventRow],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
  <nk-page-header title="Rendez-vous" [subtitle]="'Fiche de suivi ' + de(child()?.display_name) + ' · rendez-vous et rappels'">
    <button class="btn btn-primary btn-sm" (click)="open.set(true)"><nk-icon name="plus" [size]="14" /> Nouveau rendez-vous</button>
  </nk-page-header>
  @if (store.children().length > 1) {
    <div class="child-switch">@for (c of store.children(); track c.id) {
      <button [class.sel]="c.id === child()?.id" (click)="store.select(c.id)">{{ c.display_name }}</button> }</div>
  }
  <div class="card">
    <div class="card-header"><span class="card-title">À venir</span><span class="muted small">{{ upcoming().length }} rendez-vous</span></div>
    @for (s of upcoming(); track s.id) {
      <nk-event-row [step]="s" (changed)="reload()" />
    } @empty { <nk-empty text="Aucun rendez-vous daté à venir." icon="calendar" /> }
  </div>
  <div class="card">
    <div class="card-header"><span class="card-title">À planifier avec un professionnel</span></div>
    @for (s of toPlan(); track s.id) {
      <div class="list-row"><span class="date-pill">À fixer</span>
        <div class="grow"><div class="list-title">{{ s.title }}</div><div class="list-sub">{{ s.note }}</div></div>
        <nk-status [status]="s.status" /></div>
    } @empty { <nk-empty text="Rien à planifier." icon="check" /> }
  </div>
  <div class="card">
    <div class="card-header"><span class="card-title">Historique</span></div>
    @for (s of past(); track s.id) {
      <div class="list-row"><span class="date-pill">{{ s.date | date: 'd MMM y' }}</span>
        <div class="grow"><div class="list-title">{{ s.title }}</div><div class="list-sub">{{ s.place || s.note }}</div></div>
        <nk-status [status]="s.status" /></div>
    } @empty { <nk-empty text="Aucun rendez-vous passé." /> }
  </div>
  @if (open() && child()) {
    <nk-step-editor [childId]="child()!.id" [defaults]="{ status: 'UPCOMING', category: 'CONSULTATION' }"
      (closed)="open.set(false)" (saved)="saved()" />
  }`,
})
export class AppointmentsPage {
  protected readonly de = de;
  protected readonly store = inject(FamilyStore);
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);
  protected readonly child = this.store.selected;
  protected readonly steps = signal<Step[]>([]);
  protected readonly open = signal(false);
  protected readonly icon = categoryIcon;
  private readonly today = todayIso();
  protected readonly upcoming = computed(() => this.steps().filter((s) => s.needs_regularization
    || (s.date && s.date >= this.today && ['UPCOMING', 'CONFIRMED', 'POSTPONED'].includes(s.status) && s.category !== 'PRESCOLAIRE')));
  protected readonly toPlan = computed(() => this.steps().filter((s) => !s.date && s.status === 'TO_PLAN'));
  protected readonly past = computed(() => this.steps().filter((s) => !s.needs_regularization && s.date
    && (s.date < this.today || ['DONE', 'NOT_DONE', 'CANCELLED'].includes(s.status))).reverse());

  constructor() {
    this.store.load();
    effect(() => { const c = this.child(); if (c) this.reload(c.id); });
  }
  protected reload(id = this.child()?.id) { if (id) this.api.steps(id).subscribe((s) => this.steps.set(s)); }
  protected saved() { this.open.set(false); this.toast.ok('Rendez-vous ajouté. Un rappel discret est programmé la veille.'); this.reload(); }
}

// =========================================================================== rappels
@Component({
  selector: 'nk-reminders',
  imports: [DatePipe, RouterLink, Icon, PageHeader, Empty],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
  <nk-page-header title="Rappels" subtitle="Notifications dans l'application et, si activé, SMS discrets">
    <button class="btn btn-secondary btn-sm" (click)="readAll()"><nk-icon name="check" [size]="14" /> Tout marquer comme lu</button>
  </nk-page-header>
  <div class="two-col">
    <div class="card">
      <div class="card-header"><span class="card-title">Mes rappels</span><span class="muted small">{{ unread() }} non lu{{ unread() > 1 ? 's' : '' }}</span></div>
      @for (r of reminders(); track r.id) {
        <div class="list-row" [style.opacity]="r.is_read ? .6 : 1">
          <div class="tile" style="width:36px;height:36px;margin:0;border-radius:10px"><nk-icon [name]="r.channel === 'SMS' ? 'phone' : 'bell'" [size]="17" /></div>
          <div class="grow"><div class="list-title">{{ r.step_title ?? 'Information' }}</div>
            <div class="list-sub">{{ r.message }}</div>
            <div class="list-sub mono">{{ r.remind_on | date: 'EEEE d MMMM' }} · {{ r.channel_label }}{{ r.remind_on > today ? ' · programmé' : '' }}</div></div>
          @if (actionable(r); as st) {
            <button class="btn btn-primary btn-sm" (click)="confirm(st)"><nk-icon name="check" [size]="13" /> Je serai présent·e</button>
            <a class="btn btn-ghost btn-sm" routerLink="/famille/rendez-vous">Reporter</a>
          } @else if (stepOf(r)?.status === 'CONFIRMED') { <span class="badge badge-success">Présence confirmée</span> }
          <button class="btn btn-ghost btn-sm" (click)="toggle(r)">{{ r.is_read ? 'Marquer non lu' : 'Marquer lu' }}</button>
        </div>
      } @empty { <nk-empty text="Aucun rappel." icon="bell" /> }
    </div>
    <div class="stack">
      <div class="card">
        <div class="card-header"><span class="card-title">Ce que vous recevez par SMS</span></div>
        <div class="card-pad">
          <div style="background:var(--muted-bg);color:var(--ink);border-radius:14px 14px 14px 4px;padding:12px 14px;font-size:13px;max-width:320px;line-height:1.5">
            Rappel NUNYA KIDS : un rendez-vous est prévu demain. Ouvrez l'application pour les détails.</div>
          <p class="small muted" style="margin-top:12px;line-height:1.6">Le message ne mentionne jamais le prénom de l'enfant,
            le motif ni le lieu : un téléphone partagé ne révèle rien de sensible.</p>
        </div>
      </div>
      <div class="card"><div class="setting">
        <div class="grow"><div class="list-title">Rappels par SMS</div>
          @if (demo) { <div class="list-sub">Envoi réel soumis à un partenariat technique (opérateur). Simulé dans le prototype.</div> }
          @else if (!auth.user()?.sms_available) { <div class="list-sub">L'envoi de SMS n'est pas encore disponible. Vos rappels restent visibles ici.</div> }
          @else if (!auth.user()?.phone_verified) { <div class="list-sub">Pour les recevoir, <a class="link" [routerLink]="auth.accountLink()">vérifiez votre numéro de téléphone</a>.</div> }
          @else { <div class="list-sub">Envoyés la veille du rendez-vous à votre numéro vérifié.</div> }</div>
        <label class="switch"><input type="checkbox" [checked]="auth.user()?.sms_reminders" (change)="toggleSms($event)"><span></span></label>
      </div></div>
      <div class="alert alert-info"><nk-icon name="family" [size]="18" />
        <span>Sans smartphone ? L'agent de santé communautaire peut relayer les rappels de vive voix.</span></div>
    </div>
  </div>`,
})
export class RemindersPage {
  protected readonly auth = inject(AuthService);
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);
  protected readonly demo = environment.demo;
  protected readonly reminders = signal<Reminder[]>([]);
  protected readonly unread = computed(() => this.reminders().filter((r) => !r.is_read).length);
  protected readonly today = todayIso();
  private readonly steps = signal<Step[]>([]);
  constructor() { this.reload(); }
  protected stepOf(r: Reminder) { return r.step ? this.steps().find((s) => s.id === r.step) ?? null : null; }
  /** Rendez-vous à venir non encore confirmé : la famille peut confirmer sa présence depuis le rappel. */
  protected actionable(r: Reminder) {
    const s = this.stepOf(r);
    return s && s.status === 'UPCOMING' && s.date && s.date >= this.today ? s : null;
  }
  protected confirm(s: Step) {
    this.api.confirmPresence(s.id, s.date).subscribe({
      next: () => { this.toast.ok('Présence confirmée. Merci !'); this.reload(); },
      error: (e) => this.toast.error(errorMessage(e)),
    });
  }
  private reload() {
    this.api.steps().subscribe((s) => this.steps.set(s));
    this.api.reminders().subscribe((r) => this.reminders.set(r.slice().sort((a, b) => Number(a.is_read) - Number(b.is_read) || b.remind_on.localeCompare(a.remind_on))));
  }
  protected toggle(r: Reminder) { this.api.markReminder(r.id, !r.is_read).subscribe(() => this.reload()); }
  protected readAll() {
    this.api.readAllReminders().subscribe((r) => { this.toast.ok(r.updated > 1 ? `${r.updated} rappels marqués comme lus.` : r.updated === 1 ? 'Un rappel marqué comme lu.' : 'Aucun rappel à marquer.'); this.reload(); });
  }
  protected toggleSms(ev: Event) {
    const v = (ev.target as HTMLInputElement).checked;
    this.auth.updateMe({ sms_reminders: v }).subscribe(() => this.toast.ok(v ? 'Rappels SMS activés.' : 'Rappels SMS désactivés.'));
  }
}

// =========================================================================== orientations
@Component({
  selector: 'nk-family-referrals',
  imports: [PageHeader, Empty, StatusBadge, ReferralTracker, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
  <nk-page-header title="Orientations" subtitle="Les services vers lesquels un professionnel vous a orientés, et où en est la prise en charge" />
  <div class="alert alert-info"><nk-icon name="shield" [size]="18" />
    <span>Seule une fiche minimale (numéro de profil, âge, motif court) est transmise, et uniquement avec votre accord.
      Aucun diagnostic n'est partagé.</span></div>
  <div class="two-col">
    @for (r of referrals(); track r.id) {
      <div class="card">
        <div class="card-header"><span class="card-title">{{ r.reference }} · {{ r.child.label }}</span><nk-status [status]="r.status" /></div>
        <nk-referral-tracker [referral]="r" />
      </div>
    } @empty { <div class="card"><nk-empty text="Aucune orientation pour le moment." icon="send" /></div> }
  </div>`,
})
export class FamilyReferralsPage {
  private readonly api = inject(ApiService);
  protected readonly referrals = signal<Referral[]>([]);
  constructor() { this.api.referrals().subscribe((r) => this.referrals.set(r)); }
}

// =========================================================================== confidentialité
@Component({
  selector: 'nk-privacy',
  imports: [DatePipe, FormsModule, Icon, PageHeader, Modal, ProfileOptions, OtherProfiles, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
  <nk-page-header title="Confidentialité et langue" subtitle="Vous gardez la main sur les informations de votre enfant" />
  <div class="two-col">
    <div class="stack">
      @for (c of store.children(); track c.id) {
        <div class="card">
          <div class="card-header"><span class="card-title">{{ c.display_name }} · profil n° {{ c.code }}</span></div>
          <div class="setting"><div class="grow"><div class="list-title">Ce que NUNYA KIDS enregistre</div>
            <div class="list-sub">Prénom : {{ c.first_name || 'non renseigné' }} ·
              @if (c.stage === 'GROSSESSE') { Date prévue déclarée : {{ c.expected_date | date: 'd MMMM y' }} }
              @else { Date de naissance : {{ c.birth_date | date: 'd MMMM y' }} }</div>
            <div class="list-sub">Aucune donnée médicale, aucun diagnostic, aucune photo.</div></div></div>
          @if (c.is_owner !== false) {
          <div class="setting"><div class="grow"><div class="list-title">Partage avec les services autorisés</div>
            <div class="list-sub">{{ c.consent_sharing ? 'Accordé le ' + (c.consent_date | date: 'd MMM y') + ' : un professionnel peut créer une fiche d’orientation minimale.' : 'Non accordé : aucune orientation ne peut être créée dans l’application.' }}</div></div>
            <label class="switch"><input type="checkbox" [checked]="c.consent_sharing" (change)="toggleConsent(c, $event)"><span></span></label></div>
          <div class="setting"><div class="grow"><div class="list-title">Télécharger mes données</div>
            <div class="list-sub">Toutes les informations enregistrées pour ce profil, dans un fichier (droit d'accès).</div></div>
            <button class="btn btn-secondary btn-sm" (click)="exportData(c)"><nk-icon name="download" [size]="13" /> Télécharger</button></div>
          <div class="setting"><div class="grow"><div class="list-title">Supprimer le profil</div>
            <div class="list-sub">Efface le profil, son parcours, ses rappels, ses orientations et ses messages.</div></div>
            <button class="btn btn-danger btn-sm" (click)="toDelete.set(c)"><nk-icon name="trash" [size]="13" /> Supprimer</button></div>
          }
          <nk-profile-options [child]="c" (changed)="store.load(); others.reload()" />
        </div>
      }
    </div>
    <div class="stack">
      <nk-other-profiles #others (changed)="store.load()" />
      <div class="card">
        <div class="card-header"><span class="card-title">Langue des contenus</span></div>
        <div class="card-pad stack">
          <div class="child-switch">
            <button [class.sel]="auth.user()?.preferred_language === 'FR'" (click)="setLang('FR')">Français</button>
            <button [class.sel]="auth.user()?.preferred_language === 'EWE'" (click)="setLang('EWE')">Éwé</button>
            <button [class.sel]="auth.user()?.preferred_language === 'KBP'" (click)="setLang('KBP')">Kabyè</button>
          </div>
          <p class="small muted">L'assistant NUNYA répond avec des phrases enregistrées en éwé et en kabyè (traductions
            à valider par des locuteurs natifs et des professionnels). Les fiches de conseils restent affichées en français en attendant leur traduction.</p>
        </div>
      </div>
      <div class="card"><div class="card-header"><span class="card-title">Qui voit quoi ?</span></div>
        <div class="checklist">
          <div class="check-item"><span class="chk ok"><nk-icon name="check" [size]="13" /></span>Vous : tout le parcours de vos enfants</div>
          <div class="check-item"><span class="chk ok"><nk-icon name="check" [size]="13" /></span>Centre de santé : numéro de profil, âge, rendez-vous qu'il a fixés</div>
          <div class="check-item"><span class="chk ok"><nk-icon name="check" [size]="13" /></span>Service destinataire : la fiche d'orientation minimale</div>
          <div class="check-item"><span class="chk ok"><nk-icon name="check" [size]="13" /></span>Sage-femme : le numéro du suivi de grossesse et les rendez-vous qu'elle a fixés</div>
          <div class="check-item"><span class="chk ok"><nk-icon name="check" [size]="13" /></span>Mairie : uniquement la fiche de naissance transmise par le centre de santé</div>
          <div class="check-item"><span class="chk ok"><nk-icon name="check" [size]="13" /></span>Messages : seulement la structure à qui vous écrivez</div>
          <div class="check-item"><span class="chk ok"><nk-icon name="check" [size]="13" /></span>Chaque consultation par un professionnel est journalisée</div>
        </div>
        <div class="card-pad" style="padding-top:0"><a class="link small" routerLink="/donnees-personnelles">Vos données et vos droits en détail</a></div></div>
    </div>
  </div>
  @if (toDelete(); as c) {
    <nk-modal title="Supprimer le profil" (closed)="toDelete.set(null)">
      <p style="font-size:13.5px;line-height:1.6">Le profil de <b>{{ c.display_name }}</b> (n° {{ c.code }}) et toutes les
        informations associées, messages compris, seront définitivement supprimés. Cette action ne peut pas être annulée.
        Si une démarche est en cours à la mairie ou dans un service, terminez-la sur place.</p>
      <div foot class="row"><button class="btn btn-secondary" (click)="toDelete.set(null)">Annuler</button>
        <button class="btn btn-danger" (click)="remove(c)">Supprimer définitivement</button></div>
    </nk-modal>
  }`,
})
export class PrivacyPage {
  protected readonly auth = inject(AuthService);
  protected readonly store = inject(FamilyStore);
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  protected readonly toDelete = signal<Child | null>(null);
  constructor() { this.store.load(); }

  private readonly confirm = inject(ConfirmService);

  protected async toggleConsent(c: Child, ev: Event) {
    const box = ev.target as HTMLInputElement;
    const v = box.checked;
    if (!v && !(await this.confirm.ask('Retirer le consentement ? Les professionnels ne pourront plus créer de nouvelle orientation pour ce profil.', 'Retirer'))) {
      box.checked = true;
      return;
    }
    this.api.updateChild(c.id, { consent_sharing: v }).subscribe({
      next: () => { this.toast.ok(v ? 'Consentement enregistré.' : 'Consentement retiré.'); this.store.load(); },
      error: (e) => this.toast.error(errorMessage(e)),
    });
  }
  protected setLang(l: Lang) {
    this.auth.updateMe({ preferred_language: l }).subscribe(() => this.toast.ok(`Langue : ${LANG_LABEL[l].toLowerCase()}.`));
  }
  protected exportData(c: Child) {
    this.api.exportChild(c.id).subscribe({
      next: (data) => {
        downloadJson(`nunya-kids-profil-${c.code}.json`, data);
        this.toast.ok('Fichier téléchargé.');
      },
      error: (e) => this.toast.error(errorMessage(e)),
    });
  }
  protected remove(c: Child) {
    this.api.deleteChild(c.id).subscribe({
      next: () => {
        this.toDelete.set(null);
        this.toast.ok('Profil supprimé.');
        this.store.load();
        this.router.navigateByUrl('/famille');
      },
      error: (e) => this.toast.error(errorMessage(e)),
    });
  }
}
