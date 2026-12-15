import { Page, expect } from '@playwright/test';

/**
 * Waits until nothing on the page is still changing: no loading spinner, web fonts loaded,
 * images decoded, Chart.js canvases done animating, and two animation frames painted.
 */
export async function settle(page: Page): Promise<void> {
  await expect(page.locator('.pi-spin:visible')).toHaveCount(0);

  // Load every Rubik face the app uses (index.html: 400–700, Hebrew and Latin subsets) before
  // anything is measured. A face the page has not asked for yet is not covered by
  // `document.fonts.ready`, and one that arrives later reflows text after fitViewportToContent.
  await page.evaluate(async () => {
    await Promise.all(
      [400, 500, 600, 700].map((weight) =>
        document.fonts.load(`${weight} 16px Rubik`, 'אבג Abc 123 ₪'),
      ),
    );
    await document.fonts.ready;
  });
  await expect
    .poll(
      () =>
        page.evaluate(() =>
          [400, 500, 600, 700].every((weight) =>
            document.fonts.check(`${weight} 16px Rubik`, 'אבג Abc 123 ₪'),
          ),
        ),
      { message: 'Rubik (400–700, Hebrew and Latin) is not loaded' },
    )
    .toBe(true);

  await expect
    .poll(() =>
      page.evaluate(() =>
        [...document.images].every((img) => img.complete && img.naturalWidth > 0),
      ),
    )
    .toBe(true);

  await waitForCanvases(page);
  await nextFrames(page);
}

/**
 * Chart.js animates on first draw and on resize; wait until every canvas is unchanged for 150ms
 * and as wide as its container. The width check matters on a busy machine: Chart.js resizes on
 * a ResizeObserver plus an animation frame, and when frames are late a canvas can look unchanged
 * for 150ms while it still has the size of an earlier layout (seen after the sidebar collapses).
 */
async function waitForCanvases(page: Page): Promise<void> {
  let previous = '';
  await expect
    .poll(
      async () => {
        const current = await page.evaluate(() =>
          [...document.querySelectorAll('canvas')]
            .map((c) => {
              const box = c.parentElement;
              const fits = !box || Math.abs(c.getBoundingClientRect().width - box.clientWidth) <= 1;
              return fits ? c.toDataURL() : 'resizing';
            })
            .join('|'),
        );
        const stable = current === previous && !current.includes('resizing');
        previous = current;
        return stable;
      },
      { intervals: [150], timeout: 10_000, message: 'a canvas kept changing or resizing' },
    )
    .toBe(true);
}

async function nextFrames(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
}

/**
 * The app shell is 100vh with its own scroller (main.wf-shell-main), so a "full page" screenshot
 * would stop at the fold. Grow the viewport until that scroller has nothing left to scroll, then
 * let the page settle again (charts redraw on resize). Pages that scroll the document itself
 * (home, auth) are covered by fullPage screenshots instead.
 */
export async function fitViewportToContent(page: Page, maxHeight = 6000): Promise<void> {
  const viewport = page.viewportSize();
  if (!viewport) return;

  for (let i = 0; i < 4; i++) {
    const overflow = await page.evaluate(() => {
      const main = document.querySelector<HTMLElement>('main.wf-shell-main');
      return main ? main.scrollHeight - main.clientHeight : 0;
    });
    if (overflow <= 0) break;
    const height = Math.min(page.viewportSize()!.height + overflow, maxHeight);
    if (height === page.viewportSize()!.height) break;
    await page.setViewportSize({ width: viewport.width, height });
    await settle(page);
  }
}
