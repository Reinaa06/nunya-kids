import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Observable, tap } from 'rxjs';
import { environment } from '../../environments/environment';
import { AuthResponse, ROLE_HOME, Role, User } from './models';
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

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly offline = inject(OfflineService);

  readonly token = signal<string | null>(readStorage(TOKEN_KEY));
  readonly user = signal<User | null>(this.restoreUser());
  readonly isLoggedIn = computed(() => !!this.token() && !!this.user());
  readonly role = computed(() => this.user()?.role ?? null);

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
    this.user.set(res.user);
    writeStorage(TOKEN_KEY, res.token);
    writeStorage(USER_KEY, JSON.stringify(res.user));
  }

  login(username: string, password: string, role?: Role): Observable<AuthResponse> {
    return this.http
      .post<AuthResponse>(`${environment.apiUrl}/auth/login/`, { username, password, role })
      .pipe(tap((r) => this.store(r)));
  }

  register(payload: Record<string, unknown>): Observable<AuthResponse> {
    return this.http.post<AuthResponse>(`${environment.apiUrl}/auth/register/`, payload).pipe(tap((r) => this.store(r)));
  }

  updateMe(patch: Partial<User>): Observable<User> {
    return this.http.patch<User>(`${environment.apiUrl}/auth/me/`, patch).pipe(
      tap((u) => {
        this.user.set(u);
        writeStorage(USER_KEY, JSON.stringify(u));
      }),
    );
  }

  homeFor(role: Role | null = this.role()): string {
    return role ? ROLE_HOME[role] : '/connexion';
  }

  logout() {
    if (this.token()) this.http.post(`${environment.apiUrl}/auth/logout/`, {}).subscribe({ error: () => {} });
    this.clear();
    this.router.navigateByUrl('/connexion');
  }

  clear() {
    this.offline.clear(); // rien ne reste sur le téléphone après la déconnexion
    this.token.set(null);
    this.user.set(null);
    writeStorage(TOKEN_KEY, null);
    writeStorage(USER_KEY, null);
  }
}
