// @ts-check
// Tests of the local rule `no-hebrew-in-templates` (Q-10). Run by `npm run lint`, before ng lint,
// with Node's own runner: `node --test eslint-rules/`. Karma can't load ESLint.
const path = require('node:path');
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { ESLint, RuleTester } = require('eslint');
const templateParser = require('@angular-eslint/template-parser');
const rule = require('./no-hebrew-in-templates');

// RuleTester groups its cases with the runner's describe/it.
RuleTester.describe = describe;
RuleTester.it = it;
RuleTester.itOnly = it.only;

const ruleTester = new RuleTester({ languageOptions: { parser: templateParser } });

ruleTester.run('no-hebrew-in-templates', rule, {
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

// An inline template reaches the rule through the app's own config (processInlineTemplates hands
// it to the *.html block), so this case lints a component with eslint.config.js itself.
describe('no-hebrew-in-templates in eslint.config.js', () => {
  const clientDir = path.join(__dirname, '..');
  const component = (template) => `import { Component } from '@angular/core';

@Component({
  selector: 'app-sample',
  template: \`${template}\`,
})
export class SampleComponent {}
`;
  const hebrewReports = async (filePath, template) => {
    const eslint = new ESLint({ cwd: clientDir });
    const [result] = await eslint.lintText(component(template), {
      filePath: path.join(clientDir, filePath),
    });
    return result.messages.filter((m) => m.ruleId === 'local/no-hebrew-in-templates');
  };

  it('reports Hebrew in an inline template', async () => {
    const reports = await hebrewReports('src/app/sample.ts', '<p>שלום</p>');
    assert.deepEqual(
      reports.map((m) => [m.message.includes('"שלום"'), m.severity, m.line]),
      [[true, 1, 5]],
    );
  });

  it('passes an inline template with no Hebrew, and skips the /dev/ui gallery', async () => {
    assert.deepEqual(await hebrewReports('src/app/sample.ts', '<p>{{ title }}</p>'), []);
    assert.deepEqual(await hebrewReports('src/app/dev/sample.ts', '<p>שלום</p>'), []);
  });
});
