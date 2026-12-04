import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { environment } from '../../../environments/environment';
import { ApiService, errorMessage } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { Category, ProDashboard, Referral, Step, Structure } from '../../core/models';
import { Icon } from '../../shared/icon';
import { Empty, Modal, PageHeader, Stat, StatusBadge, ToastService, todayIso } from '../../shared/ui';
import { CATEGORY_OPTIONS } from '../famille/journey';

// =========================================================================== orientations (centre de santé)
@Component({
  selector: 'nk-sante-referrals',
  imports: [DatePipe, FormsModule, Icon, PageHeader, Stat, StatusBadge, Empty, Modal],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
  <nk-page-header title="Orientations" [subtitle]="(auth.user()?.structure?.name ?? '') + ' · vous ne voyez que les orientations qui vous concernent'" />
  <div class="stats-grid">
    <nk-stat label="Créées" color="blue" [value]="s()['sent_month']" sub="ce mois-ci" />
    <nk-stat label="Reçues" color="teal" [value]="s()['sent_received']" sub="par le service destinataire" />
    <nk-stat label="Confirmées" color="green" [value]="s()['sent_confirmed']" sub="prise en charge confirmée" />
    <nk-stat label="À relancer" color="ind" [value]="s()['sent_to_follow_up']" sub="sans retour depuis 3 jours" />
  </div>
  <div class="card">
    <div class="card-header"><span class="card-title">Liste des orientations</span>
      <div class="filters">@for (f of filters; track f.v) {
        <button class="chip" [class.sel]="filter() === f.v" (click)="filter.set(f.v)">{{ f.l }}</button> }</div></div>
    <div class="card-body"><table>
      <thead><tr><th>Réf.</th><th>Enfant</th><th>Orienté vers</th><th class="hide-sm">Motif</th><th>Créée le</th><th>Statut</th><th></th></tr></thead>
      <tbody>
        @for (r of visible(); track r.id) {
          <tr><td class="mono">{{ r.reference }}</td><td>{{ r.child.label }} · {{ r.child.age_label }}</td>
            <td>{{ r.to_structure.name }}</td><td class="hide-sm">{{ r.reason }}</td>
            <td>{{ r.created_at | date: 'd MMM' }}</td><td><nk-status [status]="r.status" /></td>
            <td><button class="btn btn-ghost btn-sm" (click)="detail.set(r)">Voir</button></td></tr>
        } @empty { <tr><td colspan="7"><nk-empty text="Aucune orientation." /></td></tr> }
      </tbody></table></div>
  </div>
  <div class="two-col">
    <div class="card">
      <div class="card-header"><span class="card-title">Créer une fiche d’orientation minimale</span></div>
      <form class="card-form" (ngSubmit)="create()">
        <div class="form-grid">
          <div class="form-group"><label for="o1">Enfant (numéro de profil)</label>
            <input id="o1" name="code" [(ngModel)]="form.child_code" placeholder="Ex. : 014" required></div>
          <div class="form-group"><label for="o2">Service destinataire</label>
            <select id="o2" name="to" [(ngModel)]="form.to_structure_id" required>
              @for (st of targets(); track st.id) { <option [ngValue]="st.id">{{ st.name }}</option> }</select></div>
          <div class="form-group full"><label for="o3">Motif (court, sans donnée de diagnostic)</label>
            <textarea id="o3" name="reason" [(ngModel)]="form.reason" maxlength="160" required></textarea>
            <span class="small muted">{{ form.reason.length }}/160 caractères</span></div>
        </div>
        @if (error()) { <div class="form-error" role="alert" style="margin-top:12px">{{ error() }}</div> }
        <div class="form-actions"><button type="button" class="btn btn-secondary" (click)="resetForm()">Annuler</button>
          <button class="btn btn-primary" type="submit" [disabled]="busy()"><nk-icon name="send" [size]="14" /> Envoyer l’orientation</button></div>
      </form>
    </div>
    <div class="card">
      <div class="card-header"><span class="card-title">Cadre de partage</span></div>
      <div class="checklist">
        <div class="check-item"><span class="chk ok"><nk-icon name="check" [size]="13" /></span>Consentement du parent vérifié avant l'envoi</div>
        <div class="check-item"><span class="chk ok"><nk-icon name="check" [size]="13" /></span>Données strictement nécessaires : numéro, âge, motif court</div>
        <div class="check-item"><span class="chk ok"><nk-icon name="check" [size]="13" /></span>Accès journalisé</div>
        <div class="check-item"><span class="chk ok"><nk-icon name="check" [size]="13" /></span>Aucun diagnostic partagé</div>
        <div class="check-item"><span class="chk pending"><nk-icon name="clock" [size]="13" /></span>La famille est prévenue et voit où se rendre</div>
      </div>
      @if (demo) { <div class="card-pad small muted">Essayez le numéro <span class="mono">014</span> (Ama, consentement accordé).</div> }
    </div>
  </div>
  @if (detail(); as r) {
    <nk-modal [title]="'Orientation ' + r.reference" (closed)="detail.set(null)">
      <div class="row"><nk-status [status]="r.status" [label]="r.status_label" /><span class="muted small">créée par {{ r.created_by_name }}</span></div>
      <div class="list-sub"><b>Enfant :</b> {{ r.child.label }} · {{ r.child.age_label }}</div>
      <div class="list-sub"><b>De :</b> {{ r.from_structure.name }} → <b>vers :</b> {{ r.to_structure.name }}</div>
      <div class="list-sub"><b>Motif :</b> {{ r.reason }}</div>
      <div class="ref-steps" style="padding:0">
        <div class="check-item"><span class="chk ok"><nk-icon name="check" [size]="13" /></span>Créée · {{ r.created_at | date: 'd MMM y, HH:mm' }}</div>
        <div class="check-item"><span class="chk" [class]="'chk ' + (r.received_at ? 'ok' : 'wait')"><nk-icon [name]="r.received_at ? 'check' : 'clock'" [size]="13" /></span>Reçue {{ r.received_at ? '· ' + (r.received_at | date: 'd MMM y, HH:mm') : '' }}</div>
        <div class="check-item"><span class="chk" [class]="'chk ' + (r.confirmed_at ? 'ok' : 'wait')"><nk-icon [name]="r.confirmed_at ? 'check' : 'clock'" [size]="13" /></span>Prise en charge confirmée {{ r.confirmed_at ? '· ' + (r.confirmed_at | date: 'd MMM y, HH:mm') : '' }}</div>
      </div>
      <div foot class="row"><button class="btn btn-secondary" (click)="detail.set(null)">Fermer</button></div>
    </nk-modal>
  }`,
})
export class SanteReferralsPage {
  protected readonly demo = environment.demo;
  protected readonly auth = inject(AuthService);
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);
  protected readonly dash = signal<ProDashboard | null>(null);
  protected readonly s = computed(() => this.dash()?.stats ?? {});
  protected readonly referrals = signal<Referral[]>([]);
  protected readonly structures = signal<Structure[]>([]);
  protected readonly targets = computed(() => this.structures().filter((x) => x.id !== this.auth.user()?.structure?.id && x.kind !== 'COMMUNAUTAIRE' && x.kind !== 'SANTE'));
  protected readonly filter = signal('');
  protected readonly filters = [{ v: '', l: 'Toutes' }, { v: 'CREATED', l: 'Créées' }, { v: 'RECEIVED', l: 'Reçues' }, { v: 'CONFIRMED', l: 'Confirmées' }];
  protected readonly visible = computed(() => this.referrals().filter((r) => !this.filter() || r.status === this.filter() || (this.filter() === 'CONFIRMED' && r.status === 'CLOSED')));
  protected readonly detail = signal<Referral | null>(null);
  protected readonly error = signal('');
  protected readonly busy = signal(false);
  protected form = { child_code: '', to_structure_id: 0, reason: "Activité d'éveil recommandée." };

  constructor() {
    this.reload();
    this.api.structures().subscribe((s) => {
      this.structures.set(s);
      this.form.to_structure_id = this.targets()[0]?.id ?? 0;
    });
  }
  private reload() {
    this.api.proDashboard().subscribe((d) => this.dash.set(d));
    this.api.referrals().subscribe((r) => this.referrals.set(r));
  }
  protected resetForm() {
    this.form = { child_code: '', to_structure_id: this.targets()[0]?.id ?? 0, reason: "Activité d'éveil recommandée." };
    this.error.set('');
  }
  protected create() {
    this.error.set('');
    this.busy.set(true);
    this.api.createReferral(this.form).subscribe({
      next: (r) => {
        this.busy.set(false);
        this.toast.ok(`Orientation ${r.reference} envoyée à ${r.to_structure.name}. La famille est prévenue.`);
        this.resetForm();
        this.reload();
      },
      error: (e) => { this.busy.set(false); this.error.set(errorMessage(e)); },
    });
  }
}

// =========================================================================== rendez-vous (centre de santé)
@Component({
  selector: 'nk-sante-appointments',
  imports: [DatePipe, FormsModule, Icon, PageHeader, StatusBadge, Empty],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
  <nk-page-header [title]="midwife ? 'Consultations prénatales' : 'Rendez-vous'" [subtitle]="midwife ? 'Rendez-vous fixés par la sage-femme · la maman reçoit un rappel discret la veille' : 'Rendez-vous fixés par le centre de santé · la famille reçoit un rappel discret la veille'" />
  <div class="two-col">
    <div class="card">
      <div class="card-header"><span class="card-title">{{ scope() === 'today' ? 'Rendez-vous du jour' : 'Tous les rendez-vous' }}</span>
        <div class="filters"><button class="chip" [class.sel]="scope() === 'today'" (click)="scope.set('today')">Aujourd'hui</button>
          <button class="chip" [class.sel]="scope() === 'all'" (click)="scope.set('all')">Tous</button></div></div>
      @for (a of visible(); track a.id) {
        <div class="list-row"><span class="date-pill">{{ a.date | date: 'd MMM' }}@if (a.time) {<br>{{ a.time.slice(0, 5) }}}</span>
          <div class="grow"><div class="list-title">{{ a.child_info?.label }} · {{ a.child_info?.age_label }}</div>
            <div class="list-sub">{{ a.title }}</div></div>
          @if (a.needs_regularization) { <nk-status status="TO_CONFIRM" /> } @else { <nk-status [status]="a.status" [label]="a.status_label" /> }
          @if (a.status === 'UPCOMING' || a.status === 'CONFIRMED') { <button class="btn btn-secondary btn-sm" (click)="done(a)"><nk-icon name="check" [size]="13" /> Réalisé</button> }
        </div>
      } @empty { <nk-empty text="Aucun rendez-vous." icon="calendar" /> }
    </div>
    <div class="card">
      <div class="card-header"><span class="card-title">Fixer ou confirmer un rendez-vous</span></div>
      <form class="card-form" (ngSubmit)="create()">
        <div class="form-grid">
          <div class="form-group"><label for="a1">{{ midwife ? 'Suivi de grossesse (numéro)' : 'Enfant (numéro de profil)' }}</label>
            <input id="a1" name="code" [(ngModel)]="form.child_code" [placeholder]="midwife ? 'Ex. : 025' : 'Ex. : 007'" required></div>
          <div class="form-group"><label for="a2">Type</label>
            <select id="a2" name="cat" [(ngModel)]="form.category" (ngModelChange)="form.title = titleFor($event)">
              @for (o of categories; track o.value) { <option [value]="o.value">{{ o.label }}</option> }</select></div>
          <div class="form-group full"><label for="a3">Intitulé visible par la famille</label>
            <input id="a3" name="title" [(ngModel)]="form.title" required></div>
          <div class="form-group"><label for="a4">Date</label>
            <input id="a4" name="date" type="date" [min]="today" [(ngModel)]="form.date" required></div>
          <div class="form-group"><label for="a6">Heure</label>
            <input id="a6" name="time" type="time" [(ngModel)]="form.time"></div>
          <div class="form-group"><label for="a7">Importance</label>
            <select id="a7" name="prio" [(ngModel)]="form.priority"><option value="NORMALE">Normale</option><option value="HAUTE">Importante</option></select></div>
          <div class="form-group"><label for="a5">Note (sans donnée médicale)</label>
            <input id="a5" name="note" [(ngModel)]="form.note" placeholder="Ex. : venir avec le carnet"></div>
        </div>
        @if (error()) { <div class="form-error" role="alert" style="margin-top:12px">{{ error() }}</div> }
        <div class="form-actions"><button class="btn btn-primary" type="submit" [disabled]="busy()">Enregistrer le rendez-vous</button></div>
      </form>
      <div class="card-pad small muted" style="padding-top:0">Le rendez-vous apparaît dans le parcours de l'enfant, marqué
        « confirmé par un professionnel ». Le parent ne peut pas en modifier la date.</div>
    </div>
  </div>`,
})
export class SanteAppointmentsPage {
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);
  /** La sage-femme fixe les consultations prénatales ; le centre de santé les rendez-vous de l'enfant. */
  protected readonly midwife = inject(AuthService).user()?.role === 'SAGE_FEMME';
  protected readonly categories = this.midwife
    ? [{ value: 'PRENATAL' as Category, label: 'Suivi de grossesse' }]
    : [...CATEGORY_OPTIONS.filter((c) => c.value === 'CONSULTATION' || c.value === 'VACCINATION' || c.value === 'NUTRITION'), { value: 'PRENATAL' as Category, label: 'Suivi de grossesse' }];
  protected readonly today = todayIso();
  protected readonly items = signal<Step[]>([]);
  protected readonly scope = signal<'today' | 'all'>('all');
  protected readonly visible = computed(() => this.items().filter((a) => this.scope() === 'all' || a.date === this.today));
  protected readonly error = signal('');
  protected readonly busy = signal(false);
  protected form = this.blank();

  constructor() { this.reload(); }
  private blank() {
    const category = this.midwife ? 'PRENATAL' : 'CONSULTATION';
    return { child_code: '', category, title: this.titleFor(category), date: '', time: '', priority: 'NORMALE', note: '' };
  }
  private reload() { this.api.appointments().subscribe((a) => this.items.set(a)); }
  protected titleFor(c: string) {
    return ({ CONSULTATION: 'Consultation de suivi', VACCINATION: 'Vaccination selon le calendrier officiel', NUTRITION: 'Séance conseil nutrition', PRENATAL: 'Consultation prénatale' } as Record<string, string>)[c] ?? '';
  }
  protected create() {
    this.error.set('');
    this.busy.set(true);
    this.api.createAppointment({ ...this.form, time: this.form.time || null }).subscribe({
      next: (s) => {
        this.busy.set(false);
        this.toast.ok(`Rendez-vous enregistré pour ${s.child_info?.label}. Rappel programmé la veille.`);
        this.form = this.blank();
        this.reload();
      },
      error: (e) => { this.busy.set(false); this.error.set(errorMessage(e)); },
    });
  }
  protected done(a: Step) {
    this.api.updateAppointment(a.id, { status: 'DONE' }).subscribe({
      next: () => { this.toast.ok('Rendez-vous marqué comme réalisé.'); this.reload(); },
      error: (e) => this.toast.error(errorMessage(e)),
    });
  }
}
