import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/** Le fil du parcours, de la grossesse à 6 ans, avec la position de l'enfant (aucune donnée médicale : seulement l'âge). */
@Component({
  selector: 'nk-path',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<ol class="path" role="img" [attr.aria-label]="label()">
    @for (s of stops; track s; let i = $index) {
      <li [class.past]="i < at()" [class.here]="i === at()" [style.--p]="part() + '%'">
        @if (i === at()) { <i class="me"></i> }<span>{{ s }}</span></li>
    }
  </ol>`,
  host: { style: 'display:block;container-type:inline-size' },
})
export class JourneyPath {
  protected readonly stops = ['Grossesse', 'Naissance', '1 an', '2', '3', '4', '5', '6 ans'];
  /** Âge en mois ; null pendant la grossesse. */
  readonly months = input<number | null>(null);
  readonly pregnancyMonth = input<number | null>(null);
  protected readonly at = computed(() => {
    const m = this.months();
    return m === null ? 0 : Math.min(1 + Math.floor(m / 12), this.stops.length - 1);
  });
  /** Avancée dans le segment en cours, en %. */
  protected readonly part = computed(() => {
    const m = this.months();
    if (m === null) return Math.round(100 * Math.min((this.pregnancyMonth() ?? 1) / 10, 0.9));
    return m >= 72 ? 0 : Math.round(((m % 12) / 12) * 100);
  });
  protected readonly label = computed(() => {
    const m = this.months();
    return 'Parcours de la grossesse à 6 ans. Position actuelle : ' + (m === null ? 'grossesse' : m < 12 ? 'première année' : `${Math.floor(m / 12)} an${m >= 24 ? 's' : ''}`);
  });
}
