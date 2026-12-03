import { ChangeDetectionStrategy, Component, inject, input, signal } from '@angular/core';
import { AccessibilityService, DisplayPrefs } from '../core/accessibility.service';
import { Icon } from './icon';
import { Modal } from './ui';

interface Choice<T> { v: T; l: string; hint?: string; swatch?: string; }

/** Bouton « Affichage » + fenêtre des préférences visuelles. */
@Component({
  selector: 'nk-display-settings',
  imports: [Icon, Modal],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
  <button type="button" class="a11y-btn" [class.on-light]="onLight()" (click)="open.set(true)"
    aria-haspopup="dialog" aria-label="Réglages d'affichage" title="Réglages d'affichage : thème, taille du texte, animations">
    <nk-icon name="eye" [size]="15" /><span class="a11y-txt">Affichage</span></button>

  @if (open()) {
    <nk-modal title="Réglages d'affichage" (closed)="open.set(false)">
      <p class="small muted" style="line-height:1.6">Adaptez l'écran à votre vue. Vos choix sont gardés sur cet appareil.
        Ils ne remplacent pas un avis médical ou une aide visuelle spécialisée.</p>

      <div class="opt-group" role="radiogroup" aria-labelledby="lbl-theme">
        <span class="opt-label" id="lbl-theme">Thème</span>
        <div class="opt-row">
          @for (c of themes; track c.v) {
            <button type="button" class="opt" role="radio" [attr.aria-checked]="p().theme === c.v" (click)="set({ theme: c.v })">
              <span class="swatch" [style.background]="c.swatch" aria-hidden="true"></span>
              {{ c.l }} @if (p().theme === c.v) { <span class="tick" aria-hidden="true">✓</span> }
            </button>
          }
        </div>
        <span class="small muted">{{ hint(themes, p().theme) }}</span>
      </div>

      <div class="opt-group" role="radiogroup" aria-labelledby="lbl-text">
        <span class="opt-label" id="lbl-text">Taille du texte</span>
        <div class="opt-row">
          @for (c of sizes; track c.v) {
            <button type="button" class="opt" role="radio" [attr.aria-checked]="p().text === c.v" (click)="set({ text: c.v })">
              <span [style.fontSize.px]="12 * (+c.v / 100)" style="font-weight:700" aria-hidden="true">Aa</span>{{ c.l }}
            </button>
          }
        </div>
      </div>

      <div class="opt-group" role="radiogroup" aria-labelledby="lbl-spacing">
        <span class="opt-label" id="lbl-spacing">Espacement du texte</span>
        <div class="opt-row two">
          @for (c of spacings; track c.v) {
            <button type="button" class="opt" role="radio" [attr.aria-checked]="p().spacing === c.v" (click)="set({ spacing: c.v })">{{ c.l }}</button>
          }
        </div>
      </div>

      <div class="opt-group" role="radiogroup" aria-labelledby="lbl-motion">
        <span class="opt-label" id="lbl-motion">Animations</span>
        <div class="opt-row" style="grid-template-columns:repeat(3,1fr)">
          @for (c of motions; track c.v) {
            <button type="button" class="opt" role="radio" [attr.aria-checked]="p().motion === c.v" (click)="set({ motion: c.v })">{{ c.l }}</button>
          }
        </div>
      </div>

      <div foot class="row">
        <button type="button" class="btn btn-secondary" (click)="a11y.reset()">Réglages par défaut</button>
        <button type="button" class="btn btn-primary" (click)="open.set(false)">Terminé</button>
      </div>
    </nk-modal>
  }`,
})
export class DisplaySettings {
  protected readonly a11y = inject(AccessibilityService);
  readonly onLight = input(false);
  protected readonly open = signal(false);
  protected readonly p = this.a11y.prefs;

  protected readonly themes: Choice<DisplayPrefs['theme']>[] = [
    { v: 'clair', l: 'Clair', swatch: 'linear-gradient(135deg,#F1F7FA 50%,#17476F 50%)', hint: 'Thème habituel de NUNYA KIDS.' },
    { v: 'sombre', l: 'Sombre', swatch: 'linear-gradient(135deg,#16252F 50%,#8CC8F0 50%)', hint: 'Fond sombre : moins d’éblouissement le soir ou en cas de sensibilité à la lumière.' },
    { v: 'contraste', l: 'Contraste élevé', swatch: 'linear-gradient(135deg,#FFFFFF 50%,#000000 50%)', hint: 'Noir sur blanc, bordures épaisses et liens soulignés : pour la basse vision.' },
    { v: 'confort', l: 'Confort', swatch: 'linear-gradient(135deg,#E3E8E6 50%,#2A4253 50%)', hint: 'Fond moins lumineux, contrastes conservés : pour lire longtemps.' },
  ];
  protected readonly sizes: Choice<DisplayPrefs['text']>[] = [
    { v: '100', l: '100 %' }, { v: '115', l: '115 %' }, { v: '130', l: '130 %' }, { v: '150', l: '150 %' },
  ];
  protected readonly spacings: Choice<DisplayPrefs['spacing']>[] = [{ v: 'normal', l: 'Normal' }, { v: 'large', l: 'Augmenté' }];
  protected readonly motions: Choice<DisplayPrefs['motion']>[] = [
    { v: 'systeme', l: 'Comme le téléphone' }, { v: 'reduit', l: 'Réduites' }, { v: 'normal', l: 'Normales' },
  ];

  protected set(patch: Partial<DisplayPrefs>) { this.a11y.update(patch); }
  protected hint<T>(list: Choice<T>[], v: T) { return list.find((c) => c.v === v)?.hint ?? ''; }
}
