// The home screen with ten games and "Your games".
import { expect, test } from '@playwright/test';
import { noSidewaysScroll, openHome } from '../helpers/app';
import { openAt, SIZES } from './browser';
import { position } from '../yacht/positions';

for (const [width, height] of SIZES) {
  test(`eleven tiles at ${width} by ${height}, with a game in progress`, async ({ page }, info) => {
    test.skip(info.project.name !== 'landscape', 'sizes are set here');
    await page.setViewportSize({ width, height });
    await openAt(page, 'yacht', position('1 2 3 4 5'), ['first:player', 'throw']);
    await openHome(page);
    await expect(page.locator('[data-id="continue"]')).toBeVisible();
    await expect(page.locator('.rewards-card[data-ready]')).toBeVisible();
    await expect(page.locator('.tile')).toHaveCount(11);
    await noSidewaysScroll(page);
    // No tile is smaller than its contents, and on an iPad or a desktop nothing needs scrolling.
    const spill = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.tile')].filter((t) => t.scrollHeight > t.clientHeight + 1 || t.scrollWidth > t.clientWidth + 1).map((t) => t.innerText));
    expect(spill).toEqual([]);
    if (width >= 700) {
      expect(await page.evaluate(() => document.documentElement.scrollHeight - document.documentElement.clientHeight)).toBeLessThanOrEqual(0);
    }
    // The block of tiles is complete: something reaches the right-hand end of the last row, and "Carry on"
    // (or, with nothing to carry on, "Your games") takes what would be left of it.
    if (width >= 700) {
      const gap = await page.locator('.tiles').evaluate((nav) => {
        const boxes = [...nav.children].map((t) => t.getBoundingClientRect());
        const bottom = Math.max(...boxes.map((b) => b.bottom));
        return nav.getBoundingClientRect().right - Math.max(...boxes.filter((b) => b.bottom > bottom - 2).map((b) => b.right));
      });
      expect(Math.abs(gap)).toBeLessThanOrEqual(1);
    }
  });
}
