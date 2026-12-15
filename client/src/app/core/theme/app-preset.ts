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
 * Semantic tokens that point at the app's `--wf-*` tokens (decision D1), for Aura's light scheme,
 * the only one the app emits (`darkModeSelector: 'none'` in app.config.ts). Aura's own references
 * stay for everything not listed (primary hover and active colours, highlight, the surface
 * palette). Component tokens are below.
 */
const wfScheme = {
  primary: {
    color: 'var(--wf-accent)',
    contrastColor: 'var(--wf-accent-on)',
  },
  formField: {
    background: 'var(--wf-field-bg)',
    disabledBackground: 'var(--wf-surface-2)',
    borderColor: 'var(--wf-border-control)',
    hoverBorderColor: 'var(--wf-border-control)',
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

/** A toast message of any severity: the app's surface, text and overlay shadow. */
const toastMessage = {
  background: 'var(--wf-surface)',
  color: 'var(--wf-text)',
  shadow: 'var(--wf-shadow-overlay)',
};

/** Toast severities differ only by the border colour: the fill of their status pair (spec §5.4). */
const toastScheme = {
  info: { ...toastMessage, borderColor: 'var(--wf-neutral-dim)' },
  success: { ...toastMessage, borderColor: 'var(--wf-success-dim)' },
  warn: { ...toastMessage, borderColor: 'var(--wf-warn-dim)' },
  error: { ...toastMessage, borderColor: 'var(--wf-danger-dim)' },
};

/**
 * Component tokens for the PrimeNG components the app keeps (p-select, p-datepicker's field,
 * p-toast). They carry what primeng-residual.css used to override, with the values it painted,
 * so nothing on screen moves. What a token cannot express stays there, with its reason.
 */
const components = {
  select: {
    root: { paddingX: '12px', paddingY: '9px' },
    list: { padding: '6px' },
    option: {
      padding: '8px 10px',
      borderRadius: 'var(--wf-radius-xs)',
      color: 'var(--wf-text-secondary)',
      selectedBackground: 'var(--wf-surface-2)',
      selectedColor: 'var(--wf-text)',
    },
  },
  // PrimeNG's own text inputs: the p-datepicker field and the p-select filter.
  inputtext: {
    root: { borderRadius: 'var(--wf-radius-sm)' },
  },
  toast: {
    root: { borderRadius: 'var(--wf-radius-lg)' },
    colorScheme: { light: toastScheme },
  },
};

/**
 * The one focus ring (base.css `:focus-visible`, `--wf-focus-ring`): 2px ink, 2px off the element.
 * A preset token takes a width and a colour, not the shorthand, so the two are spelled out here.
 * Aura draws no ring on form fields (only a border colour); they get the same ring.
 */
const focusRing = {
  width: '2px',
  style: 'solid',
  color: 'var(--wf-accent)',
  offset: 'var(--wf-focus-ring-offset)',
  shadow: 'none',
};

/** Aura with its primary palette, semantic colour tokens and component tokens from `--wf-*`. */
export const AppPreset = definePreset(Aura, {
  semantic: {
    primary: accentPalette,
    focusRing,
    formField: { focusRing },
    colorScheme: { light: wfScheme },
  },
  components,
});
