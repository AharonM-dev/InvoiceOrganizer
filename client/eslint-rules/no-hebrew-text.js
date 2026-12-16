// @ts-check
// Central wording (Q-10, ROADMAP R1.7): user-facing text lives in src/app/core/copy/he.ts, not in
// templates or components. A small local rule, because no existing one fits: angular-eslint's
// `template/i18n` asks for i18n attributes on every text (this app has no i18n), and
// `no-restricted-syntax` on the template AST matches Angular's internal node class names
// (`Text$3`), which change between versions.
//
// - In a template, it reads the source: every Hebrew letter outside an HTML comment, in text,
//   attribute values and string literals in bindings alike. Inline templates are covered too
//   (eslint.config.js: processInlineTemplates hands them to the *.html block).
// - In TypeScript, it reads string and template literals only, so a Hebrew comment passes. An
//   inline template (`template:` in a decorator) is skipped there: the template pass reports it.
//
// One report per run of Hebrew. Tested in no-hebrew-text.test.js, which `npm run lint` runs first.

const HEBREW_RUN = /[א-ת][֐-׿\s"'.,:;!?()\-–·…]*/g;

/**
 * Whether a TypeScript literal is a component's inline template: the value of a `template`
 * property inside a decorator.
 * @param {any} node
 */
function isInlineTemplate(node) {
  const literal = node.type === 'TemplateElement' ? node.parent : node;
  const property = literal.parent;
  if (property?.type !== 'Property' || property.value !== literal) return false;
  if (property.key.type !== 'Identifier' || property.key.name !== 'template') return false;
  for (let ancestor = property.parent; ancestor; ancestor = ancestor.parent) {
    if (ancestor.type === 'Decorator') return true;
  }
  return false;
}

/** @type {import('eslint').Rule.RuleModule} */
const noHebrewText = {
  meta: {
    type: 'suggestion',
    docs: {
      description:
        'Disallow Hebrew text in templates and string literals; use core/copy/he.ts (Q-10).',
    },
    schema: [],
    messages: {
      hebrew:
        'Hebrew text "{{text}}": move it to src/app/core/copy/he.ts and bind or import it ' +
        '(Q-10, ROADMAP R1.7).',
    },
  },
  create(context) {
    const { sourceCode } = context;

    /** Reports each run of Hebrew in `text`, which starts at `offset` in the source. */
    const scan = (text, offset) => {
      for (const match of text.matchAll(HEBREW_RUN)) {
        // Drop the closing quote of a string literal and trailing spaces from the reported run.
        const run = match[0].replace(/[\s"'`]+$/, '');
        const start = offset + (match.index ?? 0);
        context.report({
          loc: {
            start: sourceCode.getLocFromIndex(start),
            end: sourceCode.getLocFromIndex(start + run.length),
          },
          messageId: 'hebrew',
          data: { text: run.length > 40 ? `${run.slice(0, 40)}…` : run },
        });
      }
    };

    /** A string or template literal in TypeScript, read from the source between its quotes. */
    const scanLiteral = (/** @type {any} */ node) => {
      if (isInlineTemplate(node)) return;
      scan(sourceCode.text.slice(node.range[0], node.range[1]), node.range[0]);
    };

    return {
      Program(node) {
        // The Angular template parser's root carries the template nodes; TypeScript's doesn't.
        if (!('templateNodes' in node)) return;
        // Blank out comments, keeping offsets (and so line and column) intact.
        const scanned = sourceCode.text.replace(/<!--[\s\S]*?-->/g, (comment) =>
          comment.replace(/[^\n]/g, ' '),
        );
        scan(scanned, 0);
      },
      Literal(node) {
        if (typeof node.value === 'string') scanLiteral(node);
      },
      TemplateElement: scanLiteral,
    };
  },
};

module.exports = noHebrewText;
