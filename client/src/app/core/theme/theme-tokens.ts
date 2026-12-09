/**
 * Read a CSS custom property from `<html>` at call time. Used by the chart theme
 * (`chart-theme.ts`), which needs real color strings: Chart.js does not consume
 * `var(--…)` directly.
 *
 * Returns the trimmed value, or `fallback` if the variable is undefined
 * (e.g. during SSR / unit tests where `document` is not present).
 */
export function cssVar(name: string, fallback = ''): string {
  if (typeof document === 'undefined') return fallback;
  const v = getComputedStyle(document.documentElement).getPropertyValue(name);
  return v ? v.trim() : fallback;
}

/**
 * Compose `rgba(r, g, b, a)` from a `#rrggbb` (or `#rgb`) color. Useful for chart
 * fills/translucent grids that need an alpha channel — the design tokens themselves
 * are opaque. Any other value is returned unchanged.
 */
export function withAlpha(color: string, alpha: number): string {
  if (!color.startsWith('#') || (color.length !== 7 && color.length !== 4)) return color;
  const full =
    color.length === 4
      ? '#' +
        color
          .slice(1)
          .split('')
          .map((c) => c + c)
          .join('')
      : color;
  const r = parseInt(full.slice(1, 3), 16);
  const g = parseInt(full.slice(3, 5), 16);
  const b = parseInt(full.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}
