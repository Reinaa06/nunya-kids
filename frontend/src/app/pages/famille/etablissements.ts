import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { environment } from '../../../environments/environment';
import { ApiService, errorMessage } from '../../core/api.service';
import { Localities, Structure, StructureReviews } from '../../core/models';
import { OfflineService } from '../../core/offline/offline.service';
import { Icon } from '../../shared/icon';
import { placeLabel } from '../../shared/place-picker';
import { Empty, Modal, PageHeader, ToastService } from '../../shared/ui';

const FACILITIES = [
  { v: '', l: 'Tous' }, { v: 'CMS', l: 'CMS' }, { v: 'HOPITAL', l: 'Hôpitaux' }, { v: 'CLINIQUE', l: 'Cliniques privées' },
] as const;
const same = (a?: string, b?: string) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();

/** Étoiles pleines (arrondi à l'unité) : la note chiffrée est toujours écrite à côté pour les lecteurs d'écran. */
export const stars = (avg: number | null | undefined) => { const n = Math.round(avg ?? 0); return '★'.repeat(n) + '☆'.repeat(5 - n); };
export const fmtRating = (avg: number | null | undefined) => (avg ?? 0).toLocaleString('fr-FR', { maximumFractionDigits: 1 });

/**
 * Établissements de santé (CMS, hôpitaux, cliniques, maternités) : filtrés par ville, quartier et commune, avec la
 * note moyenne et les avis des familles. Un avis par parent et par établissement, modifiable ; jamais le nom de
 * l'auteur. Les avis parlent de l'accueil et de l'organisation : ce n'est pas une évaluation médicale.
 */
@Component({
  selector: 'nk-etablissements',
  imports: [DatePipe, FormsModule, Icon, Empty, Modal, PageHeader],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `.filters-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;padding:16px 20px}
    @media (max-width:700px){.filters-grid{grid-template-columns:1fr}}
    .filters-grid .form-group{margin:0}
    .st{display:flex;flex-direction:column;gap:6px;padding:14px 20px;border-top:1px solid var(--border)} .st p{margin:0}
    .stars{color:var(--ink);font-weight:700;letter-spacing:1px}
    .rate{display:flex;gap:6px;flex-wrap:wrap}
    .rate button{min-width:48px;font-size:var(--t-lg)}
    .rv{padding:10px 0;border-top:1px solid var(--border)} .rv p{margin:4px 0 0}`,
  template: `
  <nk-page-header title="Établissements de santé" subtitle="CMS, hôpitaux, cliniques et maternités : choisissez la ville, puis le quartier" />
  @if (demo) { <div class="alert alert-info"><nk-icon name="info" [size]="16" /><span>Établissements, lieux et avis de démonstration : ils sont fictifs.</span></div> }

  <div class="card">
    <div class="filters-grid">
      <div class="form-group"><label for="fv">1. Ville</label>
        <select id="fv" [ngModel]="ville()" (ngModelChange)="setVille($event)">
          <option value="">Toutes les villes</option>
          @for (v of villes(); track v.name) { <option [value]="v.name">{{ v.name }}</option> }</select></div>
      <div class="form-group"><label for="fq">2. Quartier</label>
        <select id="fq" [ngModel]="quartier()" (ngModelChange)="setQuartier($event)">
          <option value="">Tous les quartiers</option>
          @for (q of quartiers(); track q.name) { <option [value]="q.name">{{ q.name }}</option> }</select></div>
      <div class="form-group"><label for="fc">3. Commune</label>
        <select id="fc" [ngModel]="commune()" (ngModelChange)="commune.set($event)">
          <option value="">Toutes les communes</option>
          @for (c of communes(); track c) { <option [value]="c">{{ c }}</option> }</select></div>
    </div>
    <div class="filters" style="padding:0 20px 16px" role="group" aria-label="Type d'établissement">
      @for (f of facilities; track f.v) { <button class="chip" [class.sel]="facility() === f.v" [attr.aria-pressed]="facility() === f.v" (click)="facility.set(f.v)">{{ f.l }}</button> }
    </div>
  </div>

  <div class="card" aria-live="polite">
    <div class="card-header"><h2 class="card-title grow">{{ loading() ? 'Chargement…' : list().length + ' établissement' + (list().length > 1 ? 's' : '') }}</h2></div>
    @if (loadError()) { <div class="st"><div class="form-error" role="alert">{{ loadError() }}</div></div> }
    @for (s of list(); track s.id) {
      <div class="st">
        <div class="row"><b class="grow">{{ s.name }}</b>
          @if (s.facility_label) { <span class="badge badge-neutral">{{ s.facility_label }}</span> }</div>
        <p class="small muted">{{ place(s) }}{{ s.hours ? ' · ' + s.hours : '' }}</p>
        @if (s.address_hint) { <p class="small">{{ s.address_hint }}</p> }
        <div class="row">
          @if (s.rating_count) {
            <span class="small"><span class="stars" aria-hidden="true">{{ stars(s.rating_avg) }}</span>
              {{ fmt(s.rating_avg) }}/5 · {{ s.rating_count }} avis</span>
          } @else { <span class="small muted">Pas encore d'avis</span> }
          <span class="spacer"></span>
          <button class="btn btn-secondary btn-sm" (click)="open(s)">Lire ou donner un avis</button>
        </div>
      </div>
    } @empty { @if (!loading() && !loadError()) { <nk-empty text="Aucun établissement pour ce choix : élargissez la recherche (toutes les communes, tous les quartiers)." icon="heart" /> } }
  </div>
  <div class="alert alert-warn"><nk-icon name="shield" [size]="16" />
    <span>Les avis des familles parlent de l'accueil et de l'organisation : ce n'est pas une évaluation médicale.
      En cas d'urgence, rendez-vous au centre de santé le plus proche.</span></div>

  @if (selected(); as s) {
    <nk-modal [title]="'Avis · ' + s.name" (closed)="close()">
      @if (reviews(); as r) {
        <p>@if (r.rating_count) { <span class="stars" aria-hidden="true">{{ stars(r.rating_avg) }}</span> <b>{{ fmt(r.rating_avg) }}/5</b> · {{ r.rating_count }} avis }
          @else { Aucun avis pour le moment. }</p>
        @for (x of r.reviews; track x.id) {
          <div class="rv">
            <div class="row"><b class="grow">{{ x.author_label }}</b><span class="small muted">{{ x.updated_at | date: 'd MMM y' }}</span></div>
            <p class="small"><span class="stars" aria-hidden="true">{{ stars(x.rating) }}</span> {{ x.rating }}/5</p>
            @if (x.comment) { <p>{{ x.comment }}</p> }
            @if (x.hidden) { <p class="small muted">Masqué par l'administration : seul vous le voyez.</p> }
          </div>
        }
      } @else if (reviewsError()) { <div class="form-error" role="alert">{{ reviewsError() }}</div> }
      @else { <p class="muted">Chargement des avis…</p> }

      <h3 class="mt-4">{{ mine() ? 'Modifier mon avis' : 'Donner mon avis' }}</h3>
      <div class="form-group"><b id="rate-l">Ma note</b>
        <div class="rate" role="group" aria-labelledby="rate-l">
          @for (n of [1, 2, 3, 4, 5]; track n) {
            <button type="button" class="chip" [class.sel]="rating() === n" [attr.aria-pressed]="rating() === n"
              [attr.aria-label]="n + (n > 1 ? ' étoiles' : ' étoile')" (click)="rating.set(n)">{{ n }} ★</button>
          }
        </div></div>
      <div class="form-group"><label for="rc">Mon avis (facultatif)</label>
        <textarea id="rc" rows="3" maxlength="500" [ngModel]="comment()" (ngModelChange)="comment.set($event)"
          placeholder="Par exemple : accueil, attente, propreté, horaires"></textarea>
        <small class="muted">{{ comment().length }}/500 · Pas de nom, de numéro de téléphone ni d'information médicale :
          votre avis est lu par d'autres familles, sans votre nom.</small></div>
      @if (formError()) { <div class="form-error" role="alert">{{ formError() }}</div> }
      <div foot class="row">
        @if (mine()) { <button class="btn btn-ghost" [disabled]="busy()" (click)="remove(s)">Retirer mon avis</button> }
        <span class="spacer"></span>
        <button class="btn btn-secondary" (click)="close()">Fermer</button>
        <button class="btn btn-primary" [disabled]="busy() || !rating()" (click)="save(s)">{{ busy() ? 'Envoi…' : 'Publier mon avis' }}</button>
      </div>
    </nk-modal>
  }`,
})
export class EtablissementsPage {
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);
  private readonly route = inject(ActivatedRoute);
  private readonly off = inject(OfflineService);
  protected readonly demo = environment.demo;
  protected readonly facilities = FACILITIES;
  protected readonly stars = stars;
  protected readonly fmt = fmtRating;
  protected readonly loc = signal<Localities | null>(null);
  protected readonly ville = signal('');
  protected readonly quartier = signal('');
  protected readonly commune = signal('');
  protected readonly facility = signal('');
  protected readonly items = signal<Structure[]>([]);
  protected readonly loading = signal(true);
  protected readonly loadError = signal('');
  protected readonly selected = signal<Structure | null>(null);
  protected readonly reviews = signal<StructureReviews | null>(null);
  protected readonly reviewsError = signal('');
  protected readonly rating = signal(0);
  protected readonly comment = signal('');
  protected readonly busy = signal(false);
  protected readonly formError = signal('');
  protected readonly place = (s: Structure) => placeLabel({ quartier: s.area, commune: s.commune, ville: s.ville }, false);

  protected readonly villes = computed(() => this.loc()?.villes ?? []);
  private readonly villeObj = computed(() => this.villes().find((v) => same(v.name, this.ville())) ?? null);
  protected readonly quartiers = computed(() => {
    const v = this.villeObj();
    const all = v ? v.quartiers : this.villes().flatMap((x) => x.quartiers);
    const seen = new Map<string, { name: string; communes: string[] }>();
    for (const q of all) seen.set(q.name, { name: q.name, communes: [...new Set([...(seen.get(q.name)?.communes ?? []), ...q.communes])] });
    return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
  });
  protected readonly communes = computed(() => {
    const q = this.quartiers().find((x) => same(x.name, this.quartier()));
    if (q) return q.communes;
    const v = this.villeObj();
    return v ? v.communes : [...new Set(this.villes().flatMap((x) => x.communes))].sort();
  });
  /** Seuls les lieux où l'on consulte (CMS, hôpital, clinique) ont un type d'établissement. */
  protected readonly list = computed(() => this.items().filter((s) => s.facility));
  protected readonly mine = computed(() => this.reviews()?.reviews.find((r) => r.mine) ?? null);

  constructor() {
    this.api.localities().subscribe({ next: (l) => this.loc.set(l), error: () => {} });
    // Filtres : la liste est demandée au serveur (ville, quartier, commune, type).
    effect(() => {
      const p = { kind: 'MATERNITE,SANTE', ville: this.ville(), quartier: this.quartier(), commune: this.commune(), facility: this.facility() };
      untracked(() => this.load(p));
    });
    const id = Number(this.route.snapshot.queryParamMap.get('id'));
    if (id) this.api.structures({ kind: 'MATERNITE,SANTE' }).subscribe({ next: (all) => { const s = all.find((x) => x.id === id); if (s) this.open(s); }, error: () => {} });
  }

  private load(p: Record<string, string>) {
    this.loading.set(true);
    this.loadError.set('');
    this.api.structures(Object.fromEntries(Object.entries(p).filter(([, v]) => v))).subscribe({
      next: (s) => { this.items.set(s); this.loading.set(false); },
      error: (e) => { this.loading.set(false); this.loadError.set(this.off.offline() ? 'Liste indisponible sans internet : elle s’affichera au retour du réseau.' : errorMessage(e)); },
    });
  }

  protected setVille(v: string) {
    this.ville.set(v);
    // Le quartier et la commune choisis ne restent que s'ils existent dans la nouvelle ville.
    if (!this.quartiers().some((q) => same(q.name, this.quartier()))) this.quartier.set('');
    if (!this.communes().includes(this.commune())) this.commune.set('');
  }

  /** La commune est reconnue quand le quartier n'appartient qu'à une seule commune. */
  protected setQuartier(q: string) {
    this.quartier.set(q);
    const found = this.quartiers().find((x) => same(x.name, q));
    this.commune.set(found?.communes.length === 1 ? found.communes[0] : '');
  }

  protected open(s: Structure) {
    this.selected.set(s);
    this.reviews.set(null);
    this.reviewsError.set('');
    this.formError.set('');
    this.rating.set(0);
    this.comment.set('');
    this.api.structureReviews(s.id).subscribe({
      next: (r) => {
        this.reviews.set(r);
        const m = r.reviews.find((x) => x.mine);
        if (m) { this.rating.set(m.rating); this.comment.set(m.comment); }
      },
      error: (e) => this.reviewsError.set(this.off.offline() ? 'Avis indisponibles sans internet. Vous pouvez quand même écrire le vôtre : il partira au retour du réseau.' : errorMessage(e)),
    });
  }

  protected close() { this.selected.set(null); }

  protected save(s: Structure) {
    const comment = this.comment().trim();
    if (!this.rating()) { this.formError.set('Choisissez une note de 1 à 5 étoiles.'); return; }
    if (/(?:\+?\d[\d .-]{6,}\d)|(?:[\w.+-]+@[\w-]+\.[\w.]+)/.test(comment)) {
      this.formError.set("Retirez les numéros de téléphone et adresses e-mail : un avis est lu par d'autres familles.");
      return;
    }
    this.busy.set(true);
    this.formError.set('');
    this.api.saveReview(s.id, { rating: this.rating(), comment }).subscribe({
      next: (r) => {
        this.busy.set(false);
        if ((r as { pending?: boolean }).pending) {
          this.toast.queued('Avis gardé sur le téléphone : il sera publié au retour du réseau.');
          this.close();
          return;
        }
        this.toast.ok('Merci : votre avis est publié, sans votre nom.');
        this.open(s);
        this.load({ kind: 'MATERNITE,SANTE', ville: this.ville(), quartier: this.quartier(), commune: this.commune(), facility: this.facility() });
      },
      error: (e) => { this.busy.set(false); this.formError.set(errorMessage(e)); },
    });
  }

  protected remove(s: Structure) {
    this.busy.set(true);
    this.api.deleteReview(s.id).subscribe({
      next: (r) => {
        this.busy.set(false);
        if ((r as unknown as { pending?: boolean } | null)?.pending) { this.toast.queued('Retrait gardé sur le téléphone : il partira au retour du réseau.'); this.close(); return; }
        this.toast.ok('Votre avis est retiré.');
        this.open(s);
        this.load({ kind: 'MATERNITE,SANTE', ville: this.ville(), quartier: this.quartier(), commune: this.commune(), facility: this.facility() });
      },
      error: (e) => { this.busy.set(false); this.formError.set(errorMessage(e)); },
    });
  }
}
