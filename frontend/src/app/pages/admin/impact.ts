import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { ApiService, errorMessage } from '../../core/api.service';
import { ImpactStats } from '../../core/models';
import { DIMENSIONS } from '../../shared/dimensions';
import { Icon } from '../../shared/icon';
import { PageHeader } from '../../shared/ui';

interface Tile { k: string; v: string; s: string; pct?: number | null; }

/** Indicateurs d'impact : calculés par l'application, jamais nominatifs. */
@Component({
  selector: 'nk-impact',
  imports: [PageHeader, Icon, DatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
  <nk-page-header title="Indicateurs d'impact" subtitle="Ce que NUNYA KIDS permet de suivre, de la grossesse à l'entrée au primaire" />
  @if (data()?.donnees_fictives) { <div class="alert alert-warn" role="note"><nk-icon name="info" [size]="18" />
    <span><strong>Données de démonstration, pas des résultats réels.</strong> Les chiffres ci-dessous sont calculés à partir du jeu de données fictif.
      Dans le pilote, les mêmes indicateurs seraient suivis par district, sans aucune donnée nominative.</span></div> }
  @if (error()) { <div class="form-error">{{ error() }}</div> }
  @for (g of groups(); track g.title) {
    <h2 class="section-h">{{ g.title }}</h2>
    <div class="impact-grid">
      @for (t of g.tiles; track t.k) {
        <div class="impact-card"><div class="k">{{ t.k }}</div><div class="v">{{ t.v }}</div><div class="s">{{ t.s }}</div>
          @if (t.pct !== undefined && t.pct !== null) {
            <div class="meter" role="img" [attr.aria-label]="t.pct + ' %'"><span [style.width.%]="t.pct"></span></div>
          }
        </div>
      }
    </div>
  }
  @if (data(); as d) { <p class="small muted">Calculé le {{ d.generated_at | date: 'd MMMM y à HH:mm' }} · {{ d.note }}</p> }
  `,
})
export class ImpactPage {
  private readonly api = inject(ApiService);
  protected readonly data = signal<ImpactStats | null>(null);
  protected readonly error = signal('');

  protected readonly groups = computed(() => {
    const d = this.data();
    if (!d) return [];
    const n = (x: number | null | undefined, unit = '') => (x === null || x === undefined ? '—' : `${x}${unit}`);
    const dims = (d.dimensions ?? []).map((x) => ({
      k: x.label, v: n(x.profils_concernes_pct, ' %'), pct: x.profils_concernes_pct,
      s: `des profils ont une étape dans cette dimension · ${x.faites} étape${x.faites > 1 ? 's' : ''} faite${x.faites > 1 ? 's' : ''} sur ${x.etapes} · soutient : ${DIMENSIONS.find((y) => y.code === x.code)?.domains.join(', ').toLowerCase() ?? ''}`,
    }));
    return [
      ...(dims.length ? [{ title: 'Les 5 dimensions de la petite enfance', tiles: dims as Tile[] }] : []),
      { title: 'Suivi des familles', tiles: [
        { k: 'Grossesses suivies', v: n(d.profils.grossesses_suivies), s: 'profils créés pendant la grossesse' },
        { k: 'Enfants suivis', v: n(d.profils.enfants_suivis), s: 'de 0 à 6 ans' },
        { k: 'Consentement au partage', v: n(d.profils.consentement_partage_pct, ' %'), s: 'des profils', pct: d.profils.consentement_partage_pct },
      ] as Tile[] },
      { title: 'Rendez-vous et rappels', tiles: [
        { k: 'Rendez-vous honorés', v: n(d.rendez_vous.taux_honores_pct, ' %'), s: `${d.rendez_vous.honores} sur ${d.rendez_vous.passes_fixes_par_un_professionnel} fixés par un professionnel`, pct: d.rendez_vous.taux_honores_pct },
        { k: 'À régulariser', v: n(d.rendez_vous.a_regulariser), s: 'rendez-vous passés sans réponse de la famille' },
        { k: 'Rappels envoyés', v: n(d.rendez_vous.rappels_envoyes), s: `dont ${d.rendez_vous.rappels_par_sms} par SMS discret` },
      ] as Tile[] },
      { title: 'Orientations vers les services', tiles: [
        { k: 'Orientations confirmées', v: n(d.orientations.taux_confirmation_pct, ' %'), s: `${d.orientations.confirmees} sur ${d.orientations.creees} créées`, pct: d.orientations.taux_confirmation_pct },
        { k: 'Délai moyen', v: n(d.orientations.delai_moyen_jours, ' j'), s: 'entre la création et la prise en charge' },
        { k: 'À relancer', v: n(d.orientations.en_attente_plus_de_3_jours), s: 'sans retour depuis plus de 3 jours' },
      ] as Tile[] },
      { title: 'Naissances et état civil (suivi, pas un acte officiel)', tiles: [
        { k: 'Naissances déclarées', v: n(d.naissances.declarees), s: 'par le centre de santé' },
        { k: 'Transmises à la mairie', v: n(d.naissances.transmises_a_la_mairie), s: `${d.naissances.confirmees_par_la_mairie} confirmées par la mairie` },
        { k: 'En attente de la famille', v: n(d.naissances.en_attente_de_la_famille), s: 'information ou pièce demandée' },
      ] as Tile[] },
      { title: 'Inclusion', tiles: [
        { k: 'Familles sans smartphone', v: n(d.inclusion.rappels_relayes_familles_sans_smartphone), s: `rappels relayés par un agent · ${d.inclusion.rappels_relayes_termines} faits` },
        { k: 'Parents en langue locale', v: n(d.inclusion.parents_langue_locale), s: 'éwé ou kabyè choisi comme langue' },
        { k: 'Demandes des familles', v: n(d.inclusion.demandes_des_familles), s: 'accompagnement, inscription, report' },
      ] as Tile[] },
    ];
  });

  constructor() {
    this.api.impact().subscribe({ next: (d) => this.data.set(d), error: (e) => this.error.set(errorMessage(e)) });
  }
}
