import { CanActivateFn, Router } from '@angular/router';
import { inject } from '@angular/core';
import { AuthService } from './auth.service';

/** Signed-in pages: without a token, go to /login. */
export const authGuard: CanActivateFn = () => {
  const token = inject(AuthService).getToken();
  return token ? true : inject(Router).createUrlTree(['/login']);
};
