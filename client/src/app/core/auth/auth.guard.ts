import { CanActivateFn, Router } from '@angular/router';
import { inject } from '@angular/core';
import { AuthService } from './auth.service';
import { isTokenExpired } from './token';

/** Signed-in pages: without a usable token (none, or expired), go to /login. */
export const authGuard: CanActivateFn = () => {
  const token = inject(AuthService).getToken();
  return token && !isTokenExpired(token) ? true : inject(Router).createUrlTree(['/login']);
};
