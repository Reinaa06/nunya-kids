import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { environment } from '../../../environments/environment';
import { ApiService, errorMessage } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { BirthRecord, ProDashboard, Structure } from '../../core/models';
import { Icon } from '../../shared/icon';
import { Empty, Modal, PageHeader, Stat, StatusBadge, ToastService, todayIso } from '../../shared/ui';

type BirthAction = 'accept' | 'receive' | 'request_info' | 'process' | 'confirm' | 'close';
const ACTIONS: Record<string, { a: BirthAction; l: string; primary?: boolean }[]> = {
  // Demande minimale : l'agent l'accepte d'abord ; il voit alors les détails et la famille voit son nom.
  SENT: [{ a: 'accept', l: 'Accepter le dossier', primary: true }],
  RECEIVED: [{ a: 'process', l: 'Mettre en traitement', primary: true }, { a: 'request_info', l: 'Demander un complément' }, { a: 'confirm', l: 'Confirmer l’enregistrement' }],
  INCOMPLETE: [{ a: 'process', l: 'Reprendre le traitement', primary: true }],
  PROCESSING: [{ a: 'confirm', l: 'Confirmer l’enregistrement', primary: true }, { a: 'request_info', l: 'Demander un complément' }],
  CONFIRMED: [{ a: 'close', l: 'Clôturer la demande', primary: true }],
};

/**
 * Liaison centre de santé → mairie pour l'enregistrement des naissances.
 * Le centre de santé déclare et transmet ; la mairie traite. Démonstration : pas un acte officiel d'état civil.
 */
@Component({
  selector: 'nk-births',
  imports: [DatePipe, FormsModule, Icon, Modal, PageHeader, Stat, StatusBadge, Empty],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
  <nk-page-header [title]="mairie ? 'Naissances à enregistrer' : 'Naissances'"
    [subtitle]="mairie ? (auth.user()?.structure?.name ?? '') + ' · dossiers transmis par les centres de santé' : 'Déclarer une naissance et transmettre la fiche à la mairie'" />
  <div class="alert alert-warn"><nk-icon name="info" [size]="18" />
    <span>Ce suivi n'est pas un acte officiel d'état civil. @if (demo) { Démonstration : l'intégration avec les registres réels se fera
      uniquement avec l'accord et selon les procédures des autorités compétentes. }</span></div>

  @if (mairie && dash()?.notifications?.length) {
    <div class="card">
      <div class="card-header"><span class="card-title">Nouvelles demandes</span></div>
      @for (n of dash()!.notifications!; track n.reference) {
        <div class="list-row"><span class="tile tile-sm"><nk-icon name="bell" [size]="17" /></span>
          <div class="grow"><div class="list-title">{{ n.reference }}</div><div class="list-sub">{{ n.text }}</div></div></div>
      }
    </div>
  }
  @if (mairie) {
    <div class="stats-grid">
      <nk-stat label="À traiter" [value]="s()['to_process']" sub="transmis, reçus ou en cours" />
      <nk-stat label="En attente de la famille" [value]="s()['incomplete']" sub="informations à compléter" />
      <nk-stat label="Enregistrements confirmés" [value]="s()['confirmed']" sub="confirmés ou clôturés" />
      <nk-stat label="Messages non lus" [value]="s()['unread_messages']" sub="des familles" />
    </div>
  }

  <div [class.two-col]="!mairie">
    <div class="card">
      <div class="card-header"><span class="card-title">{{ mairie ? 'Dossiers' : 'Fiches de naissance' }}</span>
        <div class="filters">@for (f of filters; track f.v) { <button class="chip" [class.sel]="filter() === f.v" (click)="filter.set(f.v)">{{ f.l }}</button> }</div></div>
      @for (r of visible(); track r.id) {
        <div class="list-row">
          <span class="date-pill">{{ r.reference }}</span>
          <div class="grow">
            @if (r.details_hidden) {
              <div class="list-title">Nouveau dossier de naissance</div>
              <div class="list-sub">Détails visibles après acceptation du dossier par un agent habilité.</div>
            } @else {
              <div class="list-title">{{ r.child_first_name || 'Prénom non encore choisi' }} · né(e) le {{ r.birth_date | date: 'd MMM y' }}</div>
              <div class="list-sub">{{ r.child?.label }} · lieu : {{ r.birth_place }} · parent : {{ r.parent_name }}</div>
            }
            @if (r.handled_by_name) { <div class="list-sub">Dossier suivi par {{ r.handled_by_name }}</div> }
            <div class="list-sub">{{ mairie ? 'Transmis par ' + r.health_structure.name : (r.mairie ? 'Mairie : ' + r.mairie.name : 'Mairie non choisie') }}</div>
            @if (r.missing_info && r.status === 'INCOMPLETE') { <div class="list-sub"><b>Complément demandé :</b> {{ r.missing_info }}</div> }
          </div>
          <div class="tl-actions">
            <nk-status [status]="r.status" [label]="r.status_label" />
            @if (mairie) {
              @for (x of actions(r); track x.a) {
                <button class="btn btn-sm" [class.btn-primary]="x.primary" [class.btn-secondary]="!x.primary" [disabled]="busy()" (click)="act(r, x.a)">{{ x.l }}</button>
              }
            } @else if (r.status === 'REGISTERED') {
              <button class="btn btn-primary btn-sm" [disabled]="busy() || !mairies().length" (click)="transmit(r)">Transmettre à la mairie</button>
            }
            <button class="btn btn-ghost btn-sm" (click)="detail.set(r)">Historique</button>
          </div>
        </div>
      } @empty { <nk-empty text="Aucun dossier." icon="clipboard" /> }
    </div>

    @if (!mairie) {
      <div class="card">
        <div class="card-header"><span class="card-title">Déclarer une naissance</span></div>
        <form class="card-form" (ngSubmit)="declare()">
          <div class="form-grid">
            <div class="form-group"><label for="b1">Numéro du suivi de grossesse ou du profil</label>
              <input id="b1" name="code" [(ngModel)]="f.child_code" placeholder="Ex. : 025" required></div>
            <div class="form-group"><label for="b2">Date de naissance</label>
              <input id="b2" name="date" type="date" [max]="today" [(ngModel)]="f.birth_date" required></div>
            <div class="form-group"><label for="b3">Prénom (facultatif)</label><input id="b3" name="fn" [(ngModel)]="f.first_name"></div>
            <div class="form-group"><label for="b6">Nombre de bébés</label>
        <select id="b6" name="babies" [ngModel]="f.other_babies.length + 1" (ngModelChange)="setBabies(+$event)">
          <option [ngValue]="1">Un bébé</option><option [ngValue]="2">Des jumeaux</option><option [ngValue]="3">Des triplés</option><option [ngValue]="4">Quatre bébés</option></select></div>
      @for (b of f.other_babies; track $index) {
        <div class="form-group"><label [for]="'b6n' + $index">Prénom du bébé n° {{ $index + 2 }} (facultatif)</label>
          <input [id]="'b6n' + $index" [name]="'baby' + $index" [(ngModel)]="f.other_babies[$index]"></div>
      }
            <div class="form-group"><label for="b4">Lieu de naissance</label>
              <input id="b4" name="place" [(ngModel)]="f.birth_place" [placeholder]="auth.user()?.structure?.name ?? ''"></div>
            <div class="form-group full"><label for="b5">Mairie destinataire</label>
              <select id="b5" name="mairie" [(ngModel)]="f.mairie_id">
                <option [ngValue]="null">Transmettre plus tard</option>
                @for (m of mairies(); track m.id) { <option [ngValue]="m.id">{{ m.name }}</option> }</select></div>
          </div>
          @if (error()) { <div class="form-error mt-3" role="alert">{{ error() }}</div> }
          <div class="form-actions"><button class="btn btn-primary" type="submit" [disabled]="busy()">Enregistrer la naissance</button></div>
        </form>
        <div class="card-pad small muted">Le suivi de grossesse devient le profil de l'enfant (même dossier) ;
          la famille voit l'avancement de la démarche. Seules les informations utiles à l'état civil sont transmises.</div>
      </div>
    }
  </div>

  @if (asking(); as r) {
    <nk-modal [title]="'Complément pour ' + r.reference" (closed)="asking.set(null)">
      <div class="form-group"><label for="ri">Informations ou pièces à fournir par la famille</label>
        <textarea id="ri" rows="3" [(ngModel)]="note" placeholder="Ex. : présenter la pièce d'identité d'un parent"></textarea></div>
      <p class="small muted">La famille est prévenue par un rappel discret et voit votre demande dans son espace « Santé ».</p>
      @if (error()) { <div class="form-error" role="alert">{{ error() }}</div> }
      <div foot class="row"><button class="btn btn-secondary" (click)="asking.set(null)">Annuler</button>
        <button class="btn btn-primary" [disabled]="busy()" (click)="run(r, 'request_info', note)">Envoyer la demande</button></div>
    </nk-modal>
  }
  @if (detail(); as r) {
    <nk-modal [title]="'Historique · ' + r.reference" (closed)="detail.set(null)">
      <ol class="birth-steps">
        @for (h of r.history; track $index) {
          <li class="done"><span class="dot"></span><span><b>{{ label(h.status) }}</b>
            <small>{{ h.at | date: 'd MMM y, HH:mm' }}{{ h.by ? ' · ' + h.by : '' }}</small>
            @if (h.note) { <small>{{ h.note }}</small> }</span></li>
        }
      </ol>
      <div foot class="row"><button class="btn btn-secondary" (click)="detail.set(null)">Fermer</button></div>
    </nk-modal>
  }`,
})
export class BirthsPage {
  protected readonly demo = environment.demo;
  protected readonly auth = inject(AuthService);
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);
  protected readonly mairie = this.auth.user()?.role === 'MAIRIE';
  protected readonly today = todayIso();
  protected readonly items = signal<BirthRecord[]>([]);
  protected readonly mairies = signal<Structure[]>([]);
  protected readonly dash = signal<ProDashboard | null>(null);
  protected readonly s = computed(() => this.dash()?.stats ?? {});
  protected readonly filter = signal<'open' | 'all'>('open');
  protected readonly filters = [{ v: 'open' as const, l: 'En cours' }, { v: 'all' as const, l: 'Tous' }];
  protected readonly visible = computed(() => this.items().filter((r) => this.filter() === 'all' || r.status !== 'CLOSED'));
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly asking = signal<BirthRecord | null>(null);
  protected readonly detail = signal<BirthRecord | null>(null);
  protected note = '';
  protected f = { child_code: '', birth_date: '', first_name: '', birth_place: '', mairie_id: null as number | null, other_babies: [] as string[] };

  constructor() {
    this.reload();
    if (!this.mairie) this.api.structures({ kind: 'MAIRIE' }).subscribe((m) => { this.mairies.set(m); this.f.mairie_id = m[0]?.id ?? null; });
  }
  private reload() {
    this.api.births().subscribe((b) => this.items.set(b));
    if (this.mairie) this.api.proDashboard().subscribe((d) => this.dash.set(d));
  }
  protected actions(r: BirthRecord) { return ACTIONS[r.status] ?? []; }
  protected label(code: string) {
    return ({ REGISTERED: 'Naissance enregistrée', SENT: 'Transmise à la mairie', RECEIVED: 'Reçue par la mairie', INCOMPLETE: 'Informations à compléter',
      PROCESSING: 'En cours de traitement', CONFIRMED: 'Enregistrement confirmé', CLOSED: 'Demande clôturée' } as Record<string, string>)[code] ?? code;
  }

  protected act(r: BirthRecord, a: BirthAction) {
    if (a === 'request_info') { this.note = ''; this.error.set(''); this.asking.set(r); return; }
    this.run(r, a);
  }
  protected run(r: BirthRecord, a: BirthAction, note = '') {
    this.busy.set(true);
    this.error.set('');
    this.api.advanceBirth(r.id, a, note).subscribe({
      next: (x) => {
        this.busy.set(false); this.asking.set(null);
        this.toast.ok(a === 'accept' ? `${x.reference} accepté : vous en êtes responsable. La famille est prévenue (statut « En cours »).` : `${x.reference} : ${x.status_label}.`);
        this.reload();
      },
      error: (e) => { this.busy.set(false); if (this.asking()) this.error.set(errorMessage(e)); else this.toast.error(errorMessage(e)); },
    });
  }
  protected transmit(r: BirthRecord) {
    const m = this.mairies()[0];
    if (!m) return;
    this.api.transmitBirth(r.id, m.id).subscribe({
      next: (x) => { this.toast.ok(`${x.reference} transmise à ${m.name}.`); this.reload(); },
      error: (e) => this.toast.error(errorMessage(e)),
    });
  }
  protected setBabies(n: number) {
    const names = this.f.other_babies;
    this.f.other_babies = Array.from({ length: n - 1 }, (_, i) => names[i] ?? '');
  }
  protected declare() {
    this.busy.set(true);
    this.error.set('');
    this.api.declareBirthRecord(this.f).subscribe({
      next: (r) => {
        this.busy.set(false);
        this.toast.ok(`Naissance enregistrée (${r.reference})${r.status === 'SENT' ? ' et transmise à la mairie' : ''}. La famille est prévenue.`);
        this.f = { child_code: '', birth_date: '', first_name: '', birth_place: '', mairie_id: this.mairies()[0]?.id ?? null, other_babies: [] };
        this.reload();
      },
      error: (e) => { this.busy.set(false); this.error.set(errorMessage(e)); },
    });
  }
}
