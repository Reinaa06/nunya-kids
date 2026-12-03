import { Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { AccessibilityService } from './core/accessibility.service';
import { AppUpdate } from './shared/app-update';
import { ConfirmHost, Toasts } from './shared/ui';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, Toasts, ConfirmHost, AppUpdate],
  template: `<router-outlet /><nk-toasts /><nk-confirm-host /><nk-app-update />`,
})
export class App {
  // Instancié au démarrage pour appliquer les préférences d'affichage dès le premier écran.
  private readonly a11y = inject(AccessibilityService);

  constructor() {
    labelTableCells();
  }
}

/**
 * Sur téléphone, les tableaux des professionnels s'affichent en cartes (voir styles.css) :
 * chaque cellule reçoit le nom de sa colonne (data-label), lu depuis l'en-tête du tableau.
 */
function labelTableCells() {
  if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return;
  let pending = false;
  const run = () => {
    pending = false;
    document.querySelectorAll('table').forEach((table) => {
      const heads = Array.from(table.querySelectorAll('thead th')).map((th) => (th.textContent ?? '').trim());
      if (!heads.length) return;
      table.querySelectorAll('tbody tr').forEach((tr) => {
        Array.from(tr.children).forEach((td, i) => {
          const label = heads[i] ?? '';
          if (td.getAttribute('data-label') !== label) td.setAttribute('data-label', label);
        });
      });
    });
  };
  new MutationObserver(() => {
    if (!pending) { pending = true; requestAnimationFrame(run); }
  }).observe(document.documentElement, { childList: true, subtree: true });
}
