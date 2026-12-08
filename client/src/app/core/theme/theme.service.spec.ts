import { TestBed } from '@angular/core/testing';
import { Theme, ThemeService } from './theme.service';

describe('ThemeService', () => {
  const STORAGE_KEY = 'theme';
  const html = document.documentElement;
  let savedStorage: string | null;
  let savedAttr: string | null;

  // A fresh service per test, so the constructor re-reads localStorage.
  function createService(): ThemeService {
    TestBed.resetTestingModule();
    return TestBed.inject(ThemeService);
  }

  beforeEach(() => {
    savedStorage = localStorage.getItem(STORAGE_KEY);
    savedAttr = html.getAttribute('data-theme');
    localStorage.removeItem(STORAGE_KEY);
    html.removeAttribute('data-theme');
  });

  afterEach(() => {
    if (savedStorage === null) localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, savedStorage);
    if (savedAttr === null) html.removeAttribute('data-theme');
    else html.setAttribute('data-theme', savedAttr);
  });

  describe('initial theme', () => {
    it('defaults to dark when nothing is stored', () => {
      expect(createService().theme()).toBe('dark');
    });

    it('uses a stored light theme', () => {
      localStorage.setItem(STORAGE_KEY, 'light');

      expect(createService().theme()).toBe('light');
    });

    it('uses a stored dark theme', () => {
      localStorage.setItem(STORAGE_KEY, 'dark');

      expect(createService().theme()).toBe('dark');
    });

    it('ignores an invalid stored value', () => {
      localStorage.setItem(STORAGE_KEY, 'purple');

      expect(createService().theme()).toBe('dark');
    });

    it('falls back to dark when localStorage throws', () => {
      spyOn(Storage.prototype, 'getItem').and.throwError('SecurityError');

      expect(createService().theme()).toBe('dark');
    });

    it('does not touch <html> until applyInitial is called', () => {
      localStorage.setItem(STORAGE_KEY, 'light');
      createService();

      expect(html.hasAttribute('data-theme')).toBeFalse();
    });
  });

  describe('applyInitial', () => {
    it('writes the stored theme to data-theme on <html>', () => {
      localStorage.setItem(STORAGE_KEY, 'light');

      createService().applyInitial();

      expect(html.getAttribute('data-theme')).toBe('light');
    });

    it('is idempotent', () => {
      const service = createService();
      service.applyInitial();
      service.applyInitial();

      expect(html.getAttribute('data-theme')).toBe('dark');
    });
  });

  describe('setTheme', () => {
    it('updates the signal, data-theme on <html> and localStorage', () => {
      const service = createService();

      service.setTheme('light');

      expect(service.theme()).toBe('light');
      expect(html.getAttribute('data-theme')).toBe('light');
      expect(localStorage.getItem(STORAGE_KEY)).toBe('light');
    });

    it('is read back by a new service instance', () => {
      createService().setTheme('light');

      expect(createService().theme()).toBe('light');
    });

    it('ignores a value that is not a theme', () => {
      const service = createService();
      service.applyInitial();

      service.setTheme('purple' as Theme);

      expect(service.theme()).toBe('dark');
      expect(html.getAttribute('data-theme')).toBe('dark');
      expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
    });

    it('still applies the theme when localStorage cannot be written', () => {
      const service = createService();
      spyOn(Storage.prototype, 'setItem').and.throwError('QuotaExceededError');

      service.setTheme('light');

      expect(service.theme()).toBe('light');
      expect(html.getAttribute('data-theme')).toBe('light');
    });
  });

  describe('toggleTheme', () => {
    it('switches dark to light and back', () => {
      const service = createService();

      service.toggleTheme();
      expect(service.theme()).toBe('light');
      expect(html.getAttribute('data-theme')).toBe('light');

      service.toggleTheme();
      expect(service.theme()).toBe('dark');
      expect(localStorage.getItem(STORAGE_KEY)).toBe('dark');
    });
  });
});
