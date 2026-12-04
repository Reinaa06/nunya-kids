import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { environment } from '../../../environments/environment';
import { ApiService, errorMessage } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { CommunityTask, ProDashboard, Referral } from '../../core/models';
import { Icon } from '../../shared/icon';
import { Empty, PageHeader, Stat, StatusBadge, ToastService } from '../../shared/ui';

/**
 * Orientations reçues par une structure (préscolaire ou service social).
 * Le service accuse réception, confirme la prise en charge puis clôture.
 */
@Component({
  selector: 'nk-inbox',
  imports: [DatePipe, Icon, PageHeader, Stat, StatusBadge, Empty],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
  <nk-page-header title="Orientations reçues" [subtitle]="(auth.user()?.structure?.name ?? '') + ' · ' + subtitle()" />
  <div class="stats-grid">
    <nk-stat label="Reçues" color="blue" [value]="s()['in_week']" sub="ces 7 derniers jours" />
    <nk-stat label="À confirmer" color="teal" [value]="s()['in_to_confirm']" [sub]="kind() === 'social' ? 'à examiner' : 'accueil à confirmer'" />
    <nk-stat label="Confirmées" color="green" [value]="s()['in_confirmed']" [sub]="kind() === 'social' ? 'accompagnement ouvert' : 'enfants accueillis'" />
    @if (kind() === 'social') {
      <nk-stat label="Consentements" color="ind" [value]="(s()['consent_rate'] ?? 100) + ' %'" sub="enregistrés avant partage" />
    } @else {
      <nk-stat label="Délai moyen" color="ind" [value]="s()['avg_delay_days'] !== null && s()['avg_delay_days'] !== undefined ? s()['avg_delay_days'] + ' j' : '—'" sub="création → confirmation" />
    }
  </div>
  <div class="card">
    <div class="card-header"><span class="card-title">Orientations à traiter</span>
      <div class="filters">@for (f of filters; track f.v) {
        <button class="chip" [class.sel]="filter() === f.v" (click)="filter.set(f.v)">{{ f.l }}</button> }</div></div>
    <div class="card-body"><table>
      <thead><tr><th>Réf.</th><th>Enfant</th><th>{{ kind() === 'social' ? 'Nature de la demande' : 'Motif' }}</th><th class="hide-sm">De</th><th>Reçue le</th><th>Statut</th><th>Action</th></tr></thead>
      <tbody>
        @for (r of visible(); track r.id) {
          <tr><td class="mono">{{ r.reference }}</td><td>{{ r.child.label }} · {{ r.child.age_label }}</td>
            <td>{{ r.reason }}</td><td class="hide-sm">{{ r.from_structure.name }}</td>
            <td>{{ r.created_at | date: 'd MMM' }}</td><td><nk-status [status]="r.status" /></td>
            <td>
              @switch (r.status) {
                @case ('CREATED') { <button class="btn btn-secondary btn-sm" (click)="act(r, 'receive')">Accuser réception</button> }
                @case ('RECEIVED') { <button class="btn btn-primary btn-sm" (click)="act(r, 'confirm')"><nk-icon name="check" [size]="13" /> {{ kind() === 'social' ? 'Confirmer la prise en charge' : 'Confirmer l’accueil' }}</button> }
                @case ('CONFIRMED') { <button class="btn btn-ghost btn-sm" (click)="act(r, 'close')">Clôturer</button> }
                @default { <span class="muted small">Terminée</span> }
              }
            </td></tr>
        } @empty { <tr><td colspan="7"><nk-empty text="Aucune orientation dans cette catégorie." icon="send" /></td></tr> }
      </tbody></table></div>
  </div>
  @if (demo && kind() === 'prescolaire') {
    <div class="card">
      <div class="card-header"><span class="card-title">Activités d’éveil proposées</span><span class="demo-chip">Données fictives</span></div>
      <div class="checklist">
        @for (a of activities; track a.l) {
          <div><div class="row small" style="margin-bottom:6px"><b>{{ a.l }}</b><span class="spacer"></span><span class="mono">{{ a.v }} %</span></div>
            <div class="progress"><div class="progress-bar teal" [style.width.%]="a.v"></div></div></div>
        }
      </div>
      <div class="card-pad small muted" style="padding-top:0">Taux de participation des enfants accueillis (illustratif).</div>
    </div>
  }
  <div class="alert alert-info"><nk-icon name="shield" [size]="18" />
    <span>Vous ne voyez que les orientations adressées à votre structure, avec le numéro de profil et l'âge de l'enfant.
      Chaque consultation est journalisée.</span></div>`,
})
export class InboxPage {
  protected readonly demo = environment.demo;
  protected readonly auth = inject(AuthService);
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);
  readonly kind = input<'prescolaire' | 'social'>('prescolaire');
  protected readonly dash = signal<ProDashboard | null>(null);
  protected readonly s = computed(() => this.dash()?.stats ?? {});
  protected readonly items = signal<Referral[]>([]);
  protected readonly filter = signal('OPEN');
  protected readonly filters = [{ v: 'OPEN', l: 'À traiter' }, { v: 'DONE', l: 'Confirmées' }, { v: '', l: 'Toutes' }];
  protected readonly visible = computed(() => this.items().filter((r) => {
    const open = r.status === 'CREATED' || r.status === 'RECEIVED';
    return !this.filter() || (this.filter() === 'OPEN' ? open : !open);
  }));
  protected readonly subtitle = computed(() => this.kind() === 'social' ? 'accès limité à votre mission et à vos autorisations' : 'confirmez l’accueil des enfants orientés');
  protected readonly activities = [{ l: 'Chant et comptines', v: 70 }, { l: 'Jeux de manipulation', v: 45 }, { l: 'Lecture partagée', v: 30 }];

  constructor() { this.reload(); }
  private reload() {
    this.api.proDashboard().subscribe((d) => this.dash.set(d));
    this.api.referrals({ direction: 'in' }).subscribe((r) => this.items.set(r));
  }
  protected act(r: Referral, action: 'receive' | 'confirm' | 'close') {
    const msg = { receive: 'Réception enregistrée', confirm: 'Prise en charge confirmée : la famille et le centre de santé sont informés', close: 'Orientation clôturée' }[action];
    this.api.advanceReferral(r.id, action).subscribe({
      next: () => { this.toast.ok(`${r.reference} · ${msg}.`); this.reload(); },
      error: (e) => this.toast.error(errorMessage(e)),
    });
  }
}

// =========================================================================== règles de partage (service social)
@Component({
  selector: 'nk-sharing-rules',
  imports: [Icon, PageHeader],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
  <nk-page-header title="Règles de partage" subtitle="Ce que votre service peut voir, et pourquoi" />
  <div class="two-col">
    <div class="card"><div class="card-header"><span class="card-title">Principes appliqués par l'application</span></div>
      <div class="checklist">
        @for (r of rules; track r) { <div class="check-item"><span class="chk ok"><nk-icon name="check" [size]="13" /></span>{{ r }}</div> }
        <div class="check-item"><span class="chk pending"><nk-icon name="clock" [size]="13" /></span>Accord formel de la structure : à valider avant tout déploiement</div>
      </div></div>
    <div class="card"><div class="card-header"><span class="card-title">Fiche d'orientation : champs partagés</span></div>
      <div class="card-body"><table>
        <thead><tr><th>Information</th><th>Partagée ?</th></tr></thead>
        <tbody>
          <tr><td>Numéro de profil et âge</td><td><span class="badge badge-success">Oui</span></td></tr>
          <tr><td>Motif court, sans diagnostic</td><td><span class="badge badge-success">Oui</span></td></tr>
          <tr><td>Structure d'origine</td><td><span class="badge badge-success">Oui</span></td></tr>
          <tr><td>Prénom de l'enfant</td><td><span class="badge badge-neutral">Non</span></td></tr>
          <tr><td>Parcours complet, rappels, contacts</td><td><span class="badge badge-neutral">Non</span></td></tr>
          <tr><td>Données médicales</td><td><span class="badge badge-neutral">Jamais collectées</span></td></tr>
        </tbody></table></div></div>
  </div>
  <div class="alert alert-warn"><nk-icon name="alert" [size]="18" />
    <span>En situation d'urgence ou de danger pour un enfant, les procédures habituelles de protection s'appliquent :
      l'application ne remplace aucun signalement officiel.</span></div>`,
})
export class SharingRulesPage {
  protected readonly rules = [
    'Seules les informations nécessaires à la mission sont affichées',
    'Aucun accès général à l’ensemble des données familiales',
    'Le consentement du parent est vérifié avant tout partage',
    'Chaque consultation est journalisée',
  ];
}

// =========================================================================== agent communautaire
@Component({
  selector: 'nk-agent-tasks',
  imports: [Icon, PageHeader, Stat, StatusBadge, Empty],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
  <nk-page-header title="Tâches du jour" subtitle="Tâches qui vous sont attribuées uniquement" />
  <div class="stats-grid">
    <nk-stat label="Tâches du jour" color="blue" [value]="open()" [sub]="'dont ' + visits() + (visits() > 1 ? ' visites' : ' visite')" />
    <nk-stat label="Rappels à relayer" color="teal" [value]="relays()" sub="familles sans smartphone" />
    <nk-stat label="Terminées" color="green" [value]="done()" sub="aujourd’hui" />
    <nk-stat label="Contenus audio" color="ind" [value]="audio()" sub="disponibles hors connexion" />
  </div>
  <div class="card">
    <div class="card-header"><span class="card-title">Mes tâches</span></div>
    <div class="card-body"><table>
      <thead><tr><th>Famille</th><th>Tâche</th><th class="hide-sm">Type</th><th class="hide-sm">Lieu</th><th>Statut</th><th></th></tr></thead>
      <tbody>
        @for (t of tasks(); track t.id) {
          <tr [style.opacity]="t.status === 'DONE' ? .6 : 1"><td class="mono">Famille {{ t.family_label }}</td><td>{{ t.task }}@if (t.contact) { <br><a class="link" [href]="'tel:' + t.contact">{{ t.contact }}</a> }</td>
            <td class="hide-sm">{{ t.kind_label }}</td><td class="hide-sm">{{ t.place }}</td><td><nk-status [status]="t.status" /></td>
            <td>
              @if (t.status === 'TODO') { <button class="btn btn-secondary btn-sm" (click)="set(t, 'PLANNED')">Planifier</button> }
              @if (t.status !== 'DONE') { <button class="btn btn-primary btn-sm" (click)="set(t, 'DONE')"><nk-icon name="check" [size]="13" /> Fait</button> }
              @else { <button class="btn btn-ghost btn-sm" (click)="set(t, 'TODO')">Rouvrir</button> }
            </td></tr>
        } @empty { <tr><td colspan="6"><nk-empty text="Aucune tâche attribuée." /></td></tr> }
      </tbody></table></div>
  </div>
  <div class="alert alert-success"><nk-icon name="family" [size]="18" />
    <span>Alternative non numérique : l’agent relaie les rappels et les informations aux familles qui n’utilisent pas
      l’application. L’accès à un service essentiel n’en dépend jamais.</span></div>`,
})
export class AgentTasksPage {
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);
  protected readonly tasks = signal<CommunityTask[]>([]);
  protected readonly dash = signal<ProDashboard | null>(null);
  protected readonly open = computed(() => this.tasks().filter((t) => t.status !== 'DONE').length);
  protected readonly visits = computed(() => this.tasks().filter((t) => t.status !== 'DONE' && t.kind === 'VISITE').length);
  protected readonly relays = computed(() => this.tasks().filter((t) => t.status !== 'DONE' && t.kind === 'RAPPEL').length);
  protected readonly done = computed(() => this.tasks().filter((t) => t.status === 'DONE').length);
  protected readonly audio = computed(() => this.dash()?.stats['audio_contents'] ?? null);
  constructor() {
    this.reload();
    this.api.proDashboard().subscribe((d) => this.dash.set(d));
  }
  private reload() { this.api.tasks().subscribe((t) => this.tasks.set(t)); }
  protected set(t: CommunityTask, status: CommunityTask['status']) {
    this.api.updateTask(t.id, status).subscribe({
      next: () => { this.toast.ok(`Famille ${t.family_label} · ${status === 'DONE' ? 'tâche terminée' : status === 'PLANNED' ? 'tâche planifiée' : 'tâche rouverte'}.`); this.reload(); },
      error: (e) => this.toast.error(errorMessage(e)),
    });
  }
}
