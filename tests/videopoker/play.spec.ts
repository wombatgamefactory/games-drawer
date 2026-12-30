// Video Poker in a real WebKit, by touch, in both orientations.
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { GameResult } from '../../src/contracts/result';
import { bestHold } from '../../src/games/videopoker/engine/best';
import { drawMove } from '../../src/games/videopoker/engine/videopoker';
import { noSidewaysScroll, openDeal, openHome, stored, tap, watchForErrors } from '../helpers/app';
import { card, id, openAt, play, save, showing, table, touch } from './browser';
import { findGame, playGame, sensible } from './players';
import type { Played } from './players';

/** The shortest of many games that fit, to keep the tapping down. */
function shortest(bet: number, fits: (game: Played) => boolean, keep = false): Played {
  let found: Played | null = null;
  for (let seed = 1; seed < 1500; seed++) {
    const game = playGame(seed, bet, sensible, keep);
    if (fits(game) && (!found || game.moves.length < found.moves.length)) found = game;
  }
  return found!;
}

const results = (page: Page) => stored<GameResult[]>(page, 'results');

async function start(page: Page, game: Played): Promise<void> {
  await openHome(page);
  await openDeal(page, 'videopoker', game.seed);
  await showing(page, game.states[0]!);
}

test('a game won and finished by touch', async ({ page }) => {
  const errors = watchForErrors(page);
  const game = shortest(5, (g) => g.states.at(-1)!.won && g.moves.filter((m) => m.startsWith('draw')).length >= 2);
  await start(page, game);
  await play(page, game, 0, game.moves.length - 1);
  await expect(page.getByRole('heading', { name: 'You’ve doubled your coins!' })).toBeVisible();
  await id(page, 'finish-now').tap();
  await expect(page.getByRole('heading', { name: 'You won. Well done.' })).toBeVisible();
  const [result] = await results(page);
  const last = game.states.at(-1)!;
  expect(result).toMatchObject({ gameId: 'videopoker', settingKey: 'standard', ending: 'won', measures: { coins: last.most }, highlights: { hands: last.hands, mostCoins: last.most, brief: true } });
  expect(await stored(page, 'saves', 'videopoker')).toBeUndefined();

  // History reads it from the manifest alone.
  await page.locator('[data-id="choose-game"]').tap();
  await page.locator('[data-id="history"]').tap();
  const entry = page.locator('.history-game[data-game="videopoker"]');
  await expect(entry).toContainText('Most coins');
  await expect(entry).toContainText(String(last.most));
  expect(errors).toEqual([]);
});

test('V7: a win is kept after playing on until the coins run out, and survives a reload', async ({ page }) => {
  const errors = watchForErrors(page);
  const game = shortest(5, (g) => g.states.at(-1)!.won && g.states.at(-1)!.coins === 0, true);
  const asked = game.states.findIndex((s) => s.phase === 'won');
  await start(page, game);
  await play(page, game, 0, asked);

  // Saves and resumes after a win, with the question still to be answered.
  await page.reload();
  await showing(page, game.states[asked]!);
  await expect(page.getByRole('heading', { name: 'You’ve doubled your coins!' })).toBeVisible();
  await play(page, game, asked, asked + 1);
  await expect(page.locator('.actions [data-id="finish"]')).toBeVisible();
  await page.reload();
  await showing(page, game.states[asked + 1]!);
  await expect(page.locator('.actions [data-id="finish"]')).toBeVisible();

  await play(page, game, asked + 1);
  await expect(page.getByRole('heading', { name: 'You won. Well done.' })).toBeVisible();
  const [result] = await results(page);
  expect(result).toMatchObject({ ending: 'won', highlights: { coins: 0 } });
  expect(errors).toEqual([]);
});

test('V8: a game lost by touch', async ({ page }) => {
  const errors = watchForErrors(page);
  const game = shortest(5, (g) => !g.states.at(-1)!.won);
  await start(page, game);
  await play(page, game);
  await expect(page.getByRole('heading', { name: 'Good game.' })).toBeVisible();
  const [result] = await results(page);
  expect(result).toMatchObject({ ending: 'natural', highlights: { coins: 0 } });
  // Over in a few hands and a few seconds: no pieces (RW3a).
  await expect(page.locator('.end-reward')).toBeEmpty();
  await page.locator('[data-id="play-again"]').tap();
  await expect(table(page)).toHaveAttribute('data-coins', '20');
  expect(errors).toEqual([]);
});

test('a game of ten hands or more earns as a finished game', async ({ page }) => {
  const errors = watchForErrors(page);
  const game = findGame(1, (g, last) => !last.won && last.hands >= 20 && g.moves.length > 0);
  await openAt(page, game, game.moves.length - 2);
  await play(page, game, game.moves.length - 2);
  await expect(page.getByRole('heading', { name: 'Good game.' })).toBeVisible();
  await expect(page.locator('.end-reward')).toContainText('Finishing the game: +2');
  const [result] = await results(page);
  expect(result).toMatchObject({ highlights: { brief: false } });
  expect(errors).toEqual([]);
});

test('coins in and out, Same again, Deal and the odds', async ({ page }) => {
  const errors = watchForErrors(page);
  const game = findGame(2, (g) => g.states.length > 12);
  await start(page, game);
  const odds = page.locator('.videopoker-odds');
  await expect(odds.locator('tbody tr')).toHaveCount(9);
  await expect(odds).toContainText('With 1 coin');
  await expect(odds).toContainText('A royal flush pays extra with 5 coins.');
  await id(page, 'bank').tap();
  await id(page, 'add').tap();
  await id(page, 'add').tap();
  await expect(odds).toContainText('With 3 coins');
  await id(page, 'back').tap();
  await expect(odds).toContainText('With 2 coins');
  await expect(table(page)).toHaveAttribute('data-coins', '18');
  await expect(table(page)).toHaveAttribute('data-wait', 'bet');
  await id(page, 'deal').tap();
  await showing(page, game.states[3]!);
  await expect(page.locator('.videopoker .card[data-pile^="h"]')).toHaveCount(5);
  await play(page, game, 3, 4);
  await id(page, 'again').tap();
  await showing(page, game.states[5]!);
  await expect(odds).toContainText('With 2 coins');
  expect(errors).toEqual([]);
});

test('Hint, holds, and a resume with some cards held', async ({ page }) => {
  const errors = watchForErrors(page);
  // A first hand that pays as dealt, with something to hold.
  const game = findGame(5, (g) => g.states[5]!.phase === 'draw' && /^Hold the pair/.test(bestHold(g.states[5]!.cards, 5).text) && bestHold(g.states[5]!.cards, 5).aim === 8);
  await start(page, game);
  await play(page, game, 0, 5);
  const dealt = game.states[5]!;
  const advice = bestHold(dealt.cards, 5);
  await expect(page.locator('.videopoker-odds tr.is-lit')).toContainText('Jacks or better');
  await page.locator('.actions [data-id="hint"]').tap();
  await expect(page.locator('.videopoker-prompt')).toHaveText(advice.text);
  await expect(page.locator('.videopoker .card.videopoker-hinted')).toHaveCount(2);
  await expect(page.locator('.videopoker-hold.is-suggested')).toHaveCount(2);

  const [first, second] = advice.held as [number, number];
  await tap(page, card(page, first));
  await id(page, `hold-${second + 1}`).tap();
  await expect(page.locator('.videopoker .card.videopoker-held')).toHaveCount(2);
  await expect(id(page, `hold-${first + 1}`)).toHaveText('✓ Held');
  // A change of mind.
  const spare = [0, 1, 2, 3, 4].find((i) => !advice.held.includes(i))!;
  await tap(page, card(page, spare));
  await tap(page, card(page, spare));
  await expect.poll(async () => (await save(page)).extra.held).toEqual(advice.held);

  await page.reload();
  await showing(page, dealt);
  await expect(page.locator('.videopoker .card.videopoker-held')).toHaveCount(2);
  await expect(page.locator('.videopoker-prompt')).toHaveText(advice.text);
  await id(page, 'draw').tap();
  await expect.poll(async () => (await save(page)).moves.at(-1)).toBe(drawMove(advice.held));
  await expect(table(page)).toHaveAttribute('data-wait', /bet|won/);
  // The pair is still there, and its line is lit for the final hand.
  await expect(page.locator('.videopoker-odds tr.is-lit')).toHaveCount(1);
  expect(await page.locator('.videopoker .card.videopoker-pays').count()).toBeGreaterThanOrEqual(2);
  expect(errors).toEqual([]);
});

test('New game after winning keeps the win', async ({ page }) => {
  const game = shortest(5, (g) => g.states.at(-1)!.won);
  await openAt(page, game, game.moves.length - 1);
  await id(page, 'keep').tap();
  await expect(table(page)).toHaveAttribute('data-wait', 'bet');
  await page.locator('[data-id="new-game"]').tap();
  await page.getByRole('dialog').locator('[data-id="new"]').tap();
  await expect.poll(async () => (await results(page)).map((r) => r.ending)).toEqual(['won']);
});

test('a report can be opened over a game', async ({ page }) => {
  const errors = watchForErrors(page);
  const game = shortest(5, (g) => !g.states.at(-1)!.won);
  await openAt(page, game, 5);
  await page.locator('[data-id="menu"]').tap();
  await page.locator('[data-id="report"]').tap();
  await expect(page.getByRole('dialog')).toContainText(/wrong/i);
  expect(errors).toEqual([]);
});

const SIZES = [
  [1180, 820],
  [820, 1180],
  [390, 844],
  [1440, 900],
] as const;

/** Nothing scrolls sideways, the whole odds table is on the screen, and nothing lies over anything else. */
async function fitsAt(page: Page, what: string): Promise<void> {
  await noSidewaysScroll(page);
  const found = await page.evaluate(() => {
    const box = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)].filter((e) => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden').map((e) => e.getBoundingClientRect());
    const odds = document.querySelector<HTMLElement>('.videopoker-odds')!;
    const all = (selector: string) => box(selector).map((r) => ({ x: r.x, y: r.y, right: r.right, bottom: r.bottom, height: r.height }));
    return {
      width: window.innerWidth,
      height: window.innerHeight,
      hidden: odds.scrollHeight - odds.clientHeight,
      odds: all('.videopoker-odds')[0]!,
      rows: all('.videopoker-odds tbody tr'),
      controls: all('.videopoker-money button, .videopoker-box, .videopoker-hold, .videopoker-prompt'),
      buttons: all('.videopoker button, .actions button'),
      cards: all('.videopoker .card[data-pile^="h"], .videopoker .slot'),
      felt: all('.videopoker-felt')[0]!,
      prompt: all('.videopoker-prompt')[0]!,
      money: all('.videopoker-money')[0]!,
    };
  });
  expect(found.rows, what).toHaveLength(9);
  expect(found.hidden, `${what}: the odds table scrolls`).toBeLessThanOrEqual(1);
  for (const r of [found.odds, ...found.rows, ...found.controls, ...found.cards]) {
    expect(r.x, what).toBeGreaterThanOrEqual(-0.5);
    expect(r.y, what).toBeGreaterThanOrEqual(-0.5);
    expect(r.right, what).toBeLessThanOrEqual(found.width + 0.5);
    expect(r.bottom, what).toBeLessThanOrEqual(found.height + 0.5);
  }
  for (const r of found.buttons) expect(r.height, what).toBeGreaterThanOrEqual(44);
  for (const r of found.cards) {
    expect(r.y, `${what}: cards under the prompt`).toBeGreaterThanOrEqual(found.prompt.bottom - 1);
    expect(r.bottom, `${what}: cards over the coins`).toBeLessThanOrEqual(found.money.y + 1);
  }
  // The buttons under the table stay on it, and clear of the odds.
  for (const r of found.controls) {
    expect(r.bottom, what).toBeLessThanOrEqual(found.money.bottom + 0.5);
    const clear = r.x >= found.odds.right - 1 || r.y >= found.odds.bottom - 1;
    expect(clear, `${what}: something over the odds`).toBe(true);
  }
}

for (const [width, height] of SIZES) {
  test(`at ${width}x${height} the odds are all in view and nothing is cramped`, async ({ page }, info) => {
    test.skip(info.project.name !== 'landscape', 'sets its own size');
    await page.setViewportSize({ width, height });
    const game = shortest(5, (g) => g.states.at(-1)!.won);
    const what = `${width}x${height}`;
    await start(page, game);
    await fitsAt(page, `${what}, before the first coin`);
    await play(page, game, 0, 3);
    await fitsAt(page, `${what}, coins in`);
    await play(page, game, 3, 5);
    await page.locator('.actions [data-id="hint"]').tap();
    await fitsAt(page, `${what}, a dealt hand with a hint`);
    await openAt(page, game, game.moves.length - 2);
    await touch(page, game.moves.at(-2)!, game.states.at(-3)!);
    await showing(page, game.states.at(-2)!);
    await fitsAt(page, `${what}, the win question`);
    await id(page, 'keep').tap();
    await expect(table(page)).toHaveAttribute('data-wait', 'bet');
    await fitsAt(page, `${what}, after keeping on`);
  });
}
