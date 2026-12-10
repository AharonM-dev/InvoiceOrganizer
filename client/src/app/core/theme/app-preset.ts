import { definePreset } from '@primeng/themes';
import Aura from '@primeng/themes/aura';

/**
 * Cascade layer order for the whole app (lowest first). PrimeNG declares it through its `cssLayer`
 * option and `styles/index.css` declares the same list, so the order holds whichever of the two
 * the browser reads first. Unlayered styles (Angular component styles) beat every layer.
 * Keep the two lists identical; app-preset.spec.ts checks it.
 */
export const CSS_LAYER_ORDER = ['wf-reset', 'primeng', 'wf-base'] as const;

/** Mix `--wf-accent` with white (`tint`) or black (`shade`), as PrimeUIX's `palette()` does. */
const accentMix = (other: 'white' | 'black', percent: number) =>
  `color-mix(in srgb, var(--wf-accent), ${other} ${percent}%)`;

/**
 * Primary palette derived live from `--wf-accent`, with the steps of PrimeUIX's `palette()`
 * (tints of 19% per step above 500, shades of 15% per step below it). It stays a CSS expression,
 * so a change to the token reaches PrimeNG without rebuilding the preset.
 */
const accentPalette = {
  50: accentMix('white', 95),
  100: accentMix('white', 76),
  200: accentMix('white', 57),
  300: accentMix('white', 38),
  400: accentMix('white', 19),
  500: 'var(--wf-accent)',
  600: accentMix('black', 15),
  700: accentMix('black', 30),
  800: accentMix('black', 45),
  900: accentMix('black', 60),
  950: accentMix('black', 75),
};

/**
 * Semantic tokens that point at the app's `--wf-*` tokens (decision D1). The `--wf-*` values
 * already switch with `data-theme`, so the light and dark schemes share this one map. Aura's
 * own per-scheme references stay for everything not listed (primary hover and active colours,
 * highlight, the surface palette). Component tokens are stage 3.2.
 */
const wfScheme = {
  primary: {
    color: 'var(--wf-accent)',
    contrastColor: 'var(--wf-accent-on)',
  },
  formField: {
    background: 'var(--wf-bg)',
    disabledBackground: 'var(--wf-surface-2)',
    borderColor: 'var(--wf-border)',
    hoverBorderColor: 'var(--wf-border)',
    focusBorderColor: 'var(--wf-accent)',
    invalidBorderColor: 'var(--wf-danger)',
    color: 'var(--wf-text)',
    disabledColor: 'var(--wf-text-muted)',
    placeholderColor: 'var(--wf-text-muted)',
    invalidPlaceholderColor: 'var(--wf-danger)',
    iconColor: 'var(--wf-text-muted)',
  },
  text: {
    color: 'var(--wf-text)',
    hoverColor: 'var(--wf-text)',
    mutedColor: 'var(--wf-text-muted)',
    hoverMutedColor: 'var(--wf-text-secondary)',
  },
  content: {
    background: 'var(--wf-surface)',
    hoverBackground: 'var(--wf-surface-2)',
    borderColor: 'var(--wf-border)',
  },
  overlay: {
    select: { background: 'var(--wf-surface)', borderColor: 'var(--wf-border)' },
    popover: { background: 'var(--wf-surface)', borderColor: 'var(--wf-border)' },
    modal: { background: 'var(--wf-surface)', borderColor: 'var(--wf-border)' },
  },
  list: {
    option: { focusBackground: 'var(--wf-surface-2)' },
  },
  navigation: {
    item: { focusBackground: 'var(--wf-surface-2)', activeBackground: 'var(--wf-surface-2)' },
  },
};

/** Aura with its primary palette and semantic colour tokens taken from `--wf-*`. */
export const AppPreset = definePreset(Aura, {
  semantic: {
    primary: accentPalette,
    colorScheme: {
      light: wfScheme,
      dark: wfScheme,
    },
  },
});
