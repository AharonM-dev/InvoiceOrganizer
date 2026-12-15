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
        String.raw`^(?:\.\./)+(?:(?:shared/)?(?:components|data-access|analytics)|features|layout)(?:/|$)`,
        'shared/ui must not import shared/components, shared/data-access, shared/analytics, ' +
          'features or layout (FRONTEND_DESIGN_PLAN.md section 7).',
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
// Central wording (Q-10, ROADMAP R1.7): user-facing text lives in src/app/core/copy/he.ts, not in
// templates. A small local rule, because no existing one fits: angular-eslint's `template/i18n`
// asks for i18n attributes on every text (this app has no i18n), and `no-restricted-syntax` on the
// template AST matches Angular's internal node class names (`Text$3`), which change between
// versions. This rule reads the template source instead: every Hebrew letter outside an HTML
// comment, in text, attribute values and string literals in bindings alike, is one report per run.
// Inline templates are covered too (processInlineTemplates hands them to the *.html block).
// ---------------------------------------------------------------------------------------------

const HEBREW_RUN = /[א-ת][֐-׿\s"'.,:;!?()\-–·…]*/g;

/** @type {import('eslint').Rule.RuleModule} */
const noHebrewInTemplates = {
  meta: {
    type: 'suggestion',
    docs: { description: 'Disallow Hebrew text in templates; use core/copy/he.ts (Q-10).' },
    schema: [],
    messages: {
      hebrew:
        'Hebrew text "{{text}}" in a template: move it to src/app/core/copy/he.ts and bind it ' +
        '(Q-10, ROADMAP R1.7).',
    },
  },
  create(context) {
    return {
      Program() {
        const source = context.sourceCode.text;
        // Blank out comments, keeping offsets (and so line and column) intact.
        const scanned = source.replace(/<!--[\s\S]*?-->/g, (comment) =>
          comment.replace(/[^\n]/g, ' '),
        );
        for (const match of scanned.matchAll(HEBREW_RUN)) {
          // Drop the closing quote of a string literal and trailing spaces from the reported run.
          const text = match[0].replace(/[\s"']+$/, '');
          context.report({
            loc: {
              start: context.sourceCode.getLocFromIndex(match.index),
              end: context.sourceCode.getLocFromIndex(match.index + text.length),
            },
            messageId: 'hebrew',
            data: { text: text.length > 40 ? `${text.slice(0, 40)}…` : text },
          });
        }
      },
    };
  },
};

const localPlugin = { rules: { 'no-hebrew-in-templates': noHebrewInTemplates } };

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
  {
    // Q-10. A warn: the screens that phases 4-8 delete or rebuild still hold their text until they
    // go (ROADMAP R8.3 turns it into an error). dev/ (the /dev/ui gallery) and test templates in
    // spec files are not product UI. An inline template's virtual file sits under its .ts path.
    files: ['**/*.html'],
    ignores: ['src/app/dev/**', '**/*.spec.ts/**'],
    plugins: { local: localPlugin },
    rules: {
      'local/no-hebrew-in-templates': 'warn',
    },
  },
]);
