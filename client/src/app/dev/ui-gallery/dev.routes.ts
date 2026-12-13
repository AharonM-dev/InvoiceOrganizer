import { Routes } from '@angular/router';

/**
 * Development-only routes. The production build swaps this file for dev.routes.prod.ts (an empty
 * list) through `fileReplacements` in angular.json, so the gallery chunk is never part of it.
 */
export const DEV_ROUTES: Routes = [
  {
    path: 'dev/ui',
    loadComponent: () => import('./ui-gallery').then((m) => m.UiGallery),
  },
];
