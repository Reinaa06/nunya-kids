import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ApiService, errorMessage } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { ProDashboard, ServiceRequest } from '../../core/models';
import { DateBlock, Empty, Modal, PageHeader, Stat, StatusBadge, ToastService } from '../../shared/ui';

type ReqAction = 'receive' | 'progress' | 'resolve' | 'close';
const NEXT: Record<string, { a: ReqAction; l: string; primary?: boolean; reply?: boolean }[]> = {
  NEW: [{ a: 'receive', l: 'Accuser réception', primary: true }, { a: 'progress', l: 'Prendre en charge', reply: true }],
  RECEIVED: [{ a: 'progress', l: 'Prendre en charge', primary: true, reply: true }, { a: 'resolve', l: 'Marquer traitée', reply: true }],
  IN_PROGRESS: [{ a: 'resolve', l: 'Marquer traitée', primary: true, reply: true }],
  RESOLVED: [{ a: 'close', l: 'Clôturer' }],
};

/** Demandes reçues des familles : accompagnement social, orientation, inscriptions, nouveaux rendez-vous. */
@Component({
  selector: 'nk-pro-requests',
  imports: [DateBlock, DatePipe, FormsModule, RouterLink, Modal, PageHeader, Stat, StatusBadge, Empty],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
  <nk-page-header title="Demandes des familles" [subtitle]="(auth.user()?.structure?.name ?? '') + ' · seules les demandes adressées à votre structure'" />
  <div class="stats-grid">
    <nk-stat label="Nouvelles" [value]="count('NEW')" sub="à prendre en compte" />
    <nk-stat label="En cours" [value]="count('RECEIVED') + count('IN_PROGRESS')" sub="reçues ou prises en charge" />
    <nk-stat label="Traitées" [value]="count('RESOLVED') + count('CLOSED')" sub="réponse envoyée" />
    <nk-stat label="Messages non lus" [value]="dash()?.stats?.['unread_messages'] ?? 0" sub="dans la messagerie" />
  </div>
  <div class="filters">
    @for (k of kinds(); track k.v) { <button class="chip" [class.sel]="kind() === k.v" (click)="kind.set(k.v)">{{ k.l }}</button> }
    <span class="spacer"></span>
    <button class="chip" [class.sel]="openOnly()" (click)="openOnly.set(!openOnly())">{{ openOnly() ? 'En cours seulement' : 'Toutes' }}</button>
  </div>
  <div class="card">
    @for (r of visible(); track r.id) {
      <div class="list-row">
        <nk-date [date]="r.created_at" />
        <div class="grow">
          <div class="list-title">{{ r.kind_label }} · {{ r.category }}</div>
          @if (r.identity_hidden) {
            <div class="list-sub">{{ r.reference }} · Un parent a envoyé cette demande.
              {{ r.handled_by_name ? '' : 'Son nom et ses informations s’afficheront quand vous l’accepterez.' }}</div>
          } @else {
          <div class="list-sub">{{ r.reference }}{{ r.parent_name ? ' · ' + r.parent_name : '' }}{{ r.child ? ' · ' + (r.child_first_name ? r.child_first_name + ', ' : '') + r.child.label + ' (' + r.child.age_label + ')' : '' }}</div>
          @if (r.step_info) { <div class="list-sub">Rendez-vous concerné : {{ r.step_info.title }}{{ r.step_info.date ? ' du ' + (r.step_info.date | date: 'd MMM') : '' }} · {{ r.step_info.status_label }}</div> }
          }
          @if (r.child_place) { <div class="list-sub">Lieu : {{ r.child_place }}</div> }
          @if (r.message) { <div class="list-sub">« {{ r.message }} »</div> }
          @if (r.handled_by_name) { <div class="list-sub">Pris en charge par {{ r.handled_by_name }}</div> }
          @if (r.contact) { <div class="list-sub">Contact : {{ r.contact }}</div> }
          @if (r.reply) { <div class="list-sub"><b>Votre réponse :</b> {{ r.reply }}</div> }
        </div>
        <div class="tl-actions">
          <nk-status [status]="r.status" [label]="r.status_label" />
          @for (x of next(r); track x.a) {
            <button class="btn btn-sm" [class.btn-primary]="x.primary" [class.btn-secondary]="!x.primary" [disabled]="busy()" (click)="act(r, x)">{{ x.l }}</button>
          }
        </div>
      </div>
    } @empty { <nk-empty text="Aucune demande." icon="send" /> }
  </div>
  @if (r_(); as r) {
    <p class="small muted">Pour fixer un nouveau rendez-vous, utilisez <a class="link" [routerLink]="apptLink()">Rendez-vous</a> ou la messagerie.</p>
  }
  @if (replying(); as ctx) {
    <nk-modal [title]="ctx.x.l + ' · ' + ctx.r.reference" (closed)="replying.set(null)">
      <div class="form-group"><label for="rpl">Réponse visible par la famille (facultative, sans donnée sensible)</label>
        <textarea id="rpl" rows="3" [(ngModel)]="reply" placeholder="Ex. : nous vous recevons jeudi matin"></textarea></div>
      @if (error()) { <div class="form-error" role="alert">{{ error() }}</div> }
      <div foot class="row"><button class="btn btn-secondary" (click)="replying.set(null)">Annuler</button>
        <button class="btn btn-primary" [disabled]="busy()" (click)="run(ctx.r, ctx.x.a, reply)">Valider</button></div>
    </nk-modal>
  }`,
})
export class ProRequestsPage {
  protected readonly auth = inject(AuthService);
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);
  protected readonly items = signal<ServiceRequest[]>([]);
  protected readonly dash = signal<ProDashboard | null>(null);
  protected readonly kind = signal('');
  protected readonly openOnly = signal(true);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly replying = signal<{ r: ServiceRequest; x: (typeof NEXT)[string][number] } | null>(null);
  protected reply = '';
  protected readonly kinds = computed(() => {
    const present = new Set(this.items().map((r) => r.kind));
    return [{ v: '', l: 'Tous les types' }, ...[
      { v: 'SOCIAL', l: 'Accompagnement' }, { v: 'PROTECTION', l: 'Orientation protection' },
      { v: 'INSCRIPTION', l: 'Inscriptions' }, { v: 'REGULARISATION', l: 'Nouveaux rendez-vous' },
    ].filter((k) => present.has(k.v as ServiceRequest['kind']))];
  });
  protected readonly visible = computed(() => this.items().filter((r) =>
    (!this.kind() || r.kind === this.kind()) && (!this.openOnly() || !['RESOLVED', 'CLOSED'].includes(r.status))));
  protected readonly r_ = computed(() => this.items().some((r) => r.kind === 'REGULARISATION') && ['SANTE', 'SAGE_FEMME'].includes(this.auth.user()?.role ?? ''));
  protected readonly apptLink = computed(() => this.auth.user()?.role === 'SAGE_FEMME' ? '/sagefemme/rendez-vous' : '/sante/rendez-vous');

  constructor() { this.reload(); }
  private reload() {
    this.api.requests().subscribe((r) => this.items.set(r));
    this.api.proDashboard().subscribe((d) => this.dash.set(d));
  }
  protected count(s: string) { return this.items().filter((r) => r.status === s).length; }
  /** Une demande de suivi acceptée ajoute la patiente à « Mes patientes » et prévient la famille avec le nom de la sage-femme. */
  protected next(r: ServiceRequest) {
    const list = NEXT[r.status] ?? [];
    if (r.kind !== 'SUIVI') return list;
    // Accepter un suivi fait de la personne la sage-femme référente : réservé aux sages-femmes (règle vérifiée par le serveur).
    if (this.auth.user()?.role !== 'SAGE_FEMME') return list.filter((x) => x.a !== 'progress' && x.a !== 'resolve');
    return list.map((x) => (x.a === 'progress' ? { ...x, l: 'Accepter le suivi' } : x));
  }
  protected act(r: ServiceRequest, x: (typeof NEXT)[string][number]) {
    if (x.reply) { this.reply = r.reply; this.error.set(''); this.replying.set({ r, x }); return; }
    this.run(r, x.a);
  }
  protected run(r: ServiceRequest, a: ReqAction, reply = '') {
    this.busy.set(true);
    this.error.set('');
    this.api.advanceRequest(r.id, a, reply).subscribe({
      next: (x) => {
        this.busy.set(false); this.replying.set(null);
        this.toast.ok(r.kind === 'SUIVI' && a === 'progress'
          ? `${x.reference} : suivi accepté${x.parent_name ? ' pour ' + x.parent_name : ''}. Vous voyez maintenant ses informations ; la famille reçoit un message avec votre nom.`
          : `${x.reference} : ${x.status_label}.`);
        this.reload();
      },
      error: (e) => { this.busy.set(false); this.error.set(errorMessage(e)); if (!this.replying()) this.toast.error(errorMessage(e)); },
    });
  }
}
