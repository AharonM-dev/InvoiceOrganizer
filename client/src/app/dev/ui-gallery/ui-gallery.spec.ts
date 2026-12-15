import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { providePrimeNG } from 'primeng/config';
import { routes } from '../../app.routes';
import { AppPreset, CSS_LAYER_ORDER } from '../../core/theme/app-preset';
import { DEV_ROUTES } from './dev.routes';
import { UiGallery } from './ui-gallery';

const providers = [
  provideZonelessChangeDetection(),
  providePrimeNG({
    theme: {
      preset: AppPreset,
      options: {
        darkModeSelector: 'none',
        cssLayer: { name: 'primeng', order: CSS_LAYER_ORDER.join(', ') },
      },
    },
  }),
];

describe('UiGallery (/dev/ui)', () => {
  it('is registered at /dev/ui in the development routes', async () => {
    expect(routes).toEqual(jasmine.arrayContaining(DEV_ROUTES));
    TestBed.configureTestingModule({ providers: [...providers, provideRouter(routes)] });
    const harness = await RouterTestingHarness.create();
    const page = await harness.navigateByUrl('/dev/ui', UiGallery);
    expect(page).toBeInstanceOf(UiGallery);
    expect(TestBed.inject(Router).url).toBe('/dev/ui');
  });

  describe('page', () => {
    let fixture: ComponentFixture<UiGallery>;
    let el: HTMLElement;

    beforeEach(async () => {
      TestBed.configureTestingModule({ providers });
      fixture = TestBed.createComponent(UiGallery);
      el = fixture.nativeElement;
      await fixture.whenStable();
    });

    it('renders a section for every shared/ui component and the kept PrimeNG components', () => {
      for (const selector of [
        'app-alert',
        'app-page-state',
        'app-kpi-card',
        'app-brand',
        'app-chart',
        'wf-dialog',
        'app-confirm-dialog',
        'app-menu',
        'app-bottom-sheet',
        'app-toast-host',
        'app-status-pill',
        'app-collapsible-area',
        'app-empty-illustration',
        'p-select',
        'p-datepicker',
        'p-toast',
      ]) {
        expect(el.querySelector(selector)).withContext(selector).not.toBeNull();
      }
      for (const cls of [
        'wf-btn',
        'wf-input',
        'wf-table',
        'wf-tag',
        'wf-surface',
        'wf-segmented',
        'sr-only',
      ]) {
        expect(el.querySelector(`.${cls}`))
          .withContext(cls)
          .not.toBeNull();
      }
      // The nav links to every section on the page.
      const ids = Array.from(el.querySelectorAll<HTMLAnchorElement>('.gal-nav a')).map((a) =>
        a.getAttribute('href')!.slice(1),
      );
      for (const id of ids)
        expect(el.querySelector(`#${id}`))
          .withContext(id)
          .not.toBeNull();
    });

    it('opens the modal and the sheet', async () => {
      const [modal, sheet] = Array.from(el.querySelectorAll<HTMLDialogElement>('dialog'));
      const button = (text: string) =>
        Array.from(el.querySelectorAll<HTMLButtonElement>('#dialog button')).find((b) =>
          b.textContent!.includes(text),
        )!;

      button('modal').click();
      await fixture.whenStable();
      expect(modal.open).toBeTrue();
      modal.close();

      button('sheet').click();
      await fixture.whenStable();
      expect(sheet.open).toBeTrue();
      expect(sheet.classList).toContain('wf-dialog-sheet');
      sheet.close();
    });
  });
});
