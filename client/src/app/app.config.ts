import {
  ApplicationConfig,
  provideBrowserGlobalErrorListeners,
  provideZonelessChangeDetection,
} from '@angular/core';
import { provideRouter, withRouterConfig } from '@angular/router';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { provideAnimationsAsync } from '@angular/platform-browser/animations/async';
import { providePrimeNG } from 'primeng/config';
import { routes } from './app.routes';
import { authInterceptor } from './core/auth/auth.interceptor';
import { AppPreset, CSS_LAYER_ORDER } from './core/theme/app-preset';
import { primeNgLocaleHe } from './core/theme/primeng-locale.he';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideZonelessChangeDetection(),
    // A navigation a guard cancels (the invoice's "לצאת בלי לשמור?" answered "הישאר" after Back)
    // puts the browser's history back where it was, instead of overwriting the entry before it.
    provideRouter(routes, withRouterConfig({ canceledNavigationResolution: 'computed' })),
    provideHttpClient(withInterceptors([authInterceptor])),
    provideAnimationsAsync(),
    providePrimeNG({
      theme: {
        preset: AppPreset,
        options: {
          // Light only (G3-05): never emit Aura's dark scheme. PrimeNG's default ('system')
          // would follow the OS prefers-color-scheme.
          darkModeSelector: 'none',
          // PrimeNG's styles go in the "primeng" layer; styles/index.css explains the order.
          cssLayer: { name: 'primeng', order: CSS_LAYER_ORDER.join(', ') },
        },
      },
      translation: primeNgLocaleHe,
    }),
  ],
};
