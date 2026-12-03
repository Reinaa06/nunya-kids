import { HttpErrorResponse, HttpInterceptorFn, HttpResponse } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, of, throwError } from 'rxjs';
import { environment } from '../../../environments/environment';
import { AuthService } from '../auth.service';
import { OfflineService, newClientId, queueLabel } from './offline.service';

const NEEDS_NETWORK = "Cette action nécessite une connexion internet. Elle n'a pas été enregistrée : réessayez quand le réseau sera revenu.";

/**
 * Donne un identifiant unique à chaque action modifiante et la met en file d'attente hors connexion.
 * Placé après l'ajout du jeton et avant le backend de démonstration.
 */
export const offlineInterceptor: HttpInterceptorFn = (req, next) => {
  const base = environment.apiUrl;
  if (!req.url.startsWith(base) || !['POST', 'PATCH', 'PUT', 'DELETE'].includes(req.method) || req.headers.has('X-Client-Id')) {
    return next(req);
  }
  const offline = inject(OfflineService);
  const auth = inject(AuthService);
  const query = req.params.toString();
  const path = '/api' + new URL(req.url, 'http://x').pathname.slice(new URL(base, 'http://x').pathname.length) + (query ? `?${query}` : '');
  const label = queueLabel(req.method, path);
  if (!label) {
    // Mode serveur : ces actions demandent le réseau. En démonstration, la base du navigateur suffit.
    if (offline.offline() && !environment.demo && !path.startsWith('/api/auth/logout/')) {
      return throwError(() => new HttpErrorResponse({ status: 503, error: { detail: NEEDS_NETWORK }, url: req.url }));
    }
    return next(req);
  }
  const clientId = newClientId();
  const withId = req.clone({ setHeaders: { 'X-Client-Id': clientId } });
  const keep = () => offline.enqueue({
    client_id: clientId, created_at: new Date().toISOString(), method: req.method, path, body: req.body ?? {}, label,
    user_id: auth.user()?.id ?? null,
  });
  /** Réponse provisoire en mode serveur : l'action est gardée et partira au retour du réseau. */
  const provisional = () => of(new HttpResponse({
    status: 202, url: req.url,
    body: { ...(typeof req.body === 'object' && req.body ? req.body : {}), pending: true, client_id: clientId },
  }));

  if (offline.offline()) {
    keep();
    // Démonstration : la base du navigateur applique l'action tout de suite ; l'envoi au « serveur » sera dédoublonné.
    return environment.demo ? next(withId) : provisional();
  }
  if (environment.demo) return next(withId);
  return next(withId).pipe(
    catchError((err: HttpErrorResponse) => {
      // Réseau coupé pendant l'envoi : l'action n'est pas perdue.
      if (err.status === 0) { keep(); offline.networkOnline.set(false); return provisional(); }
      return throwError(() => err);
    }),
  );
};
