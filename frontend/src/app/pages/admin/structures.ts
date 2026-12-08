import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ApiService, errorMessage } from '../../core/api.service';
import { Localities, Structure, StructureReview } from '../../core/models';
import { Icon } from '../../shared/icon';
import { Empty, Modal, PageHeader, ToastService } from '../../shared/ui';

const KINDS = [
  { v: 'MATERNITE', l: 'Maternité / sages-femmes' }, { v: 'SANTE', l: 'Centre de santé' }, { v: 'NUTRITION', l: 'Nutrition' },
  { v: 'COMMUNAUTAIRE', l: 'Relais communautaire' }, { v: 'PRESCOLAIRE', l: 'Préscolaire' }, { v: 'EVEIL', l: "Service d'éveil" },
  { v: 'CRECHE', l: 'Crèche' }, { v: 'SOCIAL', l: 'Service social' }, { v: 'MAIRIE', l: 'Mairie / état civil' },
];
const FACILITIES = [{ v: '', l: 'Non précisé' }, { v: 'CMS', l: 'Centre médico-social (CMS)' }, { v: 'HOPITAL', l: 'Hôpital' }, { v: 'CLINIQUE', l: 'Clinique privée' }];
type Form = Pick<Structure, 'name' | 'kind' | 'ville' | 'area' | 'commune' | 'country' | 'facility' | 'address_hint' | 'hours'>;
const EMPTY: Form = { name: '', kind: 'MATERNITE', ville: '', area: '', commune: '', country: 'Togo', facility: '', address_hint: '', hours: '' };

/**
 * Référentiel des structures et des lieux : c'est lui qui alimente la liste des quartiers et des communes proposée
 * aux familles, et la liste des CMS, hôpitaux et cliniques où exercent des sages-femmes.
 */
@Component({
  selector: 'nk-admin-structures',
  imports: [DatePipe, FormsModule, Icon, Empty, Modal, PageHeader],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `.toolbar{display:flex;gap:12px;flex-wrap:wrap;align-items:flex-end;margin-bottom:12px} .toolbar .form-group{margin:0;min-width:200px;flex:1}`,
  template: `
  <nk-page-header title="Structures et lieux" subtitle="Quartier, commune et type d'établissement : ce que les familles voient pour choisir leur suivi">
    <button class="btn btn-primary btn-sm" (click)="open()"><nk-icon name="plus" [size]="14" /> Nouvelle structure</button>
  </nk-page-header>
  <div class="alert alert-info"><nk-icon name="pin" [size]="16" />
    <span>Les villes, quartiers et communes proposés aux familles viennent de cette liste (ville → quartier → commune). Une structure sans commune ou sans ville n'apparaît pas dans les choix guidés.</span></div>
  <div class="toolbar">
    <div class="form-group"><label for="sq">Chercher (nom, quartier, commune)</label><input id="sq" [ngModel]="q()" (ngModelChange)="q.set($event)"></div>
    <div class="form-group"><label for="sk">Type</label>
      <select id="sk" [ngModel]="kind()" (ngModelChange)="kind.set($event)"><option value="">Tous</option>
        @for (k of kinds; track k.v) { <option [value]="k.v">{{ k.l }}</option> }</select></div>
  </div>
  <div class="card"><div class="card-body"><table>
    <thead><tr><th>Nom</th><th>Type</th><th>Ville</th><th>Quartier</th><th>Commune</th><th>Établissement</th><th data-label="Action"></th></tr></thead>
    <tbody>
      @for (s of shown(); track s.id) {
        <tr><td>{{ s.name }}</td><td data-label="Type">{{ s.kind_label }}</td><td data-label="Ville">{{ s.ville || 'à renseigner' }}</td><td data-label="Quartier">{{ s.area || '—' }}</td>
          <td data-label="Commune">{{ s.commune || 'à renseigner' }}</td><td data-label="Établissement">{{ s.facility_label || '—' }}</td>
          <td data-label="Action"><button class="btn btn-ghost btn-sm" (click)="open(s)">Modifier</button></td></tr>
      } @empty { <tr><td colspan="7"><nk-empty text="Aucune structure." icon="school" /></td></tr> }
    </tbody></table></div></div>

  <div class="card">
    <div class="card-header"><span class="card-title grow">Avis des familles sur les établissements</span></div>
    <p class="small muted" style="padding:0 20px">Masquez un avis qui contient une donnée personnelle (nom, numéro) ou des propos déplacés. Le nom des auteurs n'est jamais affiché.</p>
    @for (r of reviews(); track r.id) {
      <div class="list-row">
        <div class="grow"><div class="list-title">{{ r.structure?.name }} · {{ r.rating }}/5</div>
          <div class="list-sub">{{ r.comment || 'Sans commentaire' }} · {{ r.updated_at | date: 'd MMM y' }}</div></div>
        @if (r.hidden) { <span class="badge badge-warn">Masqué</span>
          <button class="btn btn-secondary btn-sm" (click)="moderate(r, 'show')">Rendre visible</button> }
        @else { <button class="btn btn-ghost btn-sm" (click)="moderate(r, 'hide')">Masquer</button> }
      </div>
    } @empty { <nk-empty text="Aucun avis pour le moment." icon="chat" /> }
  </div>

  <datalist id="nk-adm-communes">@for (c of loc()?.communes ?? []; track c.name) { <option [value]="c.name"></option> }</datalist>

  @if (editing() !== undefined) {
    <nk-modal [title]="editing() ? 'Modifier la structure' : 'Nouvelle structure'" (closed)="editing.set(undefined)">
      <div class="form-group"><label for="f1">Nom</label><input id="f1" [(ngModel)]="f.name" maxlength="150"></div>
      <div class="form-grid">
        <div class="form-group"><label for="f2">Type</label><select id="f2" [(ngModel)]="f.kind" [disabled]="!!editing()">
          @for (k of kinds; track k.v) { <option [value]="k.v">{{ k.l }}</option> }</select></div>
        @if (f.kind === 'MATERNITE' || f.kind === 'SANTE') {
          <div class="form-group"><label for="f3">Établissement</label><select id="f3" [(ngModel)]="f.facility">
            @for (x of facilities; track x.v) { <option [value]="x.v">{{ x.l }}</option> }</select></div>
        }
        <div class="form-group"><label for="f4v">Ville</label><input id="f4v" [(ngModel)]="f.ville" maxlength="80" placeholder="Ex. : Lomé"></div>
        <div class="form-group"><label for="f4">Quartier</label><input id="f4" [(ngModel)]="f.area" maxlength="80"></div>
        <div class="form-group"><label for="f5">Commune</label><input id="f5" list="nk-adm-communes" [(ngModel)]="f.commune" maxlength="80"></div>
        <div class="form-group"><label for="f6">Pays</label><input id="f6" [(ngModel)]="f.country" maxlength="60"></div>
        <div class="form-group"><label for="f7">Horaires</label><input id="f7" [(ngModel)]="f.hours" maxlength="100"></div>
      </div>
      <div class="form-group"><label for="f8">Indication pour s'y rendre (affichée aux familles)</label><input id="f8" [(ngModel)]="f.address_hint" maxlength="200"></div>
      @if (error()) { <div class="form-error" role="alert">{{ error() }}</div> }
      <div foot class="row"><button class="btn btn-secondary" (click)="editing.set(undefined)">Annuler</button>
        <button class="btn btn-primary" [disabled]="busy() || f.name.trim().length < 2" (click)="save()">Enregistrer</button></div>
    </nk-modal>
  }`,
})
export class AdminStructuresPage {
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);
  protected readonly kinds = KINDS;
  protected readonly facilities = FACILITIES;
  protected readonly list = signal<Structure[]>([]);
  protected readonly reviews = signal<StructureReview[]>([]);
  protected readonly loc = signal<Localities | null>(null);
  protected readonly q = signal('');
  protected readonly kind = signal('');
  /** undefined : fermé ; null : création ; structure : modification. */
  protected readonly editing = signal<Structure | null | undefined>(undefined);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected f: Form = { ...EMPTY };
  protected readonly shown = computed(() => {
    const q = this.q().trim().toLowerCase();
    return this.list().filter((s) => (!this.kind() || s.kind === this.kind()) && (!q || [s.name, s.ville, s.area, s.commune].some((x) => (x ?? '').toLowerCase().includes(q))));
  });

  constructor() { this.reload(); }

  private reload() {
    this.api.structures().subscribe({ next: (s) => this.list.set(s), error: (e) => this.toast.error(errorMessage(e)) });
    this.api.localities().subscribe({ next: (l) => this.loc.set(l), error: () => {} });
    this.api.adminReviews().subscribe({ next: (r) => this.reviews.set(r), error: () => {} });
  }

  protected moderate(r: StructureReview, action: 'hide' | 'show') {
    this.api.adminReview(r.id, action).subscribe({
      next: () => { this.toast.ok(action === 'hide' ? 'Avis masqué : il ne compte plus dans la note.' : 'Avis de nouveau visible.'); this.reload(); },
      error: (e) => this.toast.error(errorMessage(e)),
    });
  }

  protected open(s?: Structure) {
    this.f = s ? { name: s.name, kind: s.kind, ville: s.ville ?? '', area: s.area, commune: s.commune ?? '', country: s.country || 'Togo', facility: s.facility ?? '', address_hint: s.address_hint, hours: s.hours ?? '' } : { ...EMPTY };
    this.error.set('');
    this.editing.set(s ?? null);
  }

  protected save() {
    const cur = this.editing();
    const body: Partial<Structure> = { ...this.f, name: this.f.name.trim(), facility: this.f.kind === 'MATERNITE' || this.f.kind === 'SANTE' ? this.f.facility : '' };
    this.busy.set(true);
    this.error.set('');
    (cur ? this.api.updateStructure(cur.id, body) : this.api.createStructure(body)).subscribe({
      next: (s) => { this.busy.set(false); this.editing.set(undefined); this.toast.ok(`« ${s.name} » enregistrée.`); this.reload(); },
      error: (e) => { this.busy.set(false); this.error.set(errorMessage(e)); },
    });
  }
}
