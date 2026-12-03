import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ApiService, errorMessage } from '../../core/api.service';
import { Category, Step } from '../../core/models';
import { Icon } from '../../shared/icon';
import { ConfirmService, Empty, Modal, PageHeader, StatusBadge, ToastService, todayIso } from '../../shared/ui';
import { FamilyStore } from './family.store';
import { de } from '../../shared/text';

export const CATEGORY_OPTIONS: { value: Category; label: string }[] = [
  { value: 'CONSULTATION', label: 'Consultation' },
  { value: 'VACCINATION', label: 'Vaccination' },
  { value: 'NUTRITION', label: 'Nutrition' },
  { value: 'EVEIL', label: 'Éveil' },
  { value: 'PRESCOLAIRE', label: 'Préscolaire' },
];

export function categoryIcon(c: string): string {
  return ({ PROFIL: 'baby', CONSULTATION: 'heart', VACCINATION: 'shield', NUTRITION: 'leaf', EVEIL: 'sun',
    ORIENTATION: 'send', PRESCOLAIRE: 'school', PRENATAL: 'heart', NAISSANCE: 'baby', ETAT_CIVIL: 'clipboard',
    SOCIAL: 'family' } as Record<string, string>)[c] ?? 'calendar';
}

/** Statuts terminés (rien à faire) */
const CLOSED = ['DONE', 'CANCELLED', 'NOT_DONE'];

/** Fenêtre d'ajout / modification d'une étape par le parent. */
@Component({
  selector: 'nk-step-editor',
  imports: [FormsModule, Modal, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
  <nk-modal [title]="step() ? 'Modifier l’étape' : 'Ajouter un rendez-vous ou une étape'" (closed)="closed.emit()">
    @if (step()?.confirmed_by_professional) {
      <div class="alert alert-warn"><nk-icon name="lock" [size]="16" />
        <span>Étape fixée par un professionnel : seule sa réalisation peut être indiquée ici.</span></div>
    }
    <div class="form-group"><label for="s1">Intitulé</label>
      <input id="s1" [(ngModel)]="f.title" [disabled]="!!step()?.confirmed_by_professional" placeholder="Ex. : Atelier d'éveil au centre"></div>
    <div class="form-grid">
      <div class="form-group"><label for="s2">Catégorie</label>
        <select id="s2" [(ngModel)]="f.category" [disabled]="!!step()?.confirmed_by_professional">
          @for (o of categories; track o.value) { <option [value]="o.value">{{ o.label }}</option> }</select></div>
      <div class="form-group"><label for="s3">Date (facultative)</label>
        <input id="s3" type="date" [(ngModel)]="f.date" [disabled]="!!step()?.confirmed_by_professional"></div>
      <div class="form-group"><label for="s6">Heure (facultative)</label>
        <input id="s6" type="time" [(ngModel)]="f.time" [disabled]="!!step()?.confirmed_by_professional"></div>
      <div class="form-group"><label for="s7">Importance</label>
        <select id="s7" [(ngModel)]="f.priority" [disabled]="!!step()?.confirmed_by_professional">
          <option value="NORMALE">Normale</option><option value="HAUTE">Importante</option></select></div>
    </div>
    <div class="form-group"><label for="s4">Lieu</label>
      <input id="s4" [(ngModel)]="f.place" [disabled]="!!step()?.confirmed_by_professional" placeholder="Ex. : Centre de santé du quartier"></div>
    <div class="form-group"><label for="s5">Statut</label>
      <select id="s5" [(ngModel)]="f.status">
        <option value="TO_PLAN">À planifier</option><option value="UPCOMING">À venir</option>
        <option value="DONE">Fait</option><option value="LATER">Plus tard</option></select></div>
    <label class="check-line"><input type="checkbox" [(ngModel)]="f.with_reminder">
      Me rappeler la veille (message discret, sans information sur l'enfant).</label>
    @if (error()) { <div class="form-error" role="alert">{{ error() }}</div> }
    <div foot class="row">
      <button class="btn btn-secondary" (click)="closed.emit()">Annuler</button>
      <button class="btn btn-primary" [disabled]="busy()" (click)="save()">Enregistrer</button>
    </div>
  </nk-modal>`,
})
export class StepEditor {
  private readonly api = inject(ApiService);
  readonly childId = input.required<number>();
  readonly step = input<Step | null>(null);
  readonly defaults = input<Partial<Step>>({});
  readonly closed = output<void>();
  readonly saved = output<Step>();
  protected readonly categories = CATEGORY_OPTIONS;
  protected readonly error = signal('');
  protected readonly busy = signal(false);
  protected f = { title: '', category: 'EVEIL' as Category, date: '', time: '', priority: 'NORMALE', place: '', status: 'UPCOMING', with_reminder: true };

  constructor() {
    effect(() => {
      const s = this.step();
      const d = this.defaults();
      if (s) this.f = { title: s.title, category: s.category, date: s.date ?? '', time: (s.time ?? '').slice(0, 5), priority: s.priority ?? 'NORMALE', place: s.place, status: s.status, with_reminder: true };
      else this.f = { ...this.f, ...(d as object) } as typeof this.f;
    });
  }

  protected save() {
    this.error.set('');
    if (!this.f.title.trim()) { this.error.set('Indiquez un intitulé.'); return; }
    if (this.f.status === 'UPCOMING' && this.f.date && this.f.date < todayIso()) {
      this.error.set('Une étape « à venir » ne peut pas avoir une date passée. Choisissez « Fait » ou changez la date.');
      return;
    }
    this.busy.set(true);
    const s = this.step();
    const body: Record<string, unknown> = s?.confirmed_by_professional
      ? { status: this.f.status }
      : { ...this.f, date: this.f.date || null, time: this.f.time || null, child: this.childId() };
    const req = s ? this.api.updateStep(s.id, body) : this.api.addStep(body);
    req.subscribe({
      next: (r) => { this.busy.set(false); this.saved.emit(r); },
      error: (e) => { this.busy.set(false); this.error.set(errorMessage(e)); },
    });
  }
}

/** Parcours complet de l'enfant (chronologie). */
@Component({
  selector: 'nk-journey',
  imports: [DatePipe, RouterLink, Icon, PageHeader, StatusBadge, Empty, StepEditor],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
  <nk-page-header [title]="'Parcours ' + de(child()?.display_name)"
    subtitle="Étapes et rendez-vous saisis par vous ou confirmés par un professionnel autorisé">
    <button class="btn btn-primary btn-sm" (click)="openNew()"><nk-icon name="plus" [size]="14" /> Ajouter une étape</button>
  </nk-page-header>
  @if (store.children().length > 1) {
    <div class="child-switch">@for (c of store.children(); track c.id) {
      <button [class.sel]="c.id === child()?.id" (click)="store.select(c.id)">{{ c.display_name }}</button> }</div>
  }
  <div class="filters">
    @for (f of filters; track f.v) { <button class="chip" [class.sel]="filter() === f.v" (click)="filter.set(f.v)">{{ f.l }} ({{ count(f.v) }})</button> }
  </div>
  <div class="card"><div class="timeline">
    @for (s of visible(); track s.id) {
      <div class="tl-item">
        <div class="tile" style="width:38px;height:38px;margin:0;border-radius:10px"><nk-icon [name]="icon(s.category)" [size]="18" /></div>
        <div class="grow">
          <div class="row" style="gap:8px"><span class="tl-title">{{ s.title }}</span>
            @if (s.confirmed_by_professional) { <span class="badge badge-info">Confirmé par un professionnel</span> }
            @if (s.priority === 'HAUTE' && s.status !== 'DONE') { <span class="badge badge-warn">Important</span> }
            @if (s.needs_regularization) { <a class="badge badge-warn" routerLink="/famille/regulariser">Non confirmé · à régulariser</a> }
            @if (s.has_reminder && s.status !== 'DONE') { <span class="badge badge-neutral">Rappel</span> }</div>
          <div class="tl-desc">{{ s.place ? s.place + ' · ' : '' }}{{ s.note }}</div>
          <div class="tl-date">{{ s.category_label }} · {{ s.date ? (s.date | date: 'EEEE d MMMM y') : 'date à définir' }}{{ s.time ? ' · ' + s.time.slice(0, 5) : '' }}</div>
        </div>
        <div class="tl-actions">
          <nk-status [status]="s.status" />
          @if (canMark(s)) {
            <button class="btn btn-secondary btn-sm" (click)="markDone(s)"><nk-icon name="check" [size]="13" /> Fait</button>
          }
          @if (!locked(s)) {
            <button class="btn btn-ghost btn-sm" (click)="edit.set(s)">Modifier</button>
          }
          @if (!s.confirmed_by_professional && !locked(s)) {
            <button class="btn btn-ghost btn-sm" title="Supprimer" [attr.aria-label]="'Supprimer l’étape ' + s.title" (click)="remove(s)"><nk-icon name="trash" [size]="14" /></button>
          }
        </div>
      </div>
    } @empty { <nk-empty text="Aucune étape dans cette catégorie." /> }
  </div></div>
  <div class="alert alert-info"><nk-icon name="info" [size]="18" />
    <span>Les dates de vaccination et de consultation sont fixées par le centre de santé selon le calendrier officiel.
      NUNYA KIDS n'invente aucune date médicale.</span></div>
  @if (editorOpen() && child()) {
    <nk-step-editor [childId]="child()!.id" [step]="edit()" (closed)="close()" (saved)="onSaved()" />
  }`,
})
export class JourneyPage {
  protected readonly de = de;
  protected readonly store = inject(FamilyStore);
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);
  protected readonly child = this.store.selected;
  protected readonly steps = signal<Step[]>([]);
  protected readonly filter = signal<'ALL' | 'OPEN' | 'DONE'>('ALL');
  protected readonly edit = signal<Step | null>(null);
  protected readonly creating = signal(false);
  protected readonly editorOpen = computed(() => this.creating() || !!this.edit());
  protected readonly filters = [{ v: 'ALL' as const, l: 'Tout' }, { v: 'OPEN' as const, l: 'À faire' }, { v: 'DONE' as const, l: 'Réalisé' }];
  protected readonly visible = computed(() => {
    const f = this.filter();
    return this.steps().filter((s) => f === 'ALL' || (f === 'DONE' ? s.status === 'DONE' : !CLOSED.includes(s.status)));
  });
  /** Étapes gérées par un professionnel ou une démarche (naissance, état civil, orientation) */
  protected locked(s: Step) { return ['ORIENTATION', 'PROFIL', 'NAISSANCE', 'ETAT_CIVIL'].includes(s.category) || CLOSED.includes(s.status); }
  protected canMark(s: Step) { return !this.locked(s) && !s.needs_regularization; }
  protected readonly icon = categoryIcon;

  constructor() {
    this.store.load();
    effect(() => { const c = this.child(); if (c) this.reload(c.id); });
  }

  private reload(id = this.child()?.id) {
    if (id) this.api.steps(id).subscribe((s) => this.steps.set(s));
  }

  protected count(f: 'ALL' | 'OPEN' | 'DONE') {
    return this.steps().filter((s) => f === 'ALL' || (f === 'DONE' ? s.status === 'DONE' : !CLOSED.includes(s.status))).length;
  }

  protected openNew() { this.edit.set(null); this.creating.set(true); }
  protected close() { this.edit.set(null); this.creating.set(false); }
  protected onSaved() { this.close(); this.toast.ok('Parcours mis à jour.'); this.reload(); }

  protected markDone(s: Step) {
    const body: Record<string, unknown> = { status: 'DONE' };
    if (!s.date && !s.confirmed_by_professional) body['date'] = todayIso();
    this.api.updateStep(s.id, body).subscribe({
      next: () => { this.toast.ok(`« ${s.title} » marquée comme réalisée.`); this.reload(); },
      error: (e) => this.toast.error(errorMessage(e)),
    });
  }

  private readonly confirm = inject(ConfirmService);

  protected async remove(s: Step) {
    if (!(await this.confirm.ask(`Supprimer l'étape « ${s.title} » ?`, 'Supprimer'))) return;
    this.api.deleteStep(s.id).subscribe({
      next: () => { this.toast.ok('Étape supprimée.'); this.reload(); },
      error: (e) => this.toast.error(errorMessage(e)),
    });
  }
}

