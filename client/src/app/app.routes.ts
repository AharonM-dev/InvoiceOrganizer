import { Routes } from '@angular/router';
import { authGuard } from './core/auth/auth.guard';
import { guestGuard } from './core/auth/guest.guard';
import { DEV_ROUTES } from './dev/ui-gallery/dev.routes';

export const routes: Routes = [
  {
    // The guest landing; a signed-in user goes to /home (D-23).
    path: '',
    pathMatch: 'full',
    canActivate: [guestGuard],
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
        // The signed-in home (D-23). Today's dashboard until R4.1 builds the new home.
        path: 'home',
        loadComponent: () =>
          import('./features/dashboard/pages/dashboard').then((m) => m.DashboardComponent),
      },
      // Old addresses of what is now home (D-23). Login and register still go to /dashboard.
      { path: 'dashboard', redirectTo: 'home', pathMatch: 'full' },
      { path: 'reports', redirectTo: 'home', pathMatch: 'full' },
      {
        // Off the navigation, kept until R4.1: its queue is the only place to see or retry a
        // failed document (D-24).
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
        path: 'settings',
        loadComponent: () => import('./features/settings/pages/settings').then((m) => m.Settings),
      },
    ],
  },
];
