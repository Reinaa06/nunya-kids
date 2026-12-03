import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from './auth.service';
import { Role } from './models';

/** Accès par rôle : chaque acteur n'entre que dans son espace. */
export function roleGuard(...roles: Role[]): CanActivateFn {
  return () => {
    const auth = inject(AuthService);
    const router = inject(Router);
    const role = auth.role();
    if (!auth.isLoggedIn() || !role) return router.parseUrl('/connexion');
    return roles.includes(role) ? true : router.parseUrl(auth.homeFor(role));
  };
}

export const anyAuthGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  return auth.isLoggedIn() ? true : inject(Router).parseUrl('/connexion');
};
