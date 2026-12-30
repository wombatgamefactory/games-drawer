// The production build: offline use, and no request to anyone else.
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { putGuideAway, settled, tap, topOf } from '../helpers/app';
import { serveSite } from '../helpers/site';

/** One visit is enough: wait for the service worker to finish storing everything. */
const stored = (page: Page) =>
  page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) await new Promise((resolve) => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }));
  });

/**
 * These tests count moves on whatever deal comes up, so safe cards mustn't also go up by themselves
 * (G11, on by default). The setting is changed in the app, as a player would.
 */
async function noSafePlays(page: Page): Promise<void> {
  await page.locator('[data-id="settings"]').tap();
  await page.getByRole('group', { name: 'Play safe cards for me' }).locator('[data-value="off"]').tap();
  await page.locator('[data-id="home"]').tap();
}

test('after one visit everything works without a connection, and nothing is asked of another site', async ({ page, context }) => {
  const site = await serveSite();
  const elsewhere: string[] = [];
  const home = new URL(site.url);
  context.on('request', (request) => {
    const url = new URL(request.url());
    if (!['data:', 'blob:'].includes(url.protocol) && url.origin !== home.origin) elsewhere.push(request.url());
    else if (url.origin === home.origin && !url.pathname.startsWith('/games-drawer/')) elsewhere.push(request.url());
  });

  await page.goto(site.url);
  await expect(page.locator('.tile').first()).toBeVisible();
  await putGuideAway(page);
  await stored(page);

  await site.stop();
  await page.reload();
  await expect(page.locator('.tile').first()).toBeVisible();
  await putGuideAway(page);
  await noSafePlays(page);
  // Never opened while online: its code must come from the store.
  await page.locator('[data-game="klondike"]').tap();
  await page.locator('[data-id="play"]').tap();
  await expect(page.locator('.stage .card')).toHaveCount(52);
  await settled(page);
  await tap(page, await topOf(page, 'stock'));
  await expect(page.locator('.game-status')).toHaveText('1 move');
  await settled(page);
  await page.reload();
  await expect(page.locator('.game-status')).toHaveText('1 move');
  const broken = await page.evaluate(async () => {
    const response = await fetch('starter/list.json');
    const list = (await response.json()) as { file: string }[];
    const answers = await Promise.all(list.map((entry) => fetch(`starter/${entry.file}`)));
    return answers.filter((answer) => !answer.ok).length;
  });
  expect(broken).toBe(0);
  expect(elsewhere).toEqual([]);
});

test('a new version waits until the game is left, and the game is kept', async ({ page }) => {
  const site = await serveSite();
  await page.goto(site.url);
  await stored(page);
  await putGuideAway(page);
  await noSafePlays(page);
  await page.locator('[data-game="klondike"]').tap();
  await page.locator('[data-id="play"]').tap();
  await expect(page.locator('.stage .card')).toHaveCount(52);
  await settled(page);
  await tap(page, await topOf(page, 'stock'));
  await expect(page.locator('.game-status')).toHaveText('1 move');

  // Publish a second version.
  site.change('index.html', (html) => html.replace('<html', '<html data-version="second"'));
  site.change('sw.js', (code) => code.replace(/(\d+\.\d+\.\d+-)[0-9a-f]{10}/g, '$1second'));
  const waiting = () => page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration())?.waiting);
  await page.evaluate(async () => (await navigator.serviceWorker.getRegistration())!.update());
  await expect.poll(waiting).toBe(true);
  await page.waitForTimeout(500);
  await expect(page.locator('.game-status')).toHaveText('1 move');
  await expect(page.locator('html')).not.toHaveAttribute('data-version', 'second');

  await page.locator('[data-id="home"]').tap();
  await expect(page.locator('html')).toHaveAttribute('data-version', 'second');
  await page.locator('[data-id="continue"]').tap();
  await expect(page.locator('.game-status')).toHaveText('1 move');
  await site.stop();
});

test('the service worker keeps to its own scope and its own caches', async ({ page }) => {
  await page.goto('./');
  await page.evaluate(() => navigator.serviceWorker.ready);
  const facts = await page.evaluate(async () => ({
    scopes: (await navigator.serviceWorker.getRegistrations()).map((r) => new URL(r.scope).pathname),
    caches: await caches.keys(),
    databases: (await indexedDB.databases?.())?.map((d) => d.name) ?? [],
    keys: Object.keys(localStorage),
  }));
  expect(facts.scopes).toEqual(['/games-drawer/']);
  for (const name of [...facts.caches, ...facts.databases, ...facts.keys]) expect(name).toMatch(/^games-drawer/);
  expect(facts.caches.length).toBeGreaterThan(0);
});

test('development pages are not in the build', async ({ page }) => {
  const response = await page.request.get('./dev/table.html');
  expect(await response.text()).not.toContain('Table demo');
});
