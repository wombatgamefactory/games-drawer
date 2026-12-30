// The built app with no connection from the start of a session: every game, opened for the first time.
import { expect, test } from '@playwright/test';
import { putGuideAway, watchForErrors } from '../helpers/app';
import { serveSite } from '../helpers/site';
import { arrived, JOURNEYS } from './positions';

test('after one visit, a session begun without a connection opens and plays all ten games', async ({ page }) => {
  test.setTimeout(400_000);
  const site = await serveSite();
  await page.goto(site.url);
  await expect(page.locator('.tile').first()).toBeVisible();
  await putGuideAway(page);
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) await new Promise((resolve) => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }));
  });

  await site.stop();
  const errors = watchForErrors(page);
  await page.reload();
  await expect(page.locator('.rewards-card[data-ready] .rewards-jigsaw')).toBeVisible();
  await putGuideAway(page);
  for (const game of JOURNEYS) {
    await page.locator(`[data-game="${game.id}"]`).tap();
    await page.locator('[data-id="play"]').tap();
    await arrived(page, game.id);
    await game.firstMove(page);
    await arrived(page, game.id);
    await page.locator('[data-id="home"]').tap();
    await expect(page.locator('[data-id="continue"]')).toContainText(`Carry on with ${game.name}`);
  }
  // Every card picture is there too.
  expect(await page.evaluate(() => [...document.images].filter((image) => image.complete && image.naturalWidth === 0).length)).toBe(0);
  expect(errors).toEqual([]);
});
