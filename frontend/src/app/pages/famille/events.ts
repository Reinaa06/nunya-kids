import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ApiService, errorMessage } from '../../core/api.service';
import { ServiceRequest, Step } from '../../core/models';
import { Icon } from '../../shared/icon';
import { Empty, Modal, PageHeader, StatusBadge, ToastService, todayIso } from '../../shared/ui';
import { FamilyStore } from './family.store';
import { categoryIcon } from './journey';

/** Catégories dont la date est gérée par une structure (report = demande à la structure). */
const PRO_MANAGED = ['CONSULTATION', 'VACCINATION', 'NUTRITION', 'PRENATAL', 'EVEIL', 'PRESCOLAIRE', 'SOCIAL'];

/** Une ligne d'agenda : date, heure, lieu, importance, et les actions de la famille. */
@Component({
  selector: 'nk-event-row',
  imports: [DatePipe, FormsModule, RouterLink, Icon, Modal, StatusBadge],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { style: 'display:block' },
  template: `
  @let s = step();
  <div class="list-row event-row" [class.important]="s.priority === 'HAUTE' && !done()">
    <span class="date-pill">{{ s.date ? (s.date | date: 'd MMM') : 'À fixer' }}@if (s.time) {<br>{{ s.time.slice(0, 5) }}}</span>
    <div class="tile hide-sm" style="width:36px;height:36px;margin:0;border-radius:10px"><nk-icon [name]="icon(s.category)" [size]="17" /></div>
    <div class="grow">
      <div class="list-title">{{ s.title }}
        @if (s.priority === 'HAUTE' && !done()) { <span class="badge badge-warn">Important</span> }</div>
      <div class="list-sub">{{ s.place || s.structure_name || s.note || 'Lieu à préciser' }}@if (who()) { · {{ who() }} }
        @if (s.date && !s.needs_regularization && !done()) { · {{ s.date | date: 'EEEE d MMMM' }} }</div>
      @if (s.has_reminder && !done() && !s.needs_regularization) { <div class="list-sub"><nk-icon name="bell" [size]="11" /> Rappel la veille</div> }
    </div>
    <div class="tl-actions">
      @if (s.needs_regularization) {
        <nk-status status="TO_CONFIRM" />
        <a class="btn btn-secondary btn-sm" routerLink="/famille/regulariser">Régulariser</a>
      } @else {
        <nk-status [status]="s.status" [label]="s.status_label" />
        @if (canConfirm()) {
          <button class="btn btn-primary btn-sm" [disabled]="busy()" (click)="confirmPresence()"><nk-icon name="check" [size]="13" /> Je serai présent·e</button>
        }
        @if (canReport()) {
          <button class="btn btn-ghost btn-sm" (click)="reporting.set(true)">Demander un report</button>
        }
      }
    </div>
  </div>
  @if (reporting()) {
    <nk-modal title="Demander un report" (closed)="reporting.set(false)">
      <p style="font-size:13.5px;line-height:1.6">Votre demande est envoyée à <b>{{ s.structure_name || s.place || 'la structure' }}</b>,
        qui vous proposera une nouvelle date. Le rendez-vous actuel est marqué « report demandé ».</p>
      <div class="form-group"><label for="rp1">Raison (facultative, sans information médicale)</label>
        <input id="rp1" [(ngModel)]="reason" placeholder="Ex. : je travaille ce jour-là"></div>
      @if (error()) { <div class="form-error" role="alert">{{ error() }}</div> }
      <div foot class="row">
        <button class="btn btn-secondary" (click)="reporting.set(false)">Annuler</button>
        <button class="btn btn-primary" [disabled]="busy()" (click)="report()">Envoyer la demande</button>
      </div>
    </nk-modal>
  }`,
})
export class EventRow {
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);
  private readonly store = inject(FamilyStore);
  readonly step = input.required<Step>();
  readonly changed = output<void>();
  protected readonly icon = categoryIcon;
  protected readonly busy = signal(false);
  protected readonly reporting = signal(false);
  protected readonly error = signal('');
  protected reason = '';
  private readonly today = todayIso();

  protected readonly done = computed(() => ['DONE', 'CANCELLED', 'NOT_DONE'].includes(this.step().status));
  /** Nom du profil quand la famille en suit plusieurs */
  protected readonly who = computed(() => {
    if (this.store.children().length < 2) return '';
    return this.store.children().find((c) => c.id === this.step().child)?.display_name ?? '';
  });
  protected readonly canConfirm = computed(() => {
    const s = this.step();
    return s.status === 'UPCOMING' && !!s.date && s.date >= this.today;
  });
  protected readonly canReport = computed(() => {
    const s = this.step();
    return (s.status === 'UPCOMING' || s.status === 'CONFIRMED') && !!s.date && s.date >= this.today
      && s.confirmed_by_professional && PRO_MANAGED.includes(s.category);
  });

  protected confirmPresence() {
    this.busy.set(true);
    this.api.confirmPresence(this.step().id, this.step().date).subscribe({
      next: () => { this.busy.set(false); this.toast.ok('Présence confirmée. Merci !'); this.changed.emit(); },
      error: (e) => { this.busy.set(false); this.toast.error(errorMessage(e)); },
    });
  }

  protected report() {
    this.busy.set(true);
    this.error.set('');
    this.api.regularize(this.step().id, { outcome: 'reschedule', reason: this.reason.trim(), want_new: true, expected_date: this.step().date }).subscribe({
      next: (r) => {
        this.busy.set(false);
        this.reporting.set(false);
        this.toast.ok(r.request ? `Demande ${r.request.reference} envoyée à ${r.request.to_structure.name}.` : 'Report noté dans votre agenda.');
        this.changed.emit();
      },
      error: (e) => { this.busy.set(false); this.error.set(errorMessage(e)); },
    });
  }
}

// =========================================================================== événements à régulariser
@Component({
  selector: 'nk-regularize',
  imports: [DatePipe, FormsModule, Icon, Modal, PageHeader, StatusBadge, Empty],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
  <nk-page-header title="Mes événements à régulariser"
    subtitle="Des rendez-vous dont la date est passée sans confirmation · rien n'est considéré comme manqué" />
  <div class="alert alert-info"><nk-icon name="info" [size]="18" />
    <span>Un rendez-vous passé reste « non confirmé » tant que vous n'avez rien indiqué. Dites simplement ce qui s'est passé :
      si besoin, la structure concernée reçoit une demande de nouveau rendez-vous.</span></div>
  <div class="stack">
    @for (s of pending(); track s.id) {
      <div class="card regul-card">
        <div class="card-header"><span class="card-title">{{ s.title }}</span><nk-status status="TO_CONFIRM" /></div>
        <div class="card-pad stack" style="gap:12px">
          <p style="font-size:13.5px;line-height:1.6">Ce rendez-vous était prévu le <b>{{ s.date | date: 'EEEE d MMMM' }}</b>{{ s.time ? ' à ' + s.time.slice(0, 5) : '' }}
            {{ s.place ? '(' + s.place + ')' : '' }}{{ childName(s.child) }}. Il n'a pas encore été confirmé. Que s'est-il passé ?</p>
          <div class="row" style="flex-wrap:wrap;gap:8px">
            <button class="btn btn-primary btn-sm" [disabled]="busy()" (click)="answer(s, 'done')"><nk-icon name="check" [size]="13" /> C'est fait</button>
            <button class="btn btn-secondary btn-sm" [disabled]="busy()" (click)="open(s, 'not_done')">Ça n'a pas eu lieu</button>
            <button class="btn btn-secondary btn-sm" [disabled]="busy()" (click)="open(s, 'reschedule')"><nk-icon name="calendar" [size]="13" /> Je veux un nouveau rendez-vous</button>
          </div>
        </div>
      </div>
    } @empty {
      <div class="card"><nk-empty text="Tout est à jour : aucun événement à régulariser." icon="check" /></div>
    }
  </div>

  <div class="card">
    <div class="card-header"><span class="card-title">Mes demandes de nouveau rendez-vous</span></div>
    @for (r of requests(); track r.id) {
      <div class="list-row"><span class="date-pill">{{ r.created_at | date: 'd MMM' }}</span>
        <div class="grow"><div class="list-title">{{ r.category }} · {{ r.to_structure.name }}</div>
          <div class="list-sub">{{ r.reply || r.message || 'Demande envoyée' }}</div></div>
        <nk-status [status]="r.status" [label]="r.status_label" /></div>
    } @empty { <nk-empty text="Aucune demande en cours." icon="send" /> }
  </div>

  @if (current(); as s) {
    <nk-modal [title]="mode() === 'reschedule' ? 'Demander un nouveau rendez-vous' : 'Rendez-vous non effectué'" (closed)="current.set(null)">
      <div class="form-group"><label for="rg1">Raison (facultative, sans information médicale)</label>
        <input id="rg1" [(ngModel)]="reason" placeholder="Ex. : transport indisponible ce jour-là"></div>
      @if (mode() === 'not_done') {
        <label class="check-line"><input type="checkbox" [(ngModel)]="wantNew"> Je souhaite qu'on me propose un nouveau rendez-vous</label>
      }
      @if (!s.structure_name && (mode() === 'reschedule' || wantNew)) {
        <div class="alert alert-warn"><nk-icon name="info" [size]="16" />
          <span>Ce rendez-vous n'est rattaché à aucune structure : contactez directement le lieu prévu.</span></div>
      }
      @if (error()) { <div class="form-error" role="alert">{{ error() }}</div> }
      <div foot class="row"><button class="btn btn-secondary" (click)="current.set(null)">Annuler</button>
        <button class="btn btn-primary" [disabled]="busy()" (click)="answer(s, mode())">Envoyer</button></div>
    </nk-modal>
  }`,
})
export class RegularizePage {
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);
  protected readonly store = inject(FamilyStore);
  protected readonly steps = signal<Step[]>([]);
  protected readonly requests = signal<ServiceRequest[]>([]);
  protected readonly pending = computed(() => this.steps().filter((s) => s.needs_regularization));
  protected readonly current = signal<Step | null>(null);
  protected readonly mode = signal<'not_done' | 'reschedule'>('not_done');
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected reason = '';
  protected wantNew = true;

  constructor() {
    this.store.load();
    this.reload();
  }
  private reload() {
    this.api.steps().subscribe((s) => this.steps.set(s));
    this.api.requests({ kind: 'REGULARISATION' }).subscribe((r) => this.requests.set(r));
  }
  protected childName(id?: number) {
    if (this.store.children().length < 2) return '';
    const c = this.store.children().find((x) => x.id === id);
    return c ? ` pour ${c.display_name}` : '';
  }
  protected open(s: Step, m: 'not_done' | 'reschedule') {
    this.mode.set(m);
    this.reason = '';
    this.wantNew = true;
    this.error.set('');
    this.current.set(s);
  }
  protected answer(s: Step, outcome: 'done' | 'not_done' | 'reschedule') {
    this.busy.set(true);
    this.error.set('');
    this.api.regularize(s.id, { outcome, reason: this.reason.trim(), want_new: outcome === 'reschedule' || this.wantNew, expected_date: s.date }).subscribe({
      next: (r) => {
        this.busy.set(false);
        this.current.set(null);
        this.toast.ok(outcome === 'done' ? 'Merci, le rendez-vous est noté comme réalisé.'
          : r.request ? `Demande ${r.request.reference} envoyée à ${r.request.to_structure.name}.` : 'C’est noté. Aucune pénalité.');
        this.reload();
      },
      error: (e) => { this.busy.set(false); this.error.set(errorMessage(e)); },
    });
  }
}
