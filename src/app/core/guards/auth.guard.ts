import { inject } from '@angular/core';
import { Router, CanActivateFn } from '@angular/router';
import { AuthService } from '../services/auth.service';

export const authGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);

  // Wait for auth to initialize
  await auth.waitForInit();

  if (auth.isAuthenticated()) {
    // Supabase falls back to the site root when the redirect URL is not allowed.
    if (auth.mustResetPassword()) {
      return router.createUrlTree(['/auth/reset-password']);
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
