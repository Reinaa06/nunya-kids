import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { Injectable, inject, signal, untracked } from '@angular/core';
import { NavigationEnd, NavigationStart, Router } from '@angular/router';
import { finalize, tap } from 'rxjs';
import { environment } from '../../environments/environment';

/**
 * État de lecture de l'écran affiché : évite d'annoncer « Aucun rendez-vous »
 * pendant un chargement ou quand le serveur n'a pas répondu.
 */
@Injectable({ providedIn: 'root' })
export class LoadState {
  /** Première lecture des données de l'écran en cours. */
  readonly loading = signal(true);
  /** Une lecture au moins a échoué (réseau coupé ou serveur en panne). */
  readonly failed = signal(false);
  private running = 0;

  constructor() {
    inject(Router).events.subscribe((e) => {
      if (e instanceof NavigationStart) { this.failed.set(false); this.loading.set(true); }
      if (e instanceof NavigationEnd) this.settle();
    });
    this.settle();
  }

  begin() { this.running++; }

  end() {
    this.running--;
    this.settle();
  }

  /** Court délai : certaines lectures en déclenchent une autre (profils, puis étapes). */
  private settle() {
    setTimeout(() => { if (!this.running) this.loading.set(false); }, 80);
  }
}

/** Suit les lectures envoyées au serveur. Les refus (droits, élément supprimé) restent gérés par chaque écran. */
export const loadStateInterceptor: HttpInterceptorFn = (req, next) => {
  if (req.method !== 'GET' || !req.url.startsWith(environment.apiUrl)) return next(req);
  const state = inject(LoadState);
  state.begin();
  return next(req).pipe(
    tap({ error: (e: HttpErrorResponse) => { if (e.status === 0 || e.status >= 500) untracked(() => state.failed.set(true)); } }),
    finalize(() => state.end()),
  );
};
