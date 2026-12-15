// @ts-check
// Central wording (Q-10, ROADMAP R1.7): user-facing text lives in src/app/core/copy/he.ts, not in
// templates. A small local rule, because no existing one fits: angular-eslint's `template/i18n`
// asks for i18n attributes on every text (this app has no i18n), and `no-restricted-syntax` on the
// template AST matches Angular's internal node class names (`Text$3`), which change between
// versions. This rule reads the template source instead: every Hebrew letter outside an HTML
// comment, in text, attribute values and string literals in bindings alike, is one report per run.
// Inline templates are covered too (eslint.config.js: processInlineTemplates hands them to the
// *.html block). Tested in no-hebrew-in-templates.test.js, which `npm run lint` runs first.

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

module.exports = noHebrewInTemplates;
