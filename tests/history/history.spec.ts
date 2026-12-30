// "Your games" and "Keep a copy", in WebKit.
import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { noSidewaysScroll, openDeal, settled, stored, tap, topOf, watchForErrors } from '../helpers/app';
import { fill, ready, screen } from './browser';
import { leaveAt } from '../klondike/leave-at';
import { WON_DRAW_3 } from '../klondike/games';
import { manyResults, result } from './data';

const SIZES = [
  [1180, 820],
  [820, 1180],
  [390, 844],
  [1440, 900],
] as const;

const entries = (count: number): [string, unknown][] => manyResults(count, Date.now() - 60_000).map((r) => [r.id, r]);

/** Settings, and the file that "Save a copy" hands over (a download, on a computer). */
async function saveCopy(page: Page): Promise<string> {
  await screen(page, './#/settings');
  await page.locator('[data-id="save-copy"]').tap();
  const download = page.waitForEvent('download');
  await page.locator('[data-id="keep-copy"]').tap();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^games-drawer-copy-\d{4}-\d{2}-\d{2}\.json$/);
  return readFileSync(await file.path(), 'utf8');
}

async function bringBack(page: Page, content: string): Promise<void> {
  await screen(page, './#/settings');
  const choosing = page.waitForEvent('filechooser');
  await page.locator('[data-id="restore-copy"]').tap();
  await (await choosing).setFiles({ name: 'copy.json', mimeType: 'application/json', buffer: Buffer.from(content) });
}

test('empty, one and 2,000 games, with nothing wider than the screen', async ({ page }) => {
  const errors = watchForErrors(page);
  await ready(page);
  await screen(page, './#/history');
  await expect(page.getByRole('heading', { name: 'Nothing here yet' })).toBeVisible();

  await fill(page, 'results', [['one', result({ id: 'one', endedAt: Date.now() })]]);
  await page.reload();
  await expect(page.locator('.history-game')).toHaveCount(1);
  await expect(page.locator('.history-game')).toContainText('Played1Won1Lost0Win rate100%');
  await expect(page.locator('.history-row')).toContainText('Today');

  await fill(page, 'results', entries(2000));
  await page.reload();
  await expect(page.locator('.history[data-ready]')).toBeAttached();
  await expect(page.locator('.history-game[data-game]')).toHaveCount(6);
  await expect(page.locator('.history-row')).toHaveCount(20);
  const all = await page.locator('.history-all dd').allInnerTexts();
  const [played, won, lost] = all.map(Number) as [number, number, number];
  expect(played).toBe(won + lost);
  expect(all[3]).toBe(`${Math.round((won / played) * 100)}%`);
  await page.locator('[data-id="show-more"]').tap();
  await expect(page.locator('.history-row')).toHaveCount(40);
  // Quick enough not to be noticed, with room for a busy machine.
  const took = await page.evaluate(async () => {
    const from = performance.now();
    window.location.hash = '#/';
    await new Promise((resolve) => window.setTimeout(resolve, 0));
    window.location.hash = '#/history';
    while (!document.querySelector('.history[data-ready]')) await new Promise((resolve) => requestAnimationFrame(resolve));
    return performance.now() - from;
  });
  expect(took).toBeLessThan(8000);

  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    await noSidewaysScroll(page);
    await screen(page, './#/settings');
    await expect(page.locator('[data-id="save-copy"]')).toBeVisible();
    await noSidewaysScroll(page);
    await screen(page, './#/history');
  }
  expect(errors).toEqual([]);
});

test('the summary before a game and the line after it', async ({ page }) => {
  await ready(page);
  await screen(page, './#/play/klondike');
  await expect(page.locator('[data-id="play"]')).toBeVisible();
  await expect(page.locator('.history-summary')).toHaveCount(0);

  await fill(page, 'results', [['a', result({ id: 'a', measures: { moves: 90, seconds: 250 } })]]);
  await page.reload();
  await expect(page.locator('.history-summary')).toContainText('Played1Won1Lost0Win rate100%');
  await expect(page.locator('.history-summary')).toContainText('Fewest moves');
  await expect(page.locator('.history-summary')).toContainText('4 min 10 sec');
  // The other setting has its own, and here has nothing.
  await page.locator('.choice[data-value="3"]').tap();
  await expect(page.locator('.history-summary')).toHaveCount(0);
  await page.locator('.choice[data-value="1"]').tap();
  await expect(page.locator('.history-summary')).toHaveCount(1);
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    await noSidewaysScroll(page);
  }
});

test('winning a game says what was bettered', async ({ page }) => {
  await ready(page);
  await fill(page, 'results', [['a', result({ id: 'a', settingKey: 'draw-3', measures: { moves: 900, seconds: 9000 } })]]);
  const { seed, draw, moves } = WON_DRAW_3;
  await leaveAt(page, 'klondike', seed, { draw }, moves.slice(0, moves.lastIndexOf('w>f') + 1));
  await page.locator('[data-id="finish"]').tap();
  await expect(page.locator('.end-line')).toHaveText(['Your fewest moves yet', 'Your fastest win yet']);
});

test('a copy made here comes back whole on a clean browser: game, results and picture', async ({ page, browser }, info) => {
  await ready(page);
  await fill(page, 'results', entries(12));
  await fill(page, 'settings', [['app', { speed: 'quick' }]]);
  await page.reload();
  await openDeal(page, 'klondike', 4, { draw: '1' });
  await tap(page, await topOf(page, 'stock'));
  await expect.poll(async () => (await stored<{ moves: string[] }>(page, 'saves', 'klondike'))?.moves.length ?? 0).toBeGreaterThan(0);
  await settled(page);
  // Picture progress, made by the rewards part itself on the first visit and added to here.
  const made = await stored<Record<string, unknown>>(page, 'rewards', 'state');
  await fill(page, 'rewards', [['state', { ...made, current: { ...(made.current as object), count: 9 } }]]);
  await fill(page, 'photos', [['key', 'PLANTEDSECRETKEY'], ['index', { caption: 'Marmalade on the jetty' }]]);
  await screen(page, './#/');

  const copy = await saveCopy(page);
  expect(copy).not.toContain('PLANTEDSECRETKEY');
  expect(copy).not.toContain('Marmalade');
  const save = await stored<unknown>(page, 'saves', 'klondike');
  const results = await stored<unknown[]>(page, 'results');
  const rewards = await stored<unknown>(page, 'rewards', 'state');

  const context = await browser.newContext({ ...info.project.use });
  const clean = await context.newPage();
  const errors = watchForErrors(clean);
  await ready(clean);
  await bringBack(clean, copy);
  const dialog = clean.locator('.history-dialog');
  await expect(dialog).toContainText('This copy was made on');
  await expect(dialog).toContainText('12 finished games');
  await expect(dialog).toContainText('In progress: Klondike');
  await expect(dialog).toContainText('9 pieces');
  await expect(dialog).toContainText('replace everything');
  await clean.locator('[data-id="replace"]').tap();
  await expect(clean.locator('.toast')).toContainText('brought back');
  await expect(clean.locator('[data-id="continue"]')).toContainText('Carry on with Klondike');
  await expect(clean.locator('.rewards-count')).toHaveText('9 of 24 pieces');
  expect(await stored(clean, 'saves', 'klondike')).toEqual(save);
  expect(await stored(clean, 'results')).toEqual(results);
  expect(await stored<Record<string, unknown>>(clean, 'rewards', 'state')).toMatchObject({ current: (rewards as { current: object }).current });
  expect(await stored(clean, 'settings', 'app')).toMatchObject({ speed: 'quick' });
  await clean.locator('[data-id="continue"]').tap();
  await expect(clean.locator('.game-status')).toContainText(`${(save as { moves: string[] }).moves.length} moves`);
  expect(errors).toEqual([]);
  await context.close();
});

test('a bad file changes nothing and is explained; so does saying no', async ({ page }) => {
  await ready(page);
  await fill(page, 'results', entries(3));
  const copy = await saveCopy(page);
  await fill(page, 'results', [['mine', result({ id: 'mine' })]]);
  const before = await stored(page, 'results');

  for (const [content, words] of [
    [copy.slice(0, copy.length / 2), 'cut short'],
    [copy.replace('"won"', '"wan"'), 'damaged'],
    ['a shopping list', 'isn’t a copy'],
    ['', 'empty'],
  ] as const) {
    await bringBack(page, content);
    await expect(page.locator('.dialog')).toContainText(words);
    await expect(page.locator('.dialog')).toContainText('Nothing on this device has been changed.');
    await page.locator('[data-id="ok"]').tap();
    expect(await stored(page, 'results')).toEqual(before);
  }

  await bringBack(page, copy);
  await page.locator('[data-id="no"]').tap();
  await expect(page.locator('.dialog')).toHaveCount(0);
  expect(await stored(page, 'results')).toEqual(before);
});

test('from inside a game the copy can be saved but not brought back', async ({ page }) => {
  await ready(page);
  await openDeal(page, 'klondike', 4, { draw: '1' });
  await page.locator('[data-id="menu"]').tap();
  await page.locator('[data-id="settings"]').tap();
  await page.locator('[data-id="restore-copy"]').tap();
  await expect(page.getByRole('heading', { name: 'Go to the home screen first' })).toBeVisible();
});
