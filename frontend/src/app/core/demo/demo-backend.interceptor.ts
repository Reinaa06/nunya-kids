import { HttpErrorResponse, HttpInterceptorFn, HttpResponse } from '@angular/common/http';
import { delay, of, throwError } from 'rxjs';
import { environment } from '../../../environments/environment';
import { ApiError, DemoDb } from './demo-db';

let db: DemoDb | null = null;
export function demoDb(): DemoDb {
  return (db ??= new DemoDb());
}

/**
 * En mode démo, intercepte les appels /api/* et les sert depuis DemoDb,
 * avec une petite latence pour rester réaliste. Les autres requêtes passent.
 */
export const demoBackendInterceptor: HttpInterceptorFn = (req, next) => {
  const base = environment.apiUrl;
  if (!environment.demo || !req.url.startsWith(base)) return next(req);

  const url = new URL(req.url, 'http://demo.local');
  const path = url.pathname.slice(new URL(base, 'http://demo.local').pathname.length);
  const query = new URLSearchParams(url.search);
  req.params.keys().forEach((k) => query.set(k, req.params.get(k) ?? ''));
  const token = req.headers.get('Authorization')?.replace(/^Token\s+/, '') ?? null;
  const clientId = req.headers.get('X-Client-Id');

  try {
    const res = demoDb().handle(req.method, path, query, req.body, token, clientId, req.headers.get('X-Contributor'));
    const body = res.body === undefined ? null : structuredClone(res.body);
    return of(new HttpResponse({ status: res.status, body, url: req.url })).pipe(delay(120));
  } catch (e) {
    if (e instanceof ApiError) {
      return throwError(() => new HttpErrorResponse({ status: e.status, error: e.body, url: req.url })).pipe(delay(120));
    }
    console.error('[démo]', e);
    return throwError(() => new HttpErrorResponse({ status: 500, error: { detail: 'Erreur interne de la démo.' } }));
  }
};
