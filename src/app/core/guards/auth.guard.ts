import { inject } from '@angular/core';
import { Router, CanActivateFn } from '@angular/router';
import { AuthService } from '../services/auth.service';
import { hasAcceptedNotice } from '../../data/privacy-notice';

export const authGuard: CanActivateFn = async (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);

  // Wait for auth to initialize
  await auth.waitForInit();

  if (auth.isAuthenticated()) {
    // Supabase falls back to the site root when the redirect URL is not allowed.
    if (auth.mustResetPassword()) {
      return router.createUrlTree(['/auth/reset-password']);
    }
    if (!hasAcceptedNotice(auth.user())) {
      return router.createUrlTree(['/aceptar-aviso'], { queryParams: { volver: state.url } });
    }
    return true;
  }

  router.navigate(['/auth/login']);
  return false;
};

export const publicGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);

  // Wait for auth to initialize
  await auth.waitForInit();

  if (!auth.isAuthenticated()) {
    return true;
  }

  router.navigate(['/dashboard']);
  return false;
};

/** Only for signed-in accounts that still have to answer the notice. */
export const acceptNoticeGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);

  await auth.waitForInit();

  if (!auth.isAuthenticated()) return router.createUrlTree(['/auth/login']);
  return hasAcceptedNotice(auth.user()) ? router.createUrlTree(['/dashboard']) : true;
};
