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
 * for 150ms while it still has the size of an earlier layout (seen when the layout changed width).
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
 * The app shell is 100dvh with its own scroller (main.wf-shell-main), so a "full page" screenshot
 * would stop at the fold. Grow the viewport until that scroller has nothing left to scroll, then
 * let the page settle again (charts redraw on resize). Pages that scroll the document itself
 * (home, auth) are covered by fullPage screenshots instead.
 *
 * Some pages have parts sized in vh (the invoice form, review), so they grow with the viewport
 * and never fit: they stop after the fourth step. Their baselines are the result of exactly these
 * steps, so keep the step count and the grow-only rule as they are.
 */
export async function fitViewportToContent(page: Page, maxHeight = 6000): Promise<void> {
  const viewport = page.viewportSize();
  if (!viewport) return;

  for (let i = 0; i < 4; i++) {
    const current = page.viewportSize()!.height;
    const height = Math.min(await heightToFit(page, current), maxHeight);
    if (height <= current) break;
    await page.setViewportSize({ width: viewport.width, height });
    // Settle only once the layout has the new size: a page that stops at the fourth step is
    // shot right after this, and charts must redraw at the size they will be shot at.
    await waitForLayout(page, height);
    await settle(page);
  }
}

/*
 * Right after a resize, window.innerHeight already has the new size while the shell can still be
 * laid out at the old one. A reading of main then adds its old overflow to the new height:
 * 959 + 115 for settings-profile on a phone, where it should be 959 (CI, after #68). Waiting for
 * innerHeight alone doesn't cover it, so the layout counts as resized only when innerHeight is
 * the size that was set and the shell is as tall as innerHeight.
 */

interface ShellReading {
  /** innerHeight and the shell both have the viewport's height (true on pages without the shell). */
  laidOut: boolean;
  /** The viewport height at which main has nothing left to scroll (0 without the shell). */
  target: number;
}

/** One snapshot of the shell, taken in an animation frame. */
function readShell(page: Page, viewportHeight: number): Promise<ShellReading> {
  return page.evaluate(
    (expected) =>
      new Promise<ShellReading>((resolve) =>
        requestAnimationFrame(() => {
          const shell = document.querySelector<HTMLElement>('.wf-shell');
          const main = document.querySelector<HTMLElement>('main.wf-shell-main');
          if (!shell || !main) {
            resolve({ laidOut: true, target: 0 });
            return;
          }
          resolve({
            laidOut:
              window.innerHeight === expected &&
              Math.round(shell.getBoundingClientRect().height) === expected,
            target: window.innerHeight - main.clientHeight + main.scrollHeight,
          });
        }),
      ),
    viewportHeight,
  );
}

/** Waits until the shell is laid out at the viewport's height. */
async function waitForLayout(page: Page, viewportHeight: number): Promise<void> {
  await expect
    .poll(async () => (await readShell(page, viewportHeight)).laidOut, {
      intervals: [50],
      message: `the shell did not take the ${viewportHeight}px viewport`,
    })
    .toBe(true);
}

/**
 * The viewport height at which main has nothing left to scroll. It counts only when it is read
 * from a laid-out shell and comes out the same on two readings in a row.
 */
async function heightToFit(page: Page, viewportHeight: number): Promise<number> {
  let previous: number | null = null;
  let target = 0;
  await expect
    .poll(
      async () => {
        const reading = await readShell(page, viewportHeight);
        const stable = reading.laidOut && reading.target === previous;
        previous = reading.laidOut ? reading.target : null;
        target = reading.target;
        return stable;
      },
      {
        intervals: [50],
        message: `the shell did not take the ${viewportHeight}px viewport, or main kept changing height`,
      },
    )
    .toBe(true);
  return target;
}
