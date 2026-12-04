import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, throwError } from 'rxjs';
import { environment } from '../../environments/environment';
import { AuthService } from './auth.service';

/** Ajoute le jeton de l'appareil et renvoie vers la connexion si la session a expiré. */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  const token = auth.token();
  const authReq = token ? req.clone({ setHeaders: { Authorization: `Token ${token}` } }) : req;
  return next(authReq).pipe(
    catchError((err: HttpErrorResponse) => {
      // Une réponse tardive à un ancien jeton (mot de passe changé entre-temps) ne ferme pas la nouvelle connexion.
      if (err.status === 401 && token && auth.token() === token) {
        if (environment.demo) { auth.clear(); router.navigateByUrl('/connexion'); } else auth.expire();
      } else if (err.status === 403 && err.error?.code === 'setup_required') {
        auth.refreshMe().subscribe({ next: () => router.navigateByUrl(auth.accountLink()), error: () => {} });
      }
      return throwError(() => err);
    }),
  );
};
