// @ts-check
// ESLint for the Angular client (FRONTEND_DESIGN_PLAN.md, PR 0.4).
//
// Severity policy: every rule is an "error" and fails CI; there are no warnings. Code that has to
// break a rule carries its own `eslint-disable-next-line <rule> -- <reason>`
// (docs/design-system.md, "The lint rules").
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
 * TEMPORARY: allowed only until each is migrated to native markup (plan stage 4).
 * Every migration PR deletes its entry from this list in the same PR, so the lint stops a
 * migrated module from coming back.
 */
const PRIMENG_TEMPORARY = [];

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
// Import boundaries (plan section 7). All are errors: PR 4.11 moved the shared pieces out of the
// features, so there are no violations left. The patterns match the import text, so they cover
// the relative paths this codebase uses. They use the typescript-eslint copy of the rule so their
// severity is independent of the PrimeNG allow-list above.
//
// In flat config a later block that sets the same rule replaces the options of an earlier one for
// the files both match. So each file gets exactly one boundary block, and a rule that applies to
// every folder (DEV_PATTERN) is a pattern inside each block, not a block of its own.
// ---------------------------------------------------------------------------------------------

const FEATURES_DIR = path.join(__dirname, 'src/app/features');
const FEATURES = fs
  .readdirSync(FEATURES_DIR, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name);

/** dev/ (the /dev/ui gallery) is reachable only through app.routes.ts, which prod swaps out. */
const DEV_PATTERN = {
  regex: String.raw`^(?:\.\.?/)(?:\.\./)*dev(?:/|$)`,
  message:
    'The app must not import dev/; only app.routes.ts loads it, through dev.routes.ts ' +
    '(replaced in production by fileReplacements).',
};

const boundary = (regex, message) => ['error', { patterns: [{ regex, message }, DEV_PATTERN] }];

const boundaryBlocks = [
  {
    files: ['src/app/core/**/*.ts'],
    rules: {
      '@typescript-eslint/no-restricted-imports': boundary(
        String.raw`^(?:\.\.?/)(?:\.\./)*(?:features|shared|layout)(?:/|$)`,
        'core must not import from features, shared or layout (FRONTEND_DESIGN_PLAN.md section 7).',
      ),
    },
  },
  {
    files: ['src/app/shared/**/*.ts'],
    ignores: ['src/app/shared/ui/**'],
    rules: {
      '@typescript-eslint/no-restricted-imports': boundary(
        String.raw`^(?:\.\.?/)(?:\.\./)*features(?:/|$)`,
        'shared must not import from features (FRONTEND_DESIGN_PLAN.md section 7).',
      ),
    },
  },
  {
    // shared/ui is display only: it sits below shared/components and knows no data or feature.
    files: ['src/app/shared/ui/**/*.ts'],
    rules: {
      '@typescript-eslint/no-restricted-imports': boundary(
        String.raw`^(?:\.\./)+(?:(?:shared/)?(?:components|data-access)|features|layout)(?:/|$)`,
        'shared/ui must not import shared/components, shared/data-access, features or layout ' +
          '(FRONTEND_DESIGN_PLAN.md section 7).',
      ),
    },
  },
  // features/A -> features/B.
  ...FEATURES.map((feature) => ({
    files: [`src/app/features/${feature}/**/*.ts`],
    rules: {
      '@typescript-eslint/no-restricted-imports': boundary(
        String.raw`^(?:\.\./)+(?:features/)?(?:${FEATURES.filter((f) => f !== feature).join('|')})(?:/|$)`,
        `features/${feature} must not import another feature; move the shared piece to shared/ ` +
          '(FRONTEND_DESIGN_PLAN.md section 7).',
      ),
    },
  })),
  {
    // The rest of the app (layout and the root files) only gets the dev/ rule.
    files: ['src/app/layout/**/*.ts', 'src/app/*.ts'],
    ignores: ['src/app/app.routes.ts'],
    rules: {
      '@typescript-eslint/no-restricted-imports': ['error', { patterns: [DEV_PATTERN] }],
    },
  },
];

// ---------------------------------------------------------------------------------------------
// Central wording (Q-10, ROADMAP R1.7): the local rule `no-hebrew-text` reports Hebrew text left in
// a template (inline ones included) or in a TypeScript string literal. It lives in eslint-rules/,
// with its tests.
// ---------------------------------------------------------------------------------------------

const noHebrewText = require('./eslint-rules/no-hebrew-text');

const localPlugin = { rules: { 'no-hebrew-text': noHebrewText } };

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
      // Modern Angular: inject() instead of constructor parameters.
      '@angular-eslint/prefer-inject': 'error',
      // A warn in angular-eslint's preset; an error here, like every other rule.
      '@angular-eslint/use-lifecycle-interface': 'error',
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
      // Built-in control flow (@if, @for) instead of *ngIf and *ngFor (governance rule 6).
      '@angular-eslint/template/prefer-control-flow': 'error',
    },
  },
  {
    // Q-10. Not product UI, so not checked: the wording itself (core/copy), PrimeNG's Hebrew locale
    // data, dev/ (the /dev/ui gallery), and tests with their helpers and templates. An inline
    // template's virtual file sits under its .ts path, hence the `/**` forms.
    files: ['**/*.html', '**/*.ts'],
    ignores: [
      'src/app/core/copy/**',
      'src/app/core/theme/primeng-locale.he.ts',
      'src/app/dev/**',
      '**/*.spec.ts',
      '**/*.spec.ts/**',
      '**/*.testing.ts',
      '**/*.testing.ts/**',
      'tests/**',
    ],
    plugins: { local: localPlugin },
    rules: {
      'local/no-hebrew-text': 'error',
    },
  },
]);
