import { ChangeDetectionStrategy, Component, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { environment } from '../../environments/environment';
import { ApiService } from '../core/api.service';
import { JourneyPhase } from '../core/models';
import { JOURNEY_TEMPLATE } from '../core/demo/demo-db';
import { Icon, Logo } from '../shared/icon';
import { PageHeader } from '../shared/ui';

/** Parcours type de l'enfant, de la grossesse au préscolaire. */
@Component({
  selector: 'nk-journey-template',
  imports: [Icon, Logo, PageHeader, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
  @if (standalone()) {
    <div class="top-bar"><a class="logo" routerLink="/"><nk-logo [size]="34" /><div><span>NUNYA KIDS</span><small>← Accueil</small></div></a></div>
  }
  <div [class.main]="standalone()" [style.maxWidth]="standalone() ? '1200px' : null" [style.margin]="standalone() ? '0 auto' : null">
    <nk-page-header title="Parcours type de l’enfant" subtitle="De la grossesse à l’entrée au primaire (0–6 ans) · illustratif, à aligner sur les consignes officielles" />
    <div class="card">
      <div class="card-header"><span class="card-title">Étapes du parcours</span></div>
      @for (p of phases(); track p.n) {
        <div class="cal-phase-row" [class]="'cal-phase-row ' + (p.n < 3 ? 'ph-done' : p.n === 3 ? 'ph-actif' : 'ph-wait')">
          <div class="ph-num">{{ p.n }}</div>
          <div><div class="ph-title">{{ p.title }}</div><div class="ph-desc">{{ p.desc }}</div></div>
          <div class="ph-period">{{ p.period }}</div>
          <div class="ph-actors">{{ p.actors }}</div>
        </div>
      }
    </div>
    <div class="three-col">
      <div class="rule-card"><nk-icon name="shield" [size]="18" /> @if (demo) { Prototype : calendriers et contenus de démonstration. Dans le pilote, ils seront alignés sur les consignes officielles et validés par des professionnels avant d'être visibles. } @else { Étapes indicatives : les dates sont fixées par le centre de santé. }</div>
      <div class="rule-card"><nk-icon name="lock" [size]="18" /> Chaque acteur ne reçoit que les informations nécessaires à sa mission, avec le consentement du parent.</div>
      <div class="rule-card"><nk-icon name="info" [size]="18" /> Aucun diagnostic, aucun traitement recommandé : l’application organise, elle ne remplace pas les professionnels.</div>
    </div>
  </div>`,
})
export class JourneyTemplatePage {
  protected readonly demo = environment.demo;
  readonly standalone = input(false);
  protected readonly phases = signal<JourneyPhase[]>(JOURNEY_TEMPLATE);
  constructor() {
    // Le serveur fait foi quand il est joignable ; sinon le modèle embarqué est affiché.
    inject(ApiService).journeyTemplate().subscribe({ next: (p) => this.phases.set(p), error: () => {} });
  }
}
