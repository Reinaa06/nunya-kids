import { inject } from '@angular/core';
import { CanActivateChildFn, CanActivateFn, Router } from '@angular/router';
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

/** Compte à finaliser (mot de passe provisoire, téléphone d'un professionnel) : seule la page « Mon compte » s'ouvre. */
export const setupGuard: CanActivateChildFn = (_route, state) => {
  const auth = inject(AuthService);
  if (!auth.user()?.setup_required?.length || state.url.split('?')[0] === auth.accountLink()) return true;
  return inject(Router).parseUrl(auth.accountLink());
};

export const anyAuthGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  return auth.isLoggedIn() ? true : inject(Router).parseUrl('/connexion');
};
