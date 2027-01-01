import { Routes } from '@angular/router';
import { acceptNoticeGuard, authGuard, publicGuard } from './core/guards/auth.guard';

export const routes: Routes = [
  {
    path: '',
    redirectTo: 'dashboard',
    pathMatch: 'full'
  },
  {
    // Outside publicGuard: the recovery link signs the user in.
    path: 'auth/reset-password',
    loadComponent: () => import('./features/auth/reset-password/reset-password.page').then(m => m.ResetPasswordPage)
  },
  {
    // Open to everyone: it is read before signing up and after signing in.
    path: 'privacidad',
    loadComponent: () => import('./features/privacy/privacy-notice.page').then(m => m.PrivacyNoticePage)
  },
  {
    path: 'aceptar-aviso',
    canActivate: [acceptNoticeGuard],
    loadComponent: () => import('./features/privacy/accept-notice.page').then(m => m.AcceptNoticePage)
  },
  {
    path: 'auth',
    canActivate: [publicGuard],
    loadChildren: () => import('./features/auth/auth.routes').then(m => m.AUTH_ROUTES)
  },
  {
    path: 'dashboard',
    canActivate: [authGuard],
    loadComponent: () => import('./features/dashboard/dashboard.page').then(m => m.DashboardPage)
  },
  {
    path: 'quincena',
    canActivate: [authGuard],
    loadComponent: () => import('./features/paycheck/paycheck.page').then(m => m.PaycheckPage)
  },
  {
    path: 'salary',
    canActivate: [authGuard],
    loadComponent: () => import('./features/salary/salary.page').then(m => m.SalaryPage)
  },
  {
    path: 'expenses',
    canActivate: [authGuard],
    loadChildren: () => import('./features/expenses/expenses.routes').then(m => m.EXPENSES_ROUTES)
  },
  {
    path: 'savings',
    canActivate: [authGuard],
    loadChildren: () => import('./features/savings/savings.routes').then(m => m.SAVINGS_ROUTES)
  },
  {
    path: 'settings',
    canActivate: [authGuard],
    loadComponent: () => import('./features/settings/settings.page').then(m => m.SettingsPage)
  },
  {
    path: '**',
    redirectTo: 'dashboard'
  }
];
