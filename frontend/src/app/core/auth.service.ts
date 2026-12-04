import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Observable, tap } from 'rxjs';
import { environment } from '../../environments/environment';
import { AuthResponse, CodeRequired, CodeSent, DeviceSession, ROLE_HOME, Role, User } from './models';
import { OfflineService } from './offline/offline.service';

const TOKEN_KEY = 'nunya.token';
const USER_KEY = 'nunya.user';

function readStorage(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* stockage indisponible : la session reste en mémoire */
  }
}

/** Efface les réponses de l'API gardées par le service worker : elles appartiennent à la personne qui se déconnecte. */
async function clearSavedData() {
  try {
    for (const name of await caches.keys()) {
      if (!name.includes('donnees-deja-consultees')) continue;
      const cache = await caches.open(name);
      for (const request of await cache.keys()) await cache.delete(request);
    }
  } catch {
    /* pas de service worker (développement, navigateur ancien) */
  }
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly offline = inject(OfflineService);

  readonly token = signal<string | null>(readStorage(TOKEN_KEY));
  readonly user = signal<User | null>(this.restoreUser());
  readonly isLoggedIn = computed(() => !!this.token() && !!this.user());
  readonly role = computed(() => this.user()?.role ?? null);

  constructor() {
    this.offline.owner.set(this.token() ? this.user()?.id ?? null : null);
  }

  private restoreUser(): User | null {
    const raw = readStorage(USER_KEY);
    try {
      return raw ? (JSON.parse(raw) as User) : null;
    } catch {
      return null;
    }
  }

  private store(res: AuthResponse) {
    this.token.set(res.token);
    writeStorage(TOKEN_KEY, res.token);
    this.storeUser(res.user);
    this.offline.setOwner(res.user.id);
  }

  private storeUser(u: User) {
    this.user.set(u);
    writeStorage(USER_KEY, JSON.stringify(u));
  }

  private post<T>(path: string, body: unknown): Observable<T> {
    return this.http.post<T>(`${environment.apiUrl}/auth/${path}`, body);
  }

  /** Les professionnels peuvent recevoir `code_required` : la connexion se termine alors avec `confirmLogin`. */
  login(username: string, password: string, role?: Role): Observable<AuthResponse | CodeRequired> {
    return this.post<AuthResponse | CodeRequired>('login/', { username, password, role })
      .pipe(tap((r) => { if ('token' in r) this.store(r); }));
  }
  confirmLogin(challenge: string, code: string): Observable<AuthResponse> {
    return this.post<AuthResponse>('login/code/', { challenge, code }).pipe(tap((r) => this.store(r)));
  }

  register(payload: Record<string, unknown>): Observable<AuthResponse> {
    return this.post<AuthResponse>('register/', payload).pipe(tap((r) => this.store(r)));
  }

  // mot de passe oublié
  forgotPassword(username: string) { return this.post<{ challenge: string; detail: string }>('password/forgot/', { username }); }
  resetPassword(challenge: string, code: string, password: string): Observable<AuthResponse> {
    return this.post<AuthResponse>('password/reset/', { challenge, code, password }).pipe(tap((r) => this.store(r)));
  }

  // page « Mon compte »
  changePassword(current_password: string, password: string): Observable<AuthResponse> {
    return this.post<AuthResponse>('password/', { current_password, password }).pipe(tap((r) => this.store(r)));
  }
  sendPhoneCode(phone: string, current_password?: string) { return this.post<CodeSent>('phone/', { phone, current_password }); }
  confirmPhone(challenge: string, code: string): Observable<User> {
    return this.post<User>('phone/confirm/', { challenge, code }).pipe(tap((u) => this.storeUser(u)));
  }
  sessions() { return this.http.get<DeviceSession[]>(`${environment.apiUrl}/auth/sessions/`); }
  /** Sans numéro : déconnecte tous les autres appareils. */
  closeSession(id?: number) { return this.http.delete<void>(`${environment.apiUrl}/auth/sessions/${id ? id + '/' : ''}`); }

  // données personnelles
  acceptTerms(): Observable<User> { return this.post<User>('terms/', {}).pipe(tap((u) => this.storeUser(u))); }
  exportAccount() { return this.http.get<unknown>(`${environment.apiUrl}/auth/export/`); }
  deleteAccount(password: string) {
    return this.post<void>('delete/', { password }).pipe(tap(() => { this.clear(); this.router.navigateByUrl('/'); }));
  }

  refreshMe(): Observable<User> {
    return this.http.get<User>(`${environment.apiUrl}/auth/me/`).pipe(tap((u) => this.storeUser(u)));
  }
  updateMe(patch: Partial<User>): Observable<User> {
    return this.http.patch<User>(`${environment.apiUrl}/auth/me/`, patch).pipe(tap((u) => this.storeUser(u)));
  }

  accountLink(): string {
    return `${this.homeFor()}/compte`;
  }

  homeFor(role: Role | null = this.role()): string {
    return role ? ROLE_HOME[role] : '/connexion';
  }

  logout() {
    if (this.token()) this.http.post(`${environment.apiUrl}/auth/logout/`, {}).subscribe({ error: () => {} });
    this.clear();
    this.router.navigateByUrl('/connexion');
  }

  /** Connexion expirée : les actions faites hors connexion attendent que la même personne se reconnecte. */
  expire() {
    this.forget();
    this.router.navigate(['/connexion'], { queryParams: { expiree: 1 } });
  }

  clear() {
    this.offline.clear(); // rien ne reste sur le téléphone après la déconnexion
    this.forget();
  }

  private forget() {
    void clearSavedData();
    this.offline.owner.set(null);
    this.token.set(null);
    this.user.set(null);
    writeStorage(TOKEN_KEY, null);
    writeStorage(USER_KEY, null);
  }
}
