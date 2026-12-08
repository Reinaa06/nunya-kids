import { ChangeDetectionStrategy, Component, computed, input, model, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Localities } from '../core/models';
import { Icon } from './icon';

/** Lieu saisi par la famille : ville → quartier → commune (reconnue à partir du quartier), pays. */
export interface PlaceValue { country: string; ville: string; commune: string; quartier: string }
export const EMPTY_PLACE: PlaceValue = { country: 'Togo', ville: '', commune: '', quartier: '' };

const same = (a?: string, b?: string) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();

/** « Quartier, commune, ville, pays » sans les parties vides. */
export function placeLabel(p: { quartier?: string; commune?: string; ville?: string; country?: string } | null | undefined, withCountry = true): string {
  if (!p) return '';
  return [p.quartier, p.commune, p.ville, withCountry ? p.country : ''].filter((x) => !!x && x.trim()).join(', ');
}

/**
 * Saisie guidée du lieu : d'abord la ville, puis le quartier (la liste ne propose que ceux de la ville choisie),
 * et la commune est reconnue toute seule quand le quartier n'appartient qu'à une commune. La famille peut toujours
 * écrire un lieu qui n'est pas encore dans la liste.
 */
@Component({
  selector: 'nk-place-picker',
  imports: [FormsModule, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `.grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}
    @media (max-width:800px){.grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
    @media (max-width:480px){.grid{grid-template-columns:1fr}}
    .grid .form-group{margin:0} .hint{margin:8px 0 0}`,
  template: `
  <div class="grid">
    <div class="form-group"><label [for]="prefix() + '-v'">1. Ville</label>
      <input [id]="prefix() + '-v'" [attr.list]="prefix() + '-lv'" [ngModel]="value().ville" (ngModelChange)="setVille($event)" maxlength="80" autocomplete="off"
        placeholder="Ex. : Lomé"></div>
    <div class="form-group"><label [for]="prefix() + '-q'">2. Quartier{{ quartierRequired() ? '' : ' (facultatif)' }}</label>
      <input [id]="prefix() + '-q'" [attr.list]="prefix() + '-lq'" [ngModel]="value().quartier" (ngModelChange)="setQuartier($event)" maxlength="80" autocomplete="off"></div>
    <div class="form-group"><label [for]="prefix() + '-c'">3. Commune</label>
      <input [id]="prefix() + '-c'" [attr.list]="prefix() + '-lc'" [ngModel]="value().commune" (ngModelChange)="patch({ commune: $event })" maxlength="80" autocomplete="off"></div>
    <div class="form-group"><label [for]="prefix() + '-p'">Pays</label>
      <input [id]="prefix() + '-p'" [attr.list]="prefix() + '-lp'" [ngModel]="value().country" (ngModelChange)="patch({ country: $event })" maxlength="60" autocomplete="off"></div>
  </div>
  @if (recognized()) {
    <p class="small hint" role="status"><nk-icon name="check" [size]="14" /> Commune reconnue : {{ recognized() }}</p>
  } @else if (choices().length > 1) {
    <p class="small hint muted" role="status">Ce quartier existe dans plusieurs communes : {{ choices().join(', ') }}. Choisissez la vôtre.</p>
  } @else if (villes().length && !value().ville) {
    <p class="small hint muted">Commencez par la ville : la liste des quartiers s'adapte.</p>
  }
  <datalist [id]="prefix() + '-lv'">@for (v of villes(); track v.name) { <option [value]="v.name"></option> }</datalist>
  <datalist [id]="prefix() + '-lq'">@for (q of quartiers(); track q) { <option [value]="q"></option> }</datalist>
  <datalist [id]="prefix() + '-lc'">@for (c of communes(); track c) { <option [value]="c"></option> }</datalist>
  <datalist [id]="prefix() + '-lp'">@for (p of loc()?.countries ?? ['Togo']; track p) { <option [value]="p"></option> }</datalist>`,
})
export class PlacePicker {
  readonly loc = input<Localities | null>(null);
  readonly value = model.required<PlaceValue>();
  /** Préfixe des identifiants (plusieurs sélecteurs sur la même page). */
  readonly prefix = input('pl');
  readonly quartierRequired = input(true);
  protected readonly recognized = signal('');
  protected readonly choices = signal<string[]>([]);

  protected readonly villes = computed(() => this.loc()?.villes ?? []);
  private readonly ville = computed(() => this.villes().find((v) => same(v.name, this.value().ville)) ?? null);
  /** Quartiers de la ville choisie (ou de toutes les villes connues si la ville n'est pas encore choisie). */
  protected readonly quartiers = computed(() => {
    const v = this.ville();
    if (v) return v.quartiers.map((q) => q.name);
    const all = this.villes().length ? this.villes().flatMap((x) => x.quartiers.map((q) => q.name)) : (this.loc()?.communes ?? []).flatMap((c) => c.quartiers);
    return [...new Set(all)].sort();
  });
  protected readonly communes = computed(() => {
    const v = this.ville();
    return v ? v.communes : (this.loc()?.communes ?? []).map((c) => c.name);
  });

  protected patch(change: Partial<PlaceValue>) { this.value.set({ ...this.value(), ...change }); }

  protected setVille(ville: string) {
    const v = this.villes().find((x) => same(x.name, ville));
    const cur = this.value();
    const keepQ = !v || v.quartiers.some((q) => same(q.name, cur.quartier));
    const keepC = !v || v.communes.some((c) => same(c, cur.commune));
    this.value.set({ ...cur, ville, country: v?.country ?? cur.country, quartier: keepQ ? cur.quartier : '', commune: keepC ? cur.commune : '' });
    if (!keepQ) { this.recognized.set(''); this.choices.set([]); }
  }

  /** Un quartier connu dans une seule commune la remplit tout seul (et la ville, si elle manquait). */
  protected setQuartier(quartier: string) {
    const cur = this.value();
    const scope = this.ville() ? [this.ville()!] : this.villes();
    const hits = scope.flatMap((v) => v.quartiers.filter((q) => same(q.name, quartier)).map((q) => ({ v, q })));
    let communes = [...new Set(hits.flatMap((h) => h.q.communes))];
    let ville = cur.ville, country = cur.country;
    if (!hits.length && !this.villes().length) {
      // Serveur sans hiérarchie des villes : reconnaissance par la liste des communes
      communes = (this.loc()?.communes ?? []).filter((c) => c.quartiers.some((q) => same(q, quartier))).map((c) => c.name);
    }
    const villesHit = [...new Set(hits.map((h) => h.v.name))];
    if (!ville && villesHit.length === 1) { ville = villesHit[0]; country = hits[0].v.country; }
    if (communes.length === 1) {
      this.value.set({ ...cur, quartier, ville, country, commune: communes[0] });
      this.recognized.set(communes[0]);
      this.choices.set([]);
    } else {
      this.value.set({ ...cur, quartier, ville, country });
      this.recognized.set('');
      this.choices.set(communes);
    }
  }
}
