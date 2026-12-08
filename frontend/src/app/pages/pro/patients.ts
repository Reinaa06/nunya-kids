import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ApiService, errorMessage } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { Patient, SlotSuggestions } from '../../core/models';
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
  styles: `.toolbar{display:flex;gap:12px;flex-wrap:wrap;align-items:flex-end;margin-bottom:12px} .toolbar .form-group{margin:0;min-width:220px}
    .slots{display:flex;flex-wrap:wrap;gap:8px;margin:6px 0 12px}`,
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
        <div class="form-group"><label for="a5">Durée</label>
          <select id="a5" [ngModel]="f.duration" (ngModelChange)="f.duration = +$event; loadSlots(p)">
            @for (d of durations; track d) { <option [ngValue]="d">{{ d }} min</option> }</select></div>
        <div class="form-group"><label for="a2">Date</label><input id="a2" type="date" [min]="today" [ngModel]="f.date" (ngModelChange)="f.date = $event; loadSlots(p)"></div>
        <div class="form-group"><label for="a3">Heure</label><input id="a3" type="time" [(ngModel)]="f.time"></div>
        <div class="form-group full"><label for="a4">Lieu</label><input id="a4" [(ngModel)]="f.place" [placeholder]="auth.user()?.structure?.name ?? ''"></div>
      </div>
      <div aria-live="polite">
        <b class="small">{{ slots()?.date ? 'Créneaux libres ce jour-là' : 'Prochains créneaux libres' }}</b>
        @if (slotsLoading()) { <p class="small muted">Recherche des créneaux…</p> }
        @else if (slotsError()) { <p class="small muted">{{ slotsError() }}</p> }
        @else if (slots(); as s) {
          @if (s.note) { <p class="small muted">{{ s.note }}</p> }
          <div class="slots" role="group" aria-label="Créneaux proposés">
            @for (x of s.slots; track x.date + x.start) {
              <button type="button" class="chip" [class.sel]="f.date === x.date && f.time === x.start" [attr.aria-pressed]="f.date === x.date && f.time === x.start"
                (click)="pick(x)">{{ s.date ? '' : (x.date | date: 'EEE d MMM') + ' · ' }}{{ x.start }} – {{ x.end }}</button>
            } @empty { @if (!s.note) { <span class="small muted">Plus de créneau libre ce jour-là : choisissez une autre date.</span> } }
          </div>
          @if (s.busy.length) { <p class="small muted">Déjà pris : @for (b of s.busy; track $index) { {{ b.start }} – {{ b.end }} ({{ b.label }}){{ $last ? '' : ', ' }} }</p> }
          <p class="small muted">Journée {{ s.settings.start }} – {{ s.settings.end }}, {{ s.settings.buffer }} min de battement entre deux rendez-vous, pas de rendez-vous le {{ s.settings.closed }}.</p>
        }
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
  protected f = { title: '', date: '', time: '09:00', place: '', duration: 60 };
  protected readonly durations = [30, 45, 60, 90];
  protected readonly slots = signal<SlotSuggestions | null>(null);
  protected readonly slotsLoading = signal(false);
  protected readonly slotsError = signal('');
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
    this.f = { title: p.child.stage === 'GROSSESSE' ? 'Consultation prénatale' : 'Consultation de suivi', date: '', time: '', place: '', duration: 60 };
    this.error.set('');
    this.planning.set(p);
    this.loadSlots(p, true);
  }

  /** Créneaux libres (algorithme du serveur : sans chevauchement, 15 min de battement, jamais le dimanche). */
  protected loadSlots(p: Patient, prefill = false) {
    this.slotsLoading.set(true);
    this.slotsError.set('');
    this.api.patientSlots(p.child_id, { date: this.f.date || undefined, duration: this.f.duration }).subscribe({
      next: (s) => {
        this.slotsLoading.set(false);
        this.slots.set(s);
        // Le premier créneau libre est proposé d'office ; la sage-femme peut en choisir un autre.
        if (prefill && s.slots[0]) this.pick(s.slots[0]);
      },
      error: () => { this.slotsLoading.set(false); this.slots.set(null); this.slotsError.set('Créneaux indisponibles pour le moment : choisissez l’heure, les chevauchements seront vérifiés à l’envoi.'); },
    });
  }

  protected pick(x: { date: string; start: string }) { this.f.date = x.date; this.f.time = x.start; }

  protected plan(p: Patient) {
    if (!p.conversation) return;
    this.busy.set(true);
    this.error.set('');
    const category = p.child.stage === 'GROSSESSE' ? 'PRENATAL' : 'CONSULTATION';
    this.api.proposeAppointment(p.conversation, { title: this.f.title.trim(), category, date: this.f.date, time: this.f.time || null, place: this.f.place.trim(), duration: this.f.duration }).subscribe({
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
