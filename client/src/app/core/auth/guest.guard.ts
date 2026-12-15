import { CanActivateFn, Router } from '@angular/router';
import { inject } from '@angular/core';
import { AuthService } from './auth.service';
import { isTokenExpired } from './token';

/**
 * The landing page (`/`) is for guests; a signed-in user goes to /home (D-23). An expired token
 * counts as none, so a visitor whose demo has ended sees the landing page and its demo button.
 */
export const guestGuard: CanActivateFn = () => {
  const token = inject(AuthService).getToken();
  return token && !isTokenExpired(token) ? inject(Router).createUrlTree(['/home']) : true;
};
