// @ts-check
// ESLint for the Angular client (FRONTEND_DESIGN_PLAN.md, PR 0.4).
//
// Severity policy: a rule that has violations in the codebase today is a "warn" (listed in
// BASELINE_WARN below), so CI stays green while new code is held to the rule by review. Every
// other rule is an "error" and fails CI. Stage 6.1 of the plan turns the remaining warns into errors.
const fs = require('node:fs');
const path = require('node:path');
const eslint = require('@eslint/js');
const { defineConfig } = require('eslint/config');
const tseslint = require('typescript-eslint');
const angular = require('angular-eslint');

// ---------------------------------------------------------------------------------------------
// PrimeNG allow-list (plan section 4.2). Any other `primeng` / `primeng/*` import is an error.
// ---------------------------------------------------------------------------------------------

/** Kept on purpose: these components give real value we do not want to build ourselves. */
const PRIMENG_PERMANENT = ['select', 'datepicker', 'toast', 'api', 'config'];

/**
 * TEMPORARY: allowed only until each is migrated to native markup (plan stage 4 and PR 2.5).
 * Every migration PR deletes its entry from this list in the same PR, so the lint stops a
 * migrated module from coming back.
 */
const PRIMENG_TEMPORARY = [
  'dialog', // PR 4.4 (wf-dialog)
  'drawer', // PR 4.5 (wf-dialog variant="sheet")
  'button', // PR 4.4 (button.wf-btn)
  'inputtext', // PR 4.7 (.wf-input)
  'table', // PR 4.6 (<table class="wf-table">)
  'avatar', // PR 4.6 (<span>)
  'chart', // PR 2.5 (app-chart over Chart.js)
];

/**
 * Dead imports in Settings (plan section 4.1: imported but not used in the template).
 * Allowed in that one file only, so CI stays green until the cleanup PR deletes them;
 * that PR deletes this list and the Settings block below.
 */
const PRIMENG_DEAD_IN_SETTINGS = ['card', 'divider', 'listbox', 'tag'];

// `@primeuix/themes` and `@primeng/themes` are separate packages and stay allowed (not matched here).
const primengRestriction = (allowed) => [
  'error',
  {
    patterns: [
      {
        regex: `^primeng(?!/(?:${allowed.join('|')})$)(?:/.*)?$`,
        message:
          'This PrimeNG module is not on the allow-list (FRONTEND_DESIGN_PLAN.md section 4.2). ' +
          'Use a native element or shared/ui; adding a library module needs a short ADR in the PR.',
      },
    ],
  },
];

// ---------------------------------------------------------------------------------------------
// Import boundaries (plan section 7) for today's folders. The patterns match the import text,
// so they cover the relative paths this codebase uses. They use the typescript-eslint copy of
// the rule so their severity is independent of the PrimeNG allow-list above.
// ---------------------------------------------------------------------------------------------

const FEATURES_DIR = path.join(__dirname, 'src/app/features');
const FEATURES = fs
  .readdirSync(FEATURES_DIR, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name);

const boundary = (severity, regex, message) => [severity, { patterns: [{ regex, message }] }];

const boundaryBlocks = [
  {
    // core: 0 violations today, so error.
    files: ['src/app/core/**/*.ts'],
    rules: {
      '@typescript-eslint/no-restricted-imports': boundary(
        'error',
        String.raw`^(?:\.\.?/)(?:\.\./)*(?:features|shared|layout)(?:/|$)`,
        'core must not import from features, shared or layout (FRONTEND_DESIGN_PLAN.md section 7).',
      ),
    },
  },
  {
    // shared -> features: has violations today, so warn until PR 4.11 moves the files.
    files: ['src/app/shared/**/*.ts'],
    rules: {
      '@typescript-eslint/no-restricted-imports': boundary(
        'warn',
        String.raw`^(?:\.\.?/)(?:\.\./)*features(?:/|$)`,
        'shared must not import from features (FRONTEND_DESIGN_PLAN.md section 7).',
      ),
    },
  },
  // features/A -> features/B: has violations today, so warn until PR 4.11 moves the files.
  ...FEATURES.map((feature) => ({
    files: [`src/app/features/${feature}/**/*.ts`],
    rules: {
      '@typescript-eslint/no-restricted-imports': boundary(
        'warn',
        String.raw`^(?:\.\./)+(?:features/)?(?:${FEATURES.filter((f) => f !== feature).join('|')})(?:/|$)`,
        `features/${feature} must not import another feature; move the shared piece to shared/ ` +
          '(FRONTEND_DESIGN_PLAN.md section 7).',
      ),
    },
  })),
];

// ---------------------------------------------------------------------------------------------
// Rules with violations today: warn (baseline). Remove an entry once its count reaches 0.
// ---------------------------------------------------------------------------------------------

const BASELINE_WARN_TS = {
  '@typescript-eslint/no-explicit-any': 'warn',
  '@typescript-eslint/no-unused-vars': 'warn',
  '@typescript-eslint/no-inferrable-types': 'warn',
  '@angular-eslint/prefer-inject': 'warn',
  'prefer-const': 'warn',
};

const BASELINE_WARN_TEMPLATE = {
  '@angular-eslint/template/prefer-control-flow': 'warn',
  '@angular-eslint/template/label-has-associated-control': 'warn',
  '@angular-eslint/template/eqeqeq': 'warn',
  '@angular-eslint/template/click-events-have-key-events': 'warn',
  '@angular-eslint/template/interactive-supports-focus': 'warn',
};

module.exports = defineConfig([
  {
    files: ['**/*.ts'],
    extends: [
      eslint.configs.recommended,
      tseslint.configs.recommended,
      tseslint.configs.stylistic,
      angular.configs.tsRecommended,
    ],
    processor: angular.processInlineTemplates,
    rules: {
      '@angular-eslint/directive-selector': [
        'error',
        { type: 'attribute', prefix: 'app', style: 'camelCase' },
      ],
      '@angular-eslint/component-selector': [
        'error',
        { type: 'element', prefix: 'app', style: 'kebab-case' },
      ],
      'no-restricted-imports': primengRestriction([...PRIMENG_PERMANENT, ...PRIMENG_TEMPORARY]),
      ...BASELINE_WARN_TS,
    },
  },
  {
    // Remove this block with the dead imports (see PRIMENG_DEAD_IN_SETTINGS).
    files: ['src/app/features/settings/pages/settings.ts'],
    rules: {
      'no-restricted-imports': primengRestriction([
        ...PRIMENG_PERMANENT,
        ...PRIMENG_TEMPORARY,
        ...PRIMENG_DEAD_IN_SETTINGS,
      ]),
    },
  },
  ...boundaryBlocks,
  {
    // Governance rule 4: shared/ui components are OnPush (the folder arrives in stage 4).
    files: ['src/app/shared/ui/**/*.ts'],
    rules: {
      '@angular-eslint/prefer-on-push-component-change-detection': 'error',
    },
  },
  {
    files: ['**/*.html'],
    extends: [angular.configs.templateRecommended, angular.configs.templateAccessibility],
    rules: {
      '@angular-eslint/template/button-has-type': 'error',
      '@angular-eslint/template/no-duplicate-attributes': 'error',
      ...BASELINE_WARN_TEMPLATE,
    },
  },
]);
