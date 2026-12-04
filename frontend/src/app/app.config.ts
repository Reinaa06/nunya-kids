import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { ApplicationConfig, isDevMode, LOCALE_ID, provideBrowserGlobalErrorListeners } from '@angular/core';
import { registerLocaleData } from '@angular/common';
import localeFr from '@angular/common/locales/fr';
import { provideRouter, withComponentInputBinding, withHashLocation, withInMemoryScrolling } from '@angular/router';
import { provideServiceWorker } from '@angular/service-worker';

import { routes } from './app.routes';
import { authInterceptor } from './core/auth.interceptor';
import { demoBackendInterceptor } from './core/demo/demo-backend.interceptor';
import { loadStateInterceptor } from './core/load-state';
import { offlineInterceptor } from './core/offline/offline.interceptor';

registerLocaleData(localeFr);

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    { provide: LOCALE_ID, useValue: 'fr-FR' },
    // Routage par « # » : fonctionne sur tout hébergement statique sans réécriture d'URL.
    provideRouter(routes, withHashLocation(), withComponentInputBinding(), withInMemoryScrolling({ scrollPositionRestoration: 'top', anchorScrolling: 'enabled' })),
    // L'ordre compte : suivi du chargement, jeton, puis identifiant d'action et file d'attente hors connexion, puis backend démo.
    provideHttpClient(withInterceptors([loadStateInterceptor, authInterceptor, offlineInterceptor, demoBackendInterceptor])),
    provideServiceWorker('ngsw-worker.js', {
      // Actif aussi en démo : la démo du jury doit s'ouvrir sans internet.
      enabled: !isDevMode(),
      registrationStrategy: 'registerWhenStable:5000',
    }),
  ],
};
