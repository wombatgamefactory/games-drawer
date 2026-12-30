// "Something went wrong?", in WebKit.
import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { noSidewaysScroll, openDeal, settled, stored, tap, topOf, watchForErrors } from '../helpers/app';
import { fill, ready, screen } from '../history/browser';
// @ts-expect-error: a plain script, with no types of its own.
import { readReport } from '../../tools/report/read.mjs';

/**
 * A mail link would leave the page (or do nothing) under test, so what the app asks for is caught at the
 * one point every mail link passes through.
 */
async function catchMail(page: Page): Promise<() => Promise<string[]>> {
  const links: string[] = [];
  await page.exposeFunction('gdMail', (url: string) => links.push(url));
  await page.addInitScript(() => {
    window.navigation?.addEventListener('navigate', (event) => {
      if (!event.destination.url.startsWith('mailto:')) return;
      event.preventDefault();
      (window as unknown as { gdMail(url: string): void }).gdMail(event.destination.url);
    });
  });
  // WebKit without the Navigation API still asks for the link; the request is noted instead.
  page.on('request', (request) => request.url().startsWith('mailto:') && links.push(request.url()));
  return async () => links;
}

async function openReport(page: Page): Promise<void> {
  await page.locator('[data-id="menu"]').tap();
  await page.locator('[data-id="report"]').tap();
  await expect(page.locator('.report[data-ready]')).toBeAttached();
}

async function fileText(page: Page): Promise<string> {
  const download = page.waitForEvent('download');
  await page.locator('[data-id="report-file"]').tap();
  return readFileSync(await (await download).path(), 'utf8');
}

test('mid-game: the file rebuilds the position, and the game carries on unchanged', async ({ page }) => {
  const errors = watchForErrors(page);
  await ready(page);
  await openDeal(page, 'klondike', 4, { draw: '1' });
  await tap(page, await topOf(page, 'stock'));
  await expect.poll(async () => (await stored<{ moves: string[] }>(page, 'saves', 'klondike'))?.moves.length ?? 0).toBeGreaterThan(0);
  await settled(page);
  const before = await stored<{ moves: string[]; state: unknown }>(page, 'saves', 'klondike');

  await openReport(page);
  await page.locator('.report-words').fill('The red Jack will not move.');
  const text = await fileText(page);
  expect(text).toContain('What happened: The red Jack will not move.');
  const report = await readReport(text);
  expect(report.game.moves).toEqual(before.moves);
  expect(report.game.state).toEqual(before.state);
  expect(report.game.rebuilt).toBe(true);
  for (const [width, height] of [[1180, 820], [820, 1180], [390, 844], [1440, 900]] as const) {
    await page.setViewportSize({ width, height });
    await noSidewaysScroll(page);
  }
  await page.locator('[data-id="report-close"]').tap();
  await expect(page.locator('.dialog')).toHaveCount(0);
  expect((await stored<{ moves: string[] }>(page, 'saves', 'klondike')).moves).toEqual(before.moves);
  expect(errors).toEqual([]);
});

test('the email is written, and the player is told to press Send', async ({ page }) => {
  const mail = await catchMail(page);
  await ready(page);
  await openDeal(page, 'klondike', 4, { draw: '1' });
  await openReport(page);
  await page.locator('.report-words').fill('Stuck.');
  await page.locator('[data-id="report-email"]').tap();
  await expect(page.getByRole('heading', { name: 'Nearly there: press Send' })).toBeVisible();
  await expect(page.locator('.report')).toContainText('isn’t sent until you press Send');
  await expect.poll(async () => (await mail()).length).toBeGreaterThan(0);
  const [link] = await mail();
  expect(link!.length).toBeLessThanOrEqual(2000);
  expect(decodeURIComponent(link!)).toContain('What happened: Stuck.');
});

test('errors are in the report, but not those from leaving the page', async ({ page }) => {
  await ready(page);
  await page.evaluate(() => {
    setTimeout(() => {
      throw new RangeError('a pile went missing');
    }, 0);
  });
  await expect.poll(async () => JSON.stringify(await stored(page, 'report', 'log'))).toContain('a pile went missing');
  // A module load cut short by a reload.
  await page.evaluate(() => {
    void Promise.reject(new TypeError('Importing a module script failed.'));
  });
  await page.reload();
  await expect(page.locator('html.is-ready')).toBeAttached();
  await screen(page, './#/settings');
  await page.locator('[data-id="report"]').tap();
  await expect(page.locator('.report[data-ready]')).toBeAttached();
  const report = await readReport(await fileText(page));
  const messages = JSON.stringify(report.payload.errors);
  expect(messages).toContain('RangeError: a pile went missing');
  expect(messages).not.toContain('Importing a module script');
});

test('no family code, caption or key in a report', async ({ page }) => {
  await ready(page);
  const code = 'ABCD-EFGH-JKLM-NOPR-STVW';
  await fill(page, 'photos', [['key', { code, key: 'q7Zk9PmX2vLw8RtY4nBc6HdJ1sFg3AeU' }], ['index', { caption: 'Marmalade on the jetty' }]]);
  await page.evaluate((secret) => {
    setTimeout(() => {
      throw new Error(`could not open code=${secret}`);
    }, 0);
  }, code);
  await expect.poll(async () => JSON.stringify(await stored(page, 'report', 'log'))).toContain('could not open');
  await screen(page, './#/settings');
  await page.locator('[data-id="report"]').tap();
  await expect(page.locator('.report[data-ready]')).toBeAttached();
  const text = await fileText(page);
  const all = `${text}\n${JSON.stringify((await readReport(text)).payload)}`;
  for (const secret of [code, 'ABCDEFGH', 'Marmalade', 'q7Zk9PmX2vLw8RtY']) expect(all).not.toContain(secret);
});
