import { DOCUMENT } from '@angular/common';
import { Injectable, effect, inject, signal } from '@angular/core';

export type Theme = 'clair' | 'sombre' | 'contraste' | 'confort';
export type TextSize = '100' | '115' | '130' | '150';
export type Spacing = 'normal' | 'large';
export type Motion = 'systeme' | 'reduit' | 'normal';

export interface DisplayPrefs {
  theme: Theme;
  text: TextSize;
  spacing: Spacing;
  motion: Motion;
}

const KEY = 'nunya.a11y';
export const DEFAULT_PREFS: DisplayPrefs = { theme: 'clair', text: '100', spacing: 'normal', motion: 'systeme' };

/**
 * Préférences d'affichage (thème, taille et espacement du texte, animations).
 * Appliquées sous forme d'attributs sur <html> (voir la fin de styles.css)
 * et conservées dans le navigateur entre les sessions.
 */
@Injectable({ providedIn: 'root' })
export class AccessibilityService {
  private readonly doc = inject(DOCUMENT);
  readonly prefs = signal<DisplayPrefs>(this.load());

  constructor() {
    effect(() => {
      const p = this.prefs();
      const root = this.doc.documentElement;
      root.setAttribute('data-theme', p.theme);
      root.setAttribute('data-text', p.text);
      root.setAttribute('data-spacing', p.spacing);
      // « système » : on laisse la règle CSS prefers-reduced-motion décider.
      if (p.motion === 'systeme') root.removeAttribute('data-motion');
      else root.setAttribute('data-motion', p.motion);
      const meta = this.doc.querySelector('meta[name="theme-color"]');
      meta?.setAttribute('content', p.theme === 'sombre' ? '#0F1B23' : p.theme === 'contraste' ? '#00315C' : '#17476F');
      try {
        localStorage.setItem(KEY, JSON.stringify(p));
      } catch {
        /* stockage indisponible : préférences gardées pour la session */
      }
    });
  }

  update(patch: Partial<DisplayPrefs>) {
    this.prefs.update((p) => ({ ...p, ...patch }));
  }

  reset() {
    this.prefs.set({ ...DEFAULT_PREFS });
  }

  private load(): DisplayPrefs {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const p = { ...DEFAULT_PREFS, ...(JSON.parse(raw) as Partial<DisplayPrefs>) };
        if (isValid(p)) return p;
      }
    } catch {
      /* ignore */
    }
    return { ...DEFAULT_PREFS };
  }
}

function isValid(p: DisplayPrefs): boolean {
  return ['clair', 'sombre', 'contraste', 'confort'].includes(p.theme)
    && ['100', '115', '130', '150'].includes(p.text)
    && ['normal', 'large'].includes(p.spacing)
    && ['systeme', 'reduit', 'normal'].includes(p.motion);
}
