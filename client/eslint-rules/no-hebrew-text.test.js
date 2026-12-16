// @ts-check
// Tests of the local rule `no-hebrew-text` (Q-10). Run by `npm run lint`, before ng lint, with
// Node's own runner: `node --test eslint-rules/`. Karma can't load ESLint.
const path = require('node:path');
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { ESLint, RuleTester } = require('eslint');
const templateParser = require('@angular-eslint/template-parser');
const tseslint = require('typescript-eslint');
const rule = require('./no-hebrew-text');

// RuleTester groups its cases with the runner's describe/it.
RuleTester.describe = describe;
RuleTester.it = it;
RuleTester.itOnly = it.only;

const ruleTester = new RuleTester({ languageOptions: { parser: templateParser } });

ruleTester.run('no-hebrew-text in a template', rule, {
  valid: [
    { name: 'no Hebrew', code: '<p class="lead">{{ copy.title }}</p>' },
    { name: 'English text', code: '<button type="button">Save</button>' },
    {
      name: 'Hebrew inside an HTML comment is ignored',
      code: '<!-- כותרת הדף -->\n<h1>{{ copy.title }}</h1>',
    },
  ],
  invalid: [
    {
      name: 'Hebrew text',
      code: '<p>שלום עולם</p>',
      errors: [{ messageId: 'hebrew', data: { text: 'שלום עולם' }, line: 1, column: 4 }],
    },
    {
      name: 'a Hebrew attribute',
      code: '<button type="button" aria-label="סגור">x</button>',
      errors: [{ messageId: 'hebrew', data: { text: 'סגור' }, line: 1, column: 35 }],
    },
    {
      name: 'a Hebrew string literal in a binding',
      code: `<span [title]="'ספק'">x</span>`,
      errors: [{ messageId: 'hebrew', data: { text: 'ספק' } }],
    },
    {
      name: 'a comment hides only its own Hebrew',
      code: '<!-- הערה -->\n<p>טקסט</p>',
      errors: [{ messageId: 'hebrew', data: { text: 'טקסט' }, line: 2, column: 4 }],
    },
    {
      name: 'one report per run, long runs cut at 40 characters',
      code: `<p>${'א'.repeat(45)}</p><b>ב</b>`,
      errors: [
        { messageId: 'hebrew', data: { text: `${'א'.repeat(40)}…` } },
        { messageId: 'hebrew', data: { text: 'ב' } },
      ],
    },
  ],
});

const tsRuleTester = new RuleTester({ languageOptions: { parser: tseslint.parser } });

tsRuleTester.run('no-hebrew-text in TypeScript', rule, {
  valid: [
    { name: 'English strings', code: "const label = 'Save';\nconst title = `Invoice ${label}`;" },
    {
      name: 'Hebrew in a comment is ignored',
      code: "// ח.פ / ע.מ: up to 9 digits\n/* כותרת */\nconst taxId = '123';",
    },
    { name: 'a regular expression is not text', code: 'const sign = /ש"ח/;' },
    {
      name: "a component's inline template is left to the template pass",
      code: "@Component({ selector: 'app-x', template: `<p>שלום</p>` })\nclass X {}",
    },
  ],
  invalid: [
    {
      name: 'a Hebrew string literal',
      code: "const label = 'שמור';",
      errors: [{ messageId: 'hebrew', data: { text: 'שמור' }, line: 1, column: 16 }],
    },
    {
      name: 'a Hebrew template literal, around an expression',
      code: 'const text = `שלום ${name}, ברוך הבא`;',
      errors: [
        { messageId: 'hebrew', data: { text: 'שלום' } },
        { messageId: 'hebrew', data: { text: 'ברוך הבא' } },
      ],
    },
    {
      name: 'a `template` key outside a decorator is ordinary text',
      code: "const message = { template: 'נשמר' };",
      errors: [{ messageId: 'hebrew', data: { text: 'נשמר' } }],
    },
  ],
});

// An inline template reaches the rule through the app's own config (processInlineTemplates hands
// it to the *.html block), so these cases lint with eslint.config.js itself.
describe('no-hebrew-text in eslint.config.js', () => {
  const clientDir = path.join(__dirname, '..');
  const component = (template) => `import { Component } from '@angular/core';

@Component({
  selector: 'app-sample',
  template: \`${template}\`,
})
export class SampleComponent {}
`;
  const lint = async (filePath, code) => {
    const eslint = new ESLint({ cwd: clientDir });
    const [result] = await eslint.lintText(code, { filePath: path.join(clientDir, filePath) });
    return result.messages.filter((m) => m.ruleId === 'local/no-hebrew-text');
  };
  const hebrewReports = (filePath, template) => lint(filePath, component(template));

  it('reports Hebrew in an inline template once, as an error', async () => {
    const reports = await hebrewReports('src/app/sample.ts', '<p>שלום</p>');
    assert.deepEqual(
      reports.map((m) => [m.message.includes('"שלום"'), m.severity, m.line]),
      [[true, 2, 5]],
    );
  });

  it('reports a Hebrew string literal in a component, and skips the wording and the tests', async () => {
    const code = "export const label = 'שמור';\n";
    assert.deepEqual(
      (await lint('src/app/sample.ts', code)).map((m) => [m.severity, m.line]),
      [[2, 1]],
    );
    assert.deepEqual(await lint('src/app/core/copy/sample.ts', code), []);
    assert.deepEqual(await lint('src/app/sample.spec.ts', code), []);
  });

  it('passes an inline template with no Hebrew, and skips the /dev/ui gallery', async () => {
    assert.deepEqual(await hebrewReports('src/app/sample.ts', '<p>{{ title }}</p>'), []);
    assert.deepEqual(await hebrewReports('src/app/dev/sample.ts', '<p>שלום</p>'), []);
  });
});
