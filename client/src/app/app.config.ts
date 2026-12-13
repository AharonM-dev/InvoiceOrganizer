import {
  ApplicationConfig,
  inject,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
  provideZonelessChangeDetection,
} from '@angular/core';
import { provideRouter } from '@angular/router';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { provideAnimationsAsync } from '@angular/platform-browser/animations/async';
import { providePrimeNG } from 'primeng/config';
import { routes } from './app.routes';
import { authInterceptor } from './core/auth/auth.interceptor';
import { AppPreset, CSS_LAYER_ORDER } from './core/theme/app-preset';
import { ThemeService } from './core/theme/theme.service';
import { primeNgLocaleHe } from './core/theme/primeng-locale.he';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideZonelessChangeDetection(),
    provideRouter(routes),
    provideHttpClient(withInterceptors([authInterceptor])),
    provideAnimationsAsync(),
    providePrimeNG({
      theme: {
        preset: AppPreset,
        options: {
          // Follow the app theme (ThemeService sets data-theme on <html>),
          // not the OS prefers-color-scheme.
          darkModeSelector: '[data-theme="dark"]',
          // PrimeNG's styles go in the "primeng" layer; styles/index.css explains the order.
          cssLayer: { name: 'primeng', order: CSS_LAYER_ORDER.join(', ') },
        },
      },
      translation: primeNgLocaleHe,
    }),
    // Apply the persisted theme to <html> before the first paint, so a
    // refresh on light mode doesn't flash dark.
    provideAppInitializer(() => inject(ThemeService).applyInitial()),
  ],
};
