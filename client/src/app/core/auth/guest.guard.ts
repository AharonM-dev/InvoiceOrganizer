import { CanActivateFn, Router } from '@angular/router';
import { inject } from '@angular/core';
import { AuthService } from './auth.service';

/** The landing page (`/`) is for guests; a signed-in user goes to /home (D-23). */
export const guestGuard: CanActivateFn = () => {
  const token = inject(AuthService).getToken();
  return token ? inject(Router).createUrlTree(['/home']) : true;
};
