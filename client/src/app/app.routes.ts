import { Routes } from '@angular/router';
import { authGuard } from './core/auth/auth.guard';
import { guestGuard } from './core/auth/guest.guard';
import { unsavedChangesGuard } from './features/invoice/pages/unsaved-changes.guard';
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
        // The signed-in home, "the period" (D-23, R4.1). `?period=` names the period shown.
        path: 'home',
        loadComponent: () =>
          import('./features/period/pages/period-page').then((m) => m.PeriodPage),
      },
      // Old addresses of the pages home replaced, kept for bookmarks (D-23, D-27).
      { path: 'dashboard', redirectTo: 'home', pathMatch: 'full' },
      { path: 'reports', redirectTo: 'home', pathMatch: 'full' },
      { path: 'upload', redirectTo: 'home', pathMatch: 'full' },
      {
        // The invoice screen (spec §4.3): "לבדיקה" for a document's draft.
        path: 'review/:documentId',
        loadComponent: () =>
          import('./features/invoice/pages/invoice-page').then((m) => m.InvoicePage),
        data: { entry: 'review' },
        canDeactivate: [unsavedChangesGuard],
      },
      {
        path: 'invoices',
        loadComponent: () => import('./features/invoices/pages/invoices').then((m) => m.Invoices),
      },
      {
        // Manual entry, without a file. Declared before :id so "new" is not read as an id.
        path: 'invoices/new',
        loadComponent: () =>
          import('./features/invoice/pages/invoice-page').then((m) => m.InvoicePage),
        data: { entry: 'new' },
        canDeactivate: [unsavedChangesGuard],
      },
      {
        // "שמורה": an approved invoice.
        path: 'invoices/:id',
        loadComponent: () =>
          import('./features/invoice/pages/invoice-page').then((m) => m.InvoicePage),
        data: { entry: 'saved' },
        canDeactivate: [unsavedChangesGuard],
      },
      {
        path: 'settings',
        loadComponent: () => import('./features/settings/pages/settings').then((m) => m.Settings),
      },
    ],
  },
];
