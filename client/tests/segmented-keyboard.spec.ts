import { Locator, Page } from '@playwright/test';
import { expect, test } from './support/test';
import { loginAsSeedUser } from './support/seed-user';

/**
 * The segmented controls are native radio groups (FRONTEND_DESIGN_PLAN.md 4.9):
 * - the group is one Tab stop, entered on the checked option and left with one more Tab;
 * - arrow keys move the selection, and the page reacts as it does to a click;
 * - the focused option shows a focus ring.
 */

const focused = (page: Page) =>
  page.evaluate(() => {
    const el = document.activeElement as HTMLInputElement | null;
    return el?.type === 'radio' ? `radio:${el.value}` : (el?.tagName.toLowerCase() ?? '');
  });

/** The focus ring sits on the option's label, drawn from the radio's :focus-visible. */
const outlineOf = (radio: Locator) =>
  radio.evaluate((input) => getComputedStyle(input.closest('label')!).outlineStyle);

test('reports range picker: Tab enters once, arrows change the range and the trend', async ({
  page,
}) => {
  await loginAsSeedUser(page);
  await page.goto('/reports');

  const group = page.getByRole('group', { name: 'טווח דיווח' });
  const radio = (name: string) => group.getByRole('radio', { name });
  await expect(radio('חודשי')).toBeChecked();
  await expect(group.getByRole('radio')).toHaveCount(4);

  // Shift+Tab from the date picker (the next stop) lands on the checked option, not the last one.
  const dateInput = page.locator('.rp-date p-datepicker input');
  await dateInput.focus();
  await page.keyboard.press('Shift+Tab');
  expect(await focused(page)).toBe('radio:monthly');
  expect(await outlineOf(radio('חודשי'))).toBe('solid');

  // ArrowDown selects the next option and loads its trend.
  const byYear = page.waitForResponse((res) => res.url().includes('/api/invoices/summary/by-year'));
  await page.keyboard.press('ArrowDown');
  await byYear;
  await expect(radio('שנתי')).toBeChecked();
  await expect(radio('חודשי')).not.toBeChecked();
  await expect(page.getByRole('heading', { name: /תצוגה שנתי/ })).toBeVisible();

  // ArrowUp twice: back past monthly to weekly.
  await page.keyboard.press('ArrowUp');
  await expect(radio('חודשי')).toBeChecked();
  const byWeek = page.waitForResponse((res) => res.url().includes('/api/invoices/summary/by-week'));
  await page.keyboard.press('ArrowUp');
  await byWeek;
  await expect(radio('שבועי')).toBeChecked();
  await expect(page.getByRole('heading', { name: /תצוגה שבועי/ })).toBeVisible();

  // One Tab leaves the group, whichever option is checked.
  await page.keyboard.press('Tab');
  await expect(dateInput).toBeFocused();

  // A pointer click still selects (the label is the hit target).
  const byDay = page.waitForResponse((res) => res.url().includes('/api/invoices/summary/by-day'));
  await group.locator('label', { hasText: 'יומי' }).click();
  await byDay;
  await expect(radio('יומי')).toBeChecked();
  await expect(page.getByRole('heading', { name: /תצוגה יומי/ })).toBeVisible();
});

test('settings theme picker: Tab enters once, arrows switch the theme', async ({ page }) => {
  const html = page.locator('html');
  await loginAsSeedUser(page);
  await page.goto('/settings');
  await expect(html).toHaveAttribute('data-theme', 'dark');

  const group = page.getByRole('group', { name: 'ערכת צבעים' });
  const radio = (name: string) => group.getByRole('radio', { name });
  await expect(radio('כהה')).toBeChecked();

  // Shift+Tab from the next stop (the danger zone button) lands on the checked option.
  const deleteButton = page.getByRole('button', { name: 'מחק חשבון' });
  await deleteButton.focus();
  await page.keyboard.press('Shift+Tab');
  expect(await focused(page)).toBe('radio:dark');
  expect(await outlineOf(radio('כהה'))).toBe('solid');

  await page.keyboard.press('ArrowDown');
  await expect(radio('בהיר')).toBeChecked();
  await expect(html).toHaveAttribute('data-theme', 'light');
  expect(await page.evaluate(() => localStorage.getItem('theme'))).toBe('light');

  // Arrows wrap around the group.
  await page.keyboard.press('ArrowDown');
  await expect(radio('כהה')).toBeChecked();
  await expect(html).toHaveAttribute('data-theme', 'dark');

  await page.keyboard.press('Tab');
  await expect(deleteButton).toBeFocused();
});
