import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ApiService, errorMessage } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { Patient } from '../../core/models';
import { Icon } from '../../shared/icon';
import { DateBlock, Empty, Modal, PageHeader, ToastService, todayIso } from '../../shared/ui';

/**
 * « Mes patientes » : les femmes (et bébés) dont la sage-femme connectée a accepté le suivi. La liste se met à jour
 * toute seule : une demande de suivi acceptée y ajoute la patiente, un déménagement y est signalé, un rendez-vous
 * fixé y apparaît. Numéro de suivi et quartier seulement : jamais de dossier médical.
 */
@Component({
  selector: 'nk-patients',
  imports: [DatePipe, FormsModule, RouterLink, DateBlock, Icon, Empty, Modal, PageHeader],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `.toolbar{display:flex;gap:12px;flex-wrap:wrap;align-items:flex-end;margin-bottom:12px} .toolbar .form-group{margin:0;min-width:220px}`,
  template: `
  <nk-page-header title="Mes patientes" [subtitle]="(auth.user()?.structure?.name ?? '') + ' · suivis acceptés, mis à jour automatiquement'" />
  <div class="toolbar">
    <div class="form-group"><label for="pf">Chercher (nom, numéro, quartier)</label><input id="pf" [ngModel]="q()" (ngModelChange)="q.set($event)"></div>
    <span class="muted small">{{ shown().length }} patiente{{ shown().length > 1 ? 's' : '' }}{{ moved() ? ' · ' + moved() + ' déménagement' + (moved() > 1 ? 's' : '') + ' signalé' + (moved() > 1 ? 's' : '') : '' }}</span>
  </div>
  <div class="card">
    @for (p of shown(); track p.child_id) {
      <div class="list-row">
        @if (p.next_appointment) { <nk-date [date]="p.next_appointment.date" [time]="p.next_appointment.time" /> }
        @else { <span class="tile tile-sm"><nk-icon name="heart" [size]="17" /></span> }
        <div class="grow">
          <div class="list-title">{{ p.mother_name }} · {{ p.child.label }}{{ p.pregnancy_month ? ' · ' + p.pregnancy_month + 'e mois' : ' · ' + p.child.age_label }}</div>
          <div class="list-sub">{{ p.quartier || 'Quartier non indiqué' }}{{ p.commune ? ', ' + p.commune : '' }}{{ p.since ? ' · suivie depuis le ' + (p.since | date: 'd MMM y') : '' }}</div>
          <div class="list-sub">{{ p.next_appointment ? 'Prochain rendez-vous : ' + p.next_appointment.title : 'Aucun rendez-vous à venir' }}</div>
          @if (p.moved_at) { <span class="badge badge-warn">Déménagement signalé le {{ p.moved_at | date: 'd MMM' }} · voir les messages</span> }
        </div>
        <div class="row">
          @if (p.conversation) {
            <a class="btn btn-secondary btn-sm" routerLink="/sagefemme/messages" [queryParams]="{ conversation: p.conversation }"><nk-icon name="chat" [size]="14" /> Messages</a>
            <button class="btn btn-primary btn-sm" (click)="open(p)"><nk-icon name="calendar" [size]="14" /> Planifier</button>
          }
          <button class="btn btn-ghost btn-sm" (click)="ending.set(p); endNote.set('')">Mettre fin au suivi</button>
        </div>
      </div>
    } @empty { <nk-empty [text]="loaded() ? 'Aucune patiente pour le moment : acceptez une demande de suivi dans « Demandes ».' : 'Chargement…'" icon="heart" /> }
  </div>
  <div class="alert alert-info"><nk-icon name="shield" [size]="18" />
    <span>Le rendez-vous s'ajoute à l'agenda de la famille avec un rappel la veille. Pas de diagnostic ni de prescription dans l'application.</span></div>

  @if (ending(); as p) {
    <nk-modal title="Mettre fin au suivi" (closed)="ending.set(null)">
      <p>{{ p.mother_name }} · {{ p.child.label }} ne figurera plus dans votre liste. La famille reçoit un message avec votre nom
        et peut choisir une autre structure de suivi.</p>
      <div class="form-group mt-3"><label for="e1">Message à la famille (facultatif)</label>
        <textarea id="e1" [ngModel]="endNote()" (ngModelChange)="endNote.set($event)" maxlength="300"
          placeholder="Par exemple : relais vers la maternité proche de votre nouveau domicile"></textarea>
        <small class="muted">Sans information médicale : le détail se donne en consultation.</small></div>
      @if (error()) { <div class="form-error" role="alert">{{ error() }}</div> }
      <div foot class="row"><button class="btn btn-secondary" (click)="ending.set(null)">Annuler</button>
        <button class="btn btn-danger" [disabled]="busy()" (click)="end(p)">Mettre fin au suivi</button></div>
    </nk-modal>
  }

  @if (planning(); as p) {
    <nk-modal title="Planifier un rendez-vous" (closed)="planning.set(null)">
      <p class="small muted">{{ p.mother_name }} · {{ p.child.label }} : le rendez-vous est envoyé dans la conversation et ajouté à son agenda.</p>
      <div class="form-grid">
        <div class="form-group"><label for="a1">Intitulé</label><input id="a1" [(ngModel)]="f.title" maxlength="120"></div>
        <div class="form-group"><label for="a2">Date</label><input id="a2" type="date" [min]="today" [(ngModel)]="f.date"></div>
        <div class="form-group"><label for="a3">Heure</label><input id="a3" type="time" [(ngModel)]="f.time"></div>
        <div class="form-group"><label for="a4">Lieu</label><input id="a4" [(ngModel)]="f.place" [placeholder]="auth.user()?.structure?.name ?? ''"></div>
      </div>
      @if (error()) { <div class="form-error" role="alert">{{ error() }}</div> }
      <div foot class="row"><button class="btn btn-secondary" (click)="planning.set(null)">Annuler</button>
        <button class="btn btn-primary" [disabled]="busy() || !f.date || !f.title.trim()" (click)="plan(p)">Ajouter à l'agenda de la famille</button></div>
    </nk-modal>
  }`,
})
export class PatientsPage {
  protected readonly auth = inject(AuthService);
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);
  protected readonly today = todayIso();
  protected readonly patients = signal<Patient[]>([]);
  protected readonly loaded = signal(false);
  protected readonly q = signal('');
  protected readonly planning = signal<Patient | null>(null);
  protected readonly ending = signal<Patient | null>(null);
  protected readonly endNote = signal('');
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected f = { title: '', date: '', time: '09:00', place: '' };
  protected readonly shown = computed(() => {
    const q = this.q().trim().toLowerCase();
    return this.patients().filter((p) => !q || [p.mother_name, p.child.label, p.quartier, p.commune].some((x) => (x ?? '').toLowerCase().includes(q)));
  });
  protected readonly moved = computed(() => this.patients().filter((p) => p.moved_at).length);

  constructor() { this.reload(); }

  private reload() {
    this.api.patients().subscribe({ next: (p) => { this.patients.set(p); this.loaded.set(true); }, error: () => this.loaded.set(true) });
  }

  protected end(p: Patient) {
    this.busy.set(true);
    this.error.set('');
    this.api.endFollowUp(p.child_id, this.endNote().trim()).subscribe({
      next: (r) => {
        this.busy.set(false);
        this.ending.set(null);
        if ((r as { pending?: boolean }).pending) { this.toast.queued('Fin du suivi gardée sur le téléphone : elle partira au retour du réseau.'); return; }
        this.toast.ok('Suivi terminé : la famille est prévenue.');
        this.reload();
      },
      error: (e) => { this.busy.set(false); this.error.set(errorMessage(e)); },
    });
  }

  protected open(p: Patient) {
    this.f = { title: p.child.stage === 'GROSSESSE' ? 'Consultation prénatale' : 'Consultation de suivi', date: '', time: '09:00', place: '' };
    this.error.set('');
    this.planning.set(p);
  }

  protected plan(p: Patient) {
    if (!p.conversation) return;
    this.busy.set(true);
    this.error.set('');
    const category = p.child.stage === 'GROSSESSE' ? 'PRENATAL' : 'CONSULTATION';
    this.api.proposeAppointment(p.conversation, { title: this.f.title.trim(), category, date: this.f.date, time: this.f.time || null, place: this.f.place.trim() }).subscribe({
      next: (r) => {
        this.busy.set(false);
        this.planning.set(null);
        if ((r as { pending?: boolean }).pending) { this.toast.queued('Rendez-vous gardé sur le téléphone : il partira au retour du réseau.'); return; }
        this.toast.ok('Rendez-vous ajouté à l’agenda de la famille. Rappel programmé la veille.');
        this.reload();
      },
      error: (e) => { this.busy.set(false); this.error.set(errorMessage(e)); },
    });
  }
}
