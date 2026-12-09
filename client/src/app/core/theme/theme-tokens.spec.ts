import { cssVar, withAlpha } from './theme-tokens';

describe('theme tokens', () => {
  const root = document.documentElement;
  const VAR = '--wf-test-token';

  afterEach(() => root.style.removeProperty(VAR));

  describe('cssVar', () => {
    it('reads a custom property from <html>, trimmed', () => {
      root.style.setProperty(VAR, '  #123456  ');

      expect(cssVar(VAR)).toBe('#123456');
    });

    it('returns the fallback when the property is not defined', () => {
      expect(cssVar('--wf-not-defined', 'red')).toBe('red');
    });

    it('defaults the fallback to an empty string', () => {
      expect(cssVar('--wf-not-defined')).toBe('');
    });

    it('sees a value set by the global stylesheet', () => {
      // styles.css is loaded in the test bundle and defines the --wf-* tokens.
      expect(cssVar('--wf-bg')).not.toBe('');
    });
  });

  describe('withAlpha', () => {
    it('turns a #rrggbb value into rgba() with the given alpha', () => {
      expect(withAlpha('#10a0ff', 0.25)).toBe('rgba(16, 160, 255, 0.25)');
    });

    it('expands #rgb shorthand', () => {
      expect(withAlpha('#f0a', 1)).toBe('rgba(255, 0, 170, 1)');
    });

    it('returns a non-hex value unchanged', () => {
      expect(withAlpha('rgb(1, 2, 3)', 0.5)).toBe('rgb(1, 2, 3)');
    });

    it('returns a hex value of another length (e.g. #rrggbbaa) unchanged', () => {
      expect(withAlpha('#11223344', 0.5)).toBe('#11223344');
    });

    it('returns an empty string unchanged', () => {
      expect(withAlpha('', 0.5)).toBe('');
    });
  });
});
