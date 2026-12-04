import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, ElementRef, Injectable, OnDestroy, afterNextRender, computed, inject, input, output, signal } from '@angular/core';
import { LoadState } from '../core/load-state';
import { OfflineService } from '../core/offline/offline.service';
import { Icon } from './icon';

// ------------------------------------------------------------------ notifications
export interface Toast { id: number; text: string; kind: 'ok' | 'err' | 'info'; at: number; }

@Injectable({ providedIn: 'root' })
export class ToastService {
  readonly toasts = signal<Toast[]>([]);
  private n = 0;
  show(text: string, kind: Toast['kind'] = 'ok') {
    const t = { id: ++this.n, text, kind, at: Date.now() };
    this.toasts.update((l) => [...l, t]);
    setTimeout(() => this.toasts.update((l) => l.filter((x) => x.id !== t.id)), 4200);
  }
  ok(text: string) {
    // Une action vient d'être mise en attente hors connexion : ne pas annoncer en plus qu'elle est faite.
    if (this.toasts().some((t) => t.kind === 'info' && Date.now() - t.at < 1500)) return;
    this.show(text, 'ok');
  }
  error(text: string) { this.show(text, 'err'); }
  /** Action gardée sur l'appareil : remplace l'annonce « c'est fait » affichée au même instant. */
  queued(text: string) {
    this.toasts.update((l) => l.filter((t) => t.kind !== 'ok' || Date.now() - t.at > 1500));
    this.show(text, 'info');
  }
}

@Component({
  selector: 'nk-toasts',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div class="toasts" aria-live="polite">
    @for (t of svc.toasts(); track t.id) {
      <div class="toast" [class.ok]="t.kind === 'ok'" [class.err]="t.kind === 'err'">
        <nk-icon [name]="t.kind === 'err' ? 'alert' : t.kind === 'info' ? 'clock' : 'check'" [size]="16" /> {{ t.text }}
      </div>
    }
  </div>`,
})
export class Toasts {
  constructor(public svc: ToastService) {}
}

// ------------------------------------------------------------------ confirmation (remplace window.confirm)
export interface ConfirmRequest { text: string; ok: string; danger: boolean; resolve: (v: boolean) => void; }

@Injectable({ providedIn: 'root' })
export class ConfirmService {
  readonly current = signal<ConfirmRequest | null>(null);
  ask(text: string, ok = 'Confirmer', danger = true): Promise<boolean> {
    return new Promise((resolve) => this.current.set({ text, ok, danger, resolve }));
  }
  answer(v: boolean) {
    const c = this.current();
    this.current.set(null);
    c?.resolve(v);
  }
}

// ------------------------------------------------------------------ modale
@Component({
  selector: 'nk-modal',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(document:keydown.escape)': 'onEscape()', '(keydown.tab)': 'trap($event, false)', '(keydown.shift.tab)': 'trap($event, true)' },
  template: `<div class="modal-backdrop" (click)="closed.emit()">
    <div class="modal" role="dialog" aria-modal="true" tabindex="-1" [attr.aria-label]="title()" (click)="$event.stopPropagation()">
      <div class="modal-head"><h3>{{ title() }}</h3>
        <button class="btn btn-ghost" (click)="closed.emit()" aria-label="Fermer"><nk-icon name="x" /></button></div>
      <div class="modal-body"><ng-content /></div>
      <div class="modal-foot"><ng-content select="[foot]" /></div>
    </div>
  </div>`,
})
export class Modal implements OnDestroy {
  /** Fenêtres ouvertes, la dernière au-dessus : elle seule répond à Échap. */
  private static readonly opened: Modal[] = [];
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly before = document.activeElement as HTMLElement | null;
  readonly title = input('');
  readonly closed = output<void>();

  constructor() {
    Modal.opened.push(this);
    afterNextRender(() => this.host.querySelector<HTMLElement>('.modal')?.focus());
  }

  ngOnDestroy() {
    Modal.opened.splice(Modal.opened.indexOf(this), 1);
    this.before?.focus();
  }

  protected onEscape() { if (Modal.opened.at(-1) === this) this.closed.emit(); }

  /** La touche Tab reste dans la fenêtre ouverte. */
  protected trap(ev: Event, back: boolean) {
    const list = [...this.host.querySelectorAll<HTMLElement>('a[href],button,input,select,textarea')].filter((e) => !e.matches(':disabled') && e.offsetParent);
    const edge = back ? list[0] : list.at(-1);
    const inside = document.activeElement?.classList.contains('modal') && back;
    if (!list.length || (document.activeElement !== edge && !inside)) return;
    ev.preventDefault();
    (back ? list.at(-1) : list[0])?.focus();
  }
}

// ------------------------------------------------------------------ badges de statut
const BADGES: Record<string, [string, string]> = {
  // orientations
  CREATED: ['badge-neutral', 'Créée'],
  RECEIVED: ['badge-pending', 'Reçue'],
  CONFIRMED: ['badge-success', 'Confirmée'],
  CLOSED: ['badge-info', 'Clôturée'],
  // étapes
  DONE: ['badge-success', 'Fait'],
  UPCOMING: ['badge-info', 'À venir'],
  TO_PLAN: ['badge-warn', 'À planifier'],
  LATER: ['badge-neutral', 'Plus tard'],
  // tâches
  TODO: ['badge-warn', 'À faire'],
  PLANNED: ['badge-pending', 'Planifiée'],
  // contenus
  DRAFT: ['badge-warn', 'À valider'],
  VALIDATED: ['badge-success', 'Validé'],
  POSTPONED: ['badge-pending', 'Report demandé'],
  NOT_DONE: ['badge-neutral', 'Non effectué'],
  CANCELLED: ['badge-neutral', 'Annulé'],
  TO_CONFIRM: ['badge-warn', 'Non confirmé'],
  // naissance / état civil
  REGISTERED: ['badge-neutral', 'Enregistrée'],
  SENT: ['badge-pending', 'Transmise à la mairie'],
  INCOMPLETE: ['badge-warn', 'Informations à compléter'],
  PROCESSING: ['badge-pending', 'En cours de traitement'],
  // demandes
  NEW: ['badge-warn', 'Nouvelle'],
  IN_PROGRESS: ['badge-pending', 'En cours'],
  RESOLVED: ['badge-success', 'Traitée'],
  // comptes
  ACTIVE: ['badge-success', 'Actif'],
  INACTIVE: ['badge-neutral', 'Inactif'],
};

@Component({
  selector: 'nk-status',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span class="badge" [class]="'badge ' + cls()">{{ label() || text() }}</span>`,
})
export class StatusBadge {
  readonly status = input.required<string>();
  readonly label = input<string>('');
  protected readonly cls = computed(() => BADGES[this.status()]?.[0] ?? 'badge-neutral');
  protected readonly text = computed(() => BADGES[this.status()]?.[1] ?? this.status());
}

// ------------------------------------------------------------------ carte statistique
@Component({
  selector: 'nk-stat',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div class="stat-card">
    <div class="stat-value">{{ value() ?? '—' }}</div>
    <div class="stat-label">{{ label() }}</div>
    <div class="stat-sub">{{ sub() }}</div>
  </div>`,
})
export class Stat {
  readonly label = input('');
  readonly value = input<string | number | null | undefined>(null);
  readonly sub = input('');
}

// ------------------------------------------------------------------ en-tête de page
@Component({
  selector: 'nk-page-header',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div class="page-header">
    <div><h1 class="page-title">{{ title() }}</h1><div class="page-subtitle">{{ subtitle() }}</div></div>
    <div class="row"><ng-content /></div>
  </div>`,
})
export class PageHeader {
  readonly title = input('');
  readonly subtitle = input('');
}

// ------------------------------------------------------------------ date lisible d'un coup d'œil
/** Jour en grand, mois et heure dessous ; « À fixer » sans date ; couleur mangue si c'est aujourd'hui ou demain. */
@Component({
  selector: 'nk-date',
  imports: [DatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span class="date-pill" [class.soon]="soon()">
    @if (date(); as d) { <b>{{ d | date: 'd' }}</b><span>{{ d | date: (otherYear() ? 'MMM y' : 'MMM') }}</span> } @else { <span>À fixer</span> }
    @if (time(); as t) { <span class="at">{{ t.slice(0, 5) }}</span> }</span>`,
  host: { style: 'display:inline-flex;flex:none' },
})
export class DateBlock {
  readonly date = input<string | null | undefined>(null);
  readonly time = input<string | null | undefined>(null);
  /** Rendez-vous encore à venir : seul cas où la couleur attire l'œil. */
  readonly highlight = input(false);
  protected readonly otherYear = computed(() => (this.date() ?? '').slice(0, 4) !== todayIso().slice(0, 4));
  protected readonly soon = computed(() => this.highlight() && !!this.date() && this.date()! >= todayIso() && this.date()! <= addDaysIso(1));
}

// ------------------------------------------------------------------ chargement, erreur ou liste vide
@Component({
  selector: 'nk-empty',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div class="empty"><div class="tile"><nk-icon [name]="icon()" [size]="22" /></div><span>{{ message() }}</span></div>`,
})
export class Empty {
  private readonly load = inject(LoadState);
  private readonly off = inject(OfflineService);
  readonly text = input('Rien à afficher pour le moment.');
  readonly icon = input('info');
  /** Ne dit « aucun… » que si la lecture a réussi. */
  protected readonly message = computed(() => this.load.loading() ? 'Chargement…'
    : !this.load.failed() ? this.text()
    : this.off.offline() ? 'Pas encore disponible hors connexion. Ouvrez cette page une fois avec internet.'
    : "Rien à afficher : des informations n'ont pas pu être chargées.");
}

/** Date courte « 20 nov. » ou « — ». */
export function shortDate(d: string | null | undefined, pipe: DatePipe): string {
  return d ? (pipe.transform(d, 'd MMM', undefined, 'fr-FR') ?? '') : '—';
}

export function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function addDaysIso(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

@Component({
  selector: 'nk-confirm-host',
  imports: [Modal],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `@if (svc.current(); as c) {
    <nk-modal title="Confirmation" (closed)="svc.answer(false)">
      <p>{{ c.text }}</p>
      <div foot class="row"><button class="btn btn-secondary" (click)="svc.answer(false)">Annuler</button>
        <button class="btn" [class.btn-danger]="c.danger" [class.btn-primary]="!c.danger" (click)="svc.answer(true)">{{ c.ok }}</button></div>
    </nk-modal>
  }`,
})
export class ConfirmHost {
  constructor(public svc: ConfirmService) {}
}
