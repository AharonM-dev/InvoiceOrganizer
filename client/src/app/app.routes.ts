import { Routes } from '@angular/router';
import { authGuard } from './core/auth/auth.guard';
import { DEV_ROUTES } from './dev/ui-gallery/dev.routes';

export const routes: Routes = [
  {
    path: '',
    loadComponent: () => import('./features/home/pages/home').then((m) => m.HomeComponent),
  },
  {
    path: 'login',
    loadComponent: () => import('./features/auth/pages/login/login').then((m) => m.LoginComponent),
  },
  {
    path: 'register',
    loadComponent: () =>
      import('./features/auth/pages/register/register').then((m) => m.RegisterComponent),
  },
  // /dev/ui and any other dev-only route; an empty list in the production build.
  ...DEV_ROUTES,
  {
    path: '',
    loadComponent: () => import('./layout/main-layout/main-layout').then((m) => m.MainLayout),
    canActivate: [authGuard],
    children: [
      {
        path: 'dashboard',
        loadComponent: () =>
          import('./features/dashboard/pages/dashboard').then((m) => m.DashboardComponent),
      },
      {
        path: 'upload',
        loadComponent: () => import('./features/upload/pages/upload').then((m) => m.Upload),
      },
      {
        path: 'review/:documentId',
        loadComponent: () => import('./features/review/pages/review').then((m) => m.Review),
      },
      {
        path: 'invoices',
        loadComponent: () => import('./features/invoices/pages/invoices').then((m) => m.Invoices),
      },
      {
        // Manual entry, without a file. Declared before :id so "new" is not read as an id.
        path: 'invoices/new',
        loadComponent: () =>
          import('./features/invoices/pages/invoice-form/invoice-form').then(
            (m) => m.InvoiceFormPage,
          ),
      },
      {
        path: 'invoices/:id',
        loadComponent: () =>
          import('./features/invoices/pages/invoice-form/invoice-form').then(
            (m) => m.InvoiceFormPage,
          ),
      },
      {
        path: 'reports',
        loadComponent: () => import('./features/reports/pages/reports').then((m) => m.Reports),
      },
      {
        path: 'settings',
        loadComponent: () => import('./features/settings/pages/settings').then((m) => m.Settings),
      },
    ],
  },
];
