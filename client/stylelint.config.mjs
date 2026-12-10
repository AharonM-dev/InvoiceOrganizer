// Stylelint for the Angular client (FRONTEND_DESIGN_PLAN.md, PR 0.4).
//
// Severity policy (same as eslint.config.js): a rule that has violations in the codebase today is
// downgraded to "warning" through BASELINE_WARN below, so CI stays green; every other rule is an
// error and fails CI. Remove an entry once its count reaches 0. Stage 6.1 removes the list.
import standard from 'stylelint-config-standard';

/** Rules with violations today. Rules not in stylelint-config-standard carry their options here. */
const BASELINE_WARN = [
  // Plan rules.
  'scale-unlimited/declaration-strict-value', // PRs 2.3 and 5.2
  'declaration-property-value-disallowed-list', // raw colors, PR 2.3
  'selector-pseudo-element-disallowed-list', // ::ng-deep, PR 3.2 and stage 4
  'declaration-no-important',
  // stylelint-config-standard / recommended rules.
  'rule-empty-line-before',
  'declaration-block-single-line-max-declarations',
  'media-feature-range-notation',
  'alpha-value-notation',
  'color-function-alias-notation',
  'color-function-notation',
  'custom-property-empty-line-before',
  'comment-empty-line-before',
  'value-keyword-case',
  'no-descending-specificity',
  'declaration-block-no-redundant-longhand-properties',
  'property-no-vendor-prefix',
  'at-rule-empty-line-before',
  'color-hex-length',
  'block-no-empty',
];

const planRules = {
  // No raw colors outside the tokens: hex, rgb() and hsl() are allowed only as the value of a
  // custom property (the --wf-* token definitions), never in a regular declaration.
  'declaration-property-value-disallowed-list': [
    { '/^(?!--)/': ['/#[0-9a-fA-F]{3,8}\\b/', '/\\b(?:rgba?|hsla?)\\(/'] },
    {
      message:
        'Use a --wf-* token instead of a raw color (FRONTEND_DESIGN_PLAN.md, governance rule 2).',
    },
  ],
  // Style PrimeNG through its Preset or pt, not by reaching into its DOM (plan principle 3).
  'selector-pseudo-element-disallowed-list': [['ng-deep']],
  'declaration-no-important': true,
  // RTL app: use logical properties for margins, padding, insets, borders, corner radii,
  // text-align and float (plan PR 2.4). `direction: 'rtl'` makes the messages and --fix map
  // left to inline-end and right to inline-start, as they resolve under <html dir="rtl">.
  // Exception: width/height and their min-/max- forms stay physical. The app only uses the
  // horizontal writing mode, where they don't depend on direction, so inline-size/block-size
  // would add churn without an RTL benefit. A declaration that must stay physical in RTL
  // (centering with left: 50% + translate) carries its own stylelint-disable with a reason.
  'csstools/use-logical': [
    'always',
    { direction: 'rtl', except: [/^(?:min-|max-)?(?:width|height)$/] },
  ],
  // Font weights and transition timing are fully tokenised (PR 2.3), so a literal value is an
  // error. The `transition` regex rejects any value that contains a raw time (0.15s, 200ms) or a
  // raw easing keyword/function; `none` and property names pass.
  'declaration-property-value-allowed-list': [
    {
      'font-weight': ['/^var\\(--wf-weight-[a-z]+\\)$/', 'inherit', 'bolder'],
      '/^transition(?:-duration|-timing-function)?$/': [
        '/^(?![\\s\\S]*(?:\\d(?:m?s)\\b|(?<![\\w-])(?:ease(?:-in|-out|-in-out)?|linear|step-start|step-end)(?![\\w-])|cubic-bezier\\(|steps\\())/',
      ],
    },
    {
      message:
        'Use a --wf-weight-*, --wf-duration-* or --wf-ease* token (styles/tokens.css, FRONTEND_DESIGN_PLAN.md PR 2.3).',
    },
  ],
  // These properties take a token (var(--...)) or a CSS-wide keyword, never a literal value.
  'scale-unlimited/declaration-strict-value': [
    ['font-size', 'border-radius', 'z-index', 'transition-duration', 'box-shadow'],
    {
      expandShorthand: true,
      ignoreValues: ['inherit', 'initial', 'unset', 'revert', 'none', '0', 'auto'],
    },
  ],
};

/** Adds severity "warning" to a rule's setting, keeping its options. */
function asWarning(setting) {
  const hasSecondary =
    Array.isArray(setting) &&
    setting.length === 2 &&
    setting[1] !== null &&
    typeof setting[1] === 'object' &&
    !Array.isArray(setting[1]);
  if (hasSecondary) return [setting[0], { ...setting[1], severity: 'warning' }];
  return [Array.isArray(setting) ? setting[0] : setting, { severity: 'warning' }];
}

const rules = {
  ...planRules,
  // Adaptations to the codebase.
  // ::ng-deep is reported once, by selector-pseudo-element-disallowed-list above.
  'selector-pseudo-element-no-unknown': [true, { ignorePseudoElements: ['ng-deep'] }],
  // Angular generates empty component stylesheets (app.css).
  'no-empty-source': null,
};

for (const rule of BASELINE_WARN) {
  // Rules inherited from stylelint-config-recommended are all plain `true`.
  rules[rule] = asWarning(rules[rule] ?? standard.rules[rule] ?? true);
}

/** @type {import('stylelint').Config} */
export default {
  extends: ['stylelint-config-standard'],
  plugins: ['stylelint-use-logical', 'stylelint-declaration-strict-value'],
  rules,
};
