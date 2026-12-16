import { expect, test } from './support/test';

/*
 * The demo entry against the dev API: a new demo account per click, signed in, with ready data.
 * The endpoint allows 5 demo accounts per IP per hour, so this spec makes exactly one; run it
 * sparingly. The server deletes demo accounts after 24 hours, so it leaves nothing to clean up.
 */
test('a visitor enters the demo from the landing page and sees the ready data', async ({
  page,
}) => {
  await page.goto('/');

  let demoRequests = 0;
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().endsWith('/api/account/demo')) demoRequests++;
  });

  const demo = page.getByRole('button', { name: 'כניסה להדגמה' });
  await demo.dblclick();

  // The demo entry goes to /home, the period (D-23).
  await expect(page).toHaveURL(/\/home$/, { timeout: 15_000 });
  expect(demoRequests, 'one request for a double click').toBe(1);
  const user = await page.evaluate(() => JSON.parse(localStorage.getItem('user') ?? '{}'));
  expect(user.token).toBeTruthy();
  expect(user.email).toMatch(/@demo\.invalid$/);

  // The seeded data: home (the period) lists the three documents waiting for review.
  await expect(page.locator('.waiting-list > li')).toHaveCount(3);

  // It says it's a demo: a quiet mark in the header (D-30 B7).
  expect(user.isDemo).toBe(true);
  await expect(page.locator('app-shell-header .shell-demo')).toHaveText('הדגמה');
});
