import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, Injectable, computed, input, output, signal } from '@angular/core';
import { environment } from '../../environments/environment';
import { Icon } from './icon';

// ------------------------------------------------------------------ notifications
export interface Toast { id: number; text: string; kind: 'ok' | 'err' | 'info'; }

@Injectable({ providedIn: 'root' })
export class ToastService {
  readonly toasts = signal<Toast[]>([]);
  private n = 0;
  show(text: string, kind: Toast['kind'] = 'ok') {
    const t = { id: ++this.n, text, kind };
    this.toasts.update((l) => [...l, t]);
    setTimeout(() => this.toasts.update((l) => l.filter((x) => x.id !== t.id)), 4200);
  }
  ok(text: string) { this.show(text, 'ok'); }
  error(text: string) { this.show(text, 'err'); }
}

@Component({
  selector: 'nk-toasts',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div class="toasts" aria-live="polite">
    @for (t of svc.toasts(); track t.id) {
      <div class="toast" [class.ok]="t.kind === 'ok'" [class.err]="t.kind === 'err'">
        <nk-icon [name]="t.kind === 'err' ? 'alert' : 'check'" [size]="16" /> {{ t.text }}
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
  template: `<div class="modal-backdrop" (click)="closed.emit()">
    <div class="modal" role="dialog" aria-modal="true" [attr.aria-label]="title()" (click)="$event.stopPropagation()">
      <div class="modal-head"><h3>{{ title() }}</h3>
        <button class="btn btn-ghost" (click)="closed.emit()" aria-label="Fermer"><nk-icon name="x" /></button></div>
      <div class="modal-body"><ng-content /></div>
      <div class="modal-foot"><ng-content select="[foot]" /></div>
    </div>
  </div>`,
})
export class Modal {
  readonly title = input('');
  readonly closed = output<void>();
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
  template: `<div class="stat-card" [class]="'stat-card ' + color()">
    <div class="stat-label">{{ label() }}</div>
    <div class="stat-value">{{ value() ?? '—' }}</div>
    <div class="stat-sub">{{ sub() }}</div>
  </div>`,
})
export class Stat {
  readonly label = input('');
  readonly value = input<string | number | null | undefined>(null);
  readonly sub = input('');
  readonly color = input<'blue' | 'teal' | 'green' | 'ind'>('blue');
}

// ------------------------------------------------------------------ en-tête de page
@Component({
  selector: 'nk-page-header',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div class="page-header">
    <div><div class="page-title">{{ title() }}</div><div class="page-subtitle">{{ subtitle() }}</div></div>
    <div class="row"><ng-content />@if (demo) { <span class="demo-chip">Données fictives</span> }</div>
  </div>`,
})
export class PageHeader {
  protected readonly demo = environment.demo;
  readonly title = input('');
  readonly subtitle = input('');
}

// ------------------------------------------------------------------ chargement / vide
@Component({
  selector: 'nk-empty',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div class="empty"><div class="tile"><nk-icon [name]="icon()" [size]="22" /></div>{{ text() }}</div>`,
})
export class Empty {
  readonly text = input('Rien à afficher pour le moment.');
  readonly icon = input('info');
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
      <p style="font-size:13.5px;line-height:1.6">{{ c.text }}</p>
      <div foot class="row"><button class="btn btn-secondary" (click)="svc.answer(false)">Annuler</button>
        <button class="btn" [class.btn-danger]="c.danger" [class.btn-primary]="!c.danger" (click)="svc.answer(true)">{{ c.ok }}</button></div>
    </nk-modal>
  }`,
})
export class ConfirmHost {
  constructor(public svc: ConfirmService) {}
}
