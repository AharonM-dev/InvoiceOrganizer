import { ConsoleMessage, expect, test as base } from '@playwright/test';

/**
 * The e2e `test`, with a console guard: any `console.error` or uncaught page error (for example
 * Angular's NG0100 "expression changed after checked") fails the test, listed with its location.
 *
 * Expected errors are allowed per test with `test.use({ allowedConsoleErrors: [/.../] })`, e.g. the
 * browser's own "Failed to load resource: ... 409" line for a request that is meant to fail.
 */
export const test = base.extend<{ allowedConsoleErrors: RegExp[]; consoleGuard: void }>({
  allowedConsoleErrors: [[], { option: true }],

  consoleGuard: [
    async ({ page, allowedConsoleErrors }, use, testInfo) => {
      const errors: string[] = [];
      const allowed = (text: string) => allowedConsoleErrors.some((re) => re.test(text));

      page.on('console', (msg: ConsoleMessage) => {
        if (msg.type() !== 'error' || allowed(msg.text())) return;
        const { url, lineNumber } = msg.location();
        errors.push(`console.error: ${msg.text()}${url ? `\n    at ${url}:${lineNumber}` : ''}`);
      });
      page.on('pageerror', (error) => {
        const text = `${error.name}: ${error.message}`;
        if (!allowed(text)) errors.push(`page error: ${text}`);
      });

      await use();

      if (errors.length) {
        await testInfo.attach('console-errors', {
          body: errors.join('\n\n'),
          contentType: 'text/plain',
        });
      }
      expect(errors, 'console errors / page errors during the test').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
