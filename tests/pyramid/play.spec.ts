// Pyramid in a real WebKit, in both orientations (the two projects in playwright.config.ts).
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { GameResult, SavedGame } from '../../src/contracts/result';
import { replay } from '../../src/engine/engine';
import { pyramidEngine } from '../../src/games/pyramid/engine/pyramid';
import { noSidewaysScroll, openDeal, openHome, settled, stored, tap, topOf, watchForErrors } from '../helpers/app';
import { safePlaysOff } from '../klondike/leave-at';
import { STUCK, WON } from './games';
import type { RecordedGame } from './games';

// These replay recorded games move by move, so the automatic safe plays are switched off: see help.spec.ts.
test.beforeEach(({ page }) => safePlaysOff(page));

const moves = (page: Page) => page.locator('.game-status');
const prompt = (page: Page) => page.locator('.slot[data-pile="prompt"]');

/** Carry out an engine move by touch: the button, a King, or two cards. */
async function makeMove(page: Page, move: string): Promise<void> {
  if (move === 'turn' || move === 'redeal') {
    await tap(page, page.locator(`.slot[data-pile="${move}"]`));
    return;
  }
  for (const pile of move.split('+')) await tap(page, await topOf(page, pile));
}

async function quick(page: Page): Promise<void> {
  await openHome(page);
  await page.locator('[data-id="settings"]').tap();
  await page.locator('[data-value="quick"]').tap();
}

/** Put a game into storage part-way through, as if it had been left there. */
async function leaveAt(page: Page, game: RecordedGame, count: number): Promise<void> {
  await openHome(page);
  const list = game.moves.slice(0, count);
  const state = replay(pyramidEngine, game.seed, { redeals: game.redeals }, list).at(-1)!;
  await page.evaluate(
    async ({ seed, redeals, list, state }) => {
      const now = Date.now();
      const save = {
        schema: 1, runId: `test-${seed}`, gameId: 'pyramid', seed, options: { redeals }, settingKey: `redeals-${redeals}`, knownWinnable: false, engineVersion: 1,
        moves: list, state, startedAt: now, updatedAt: now, activeMs: 65_000, playMs: 64_000,
      };
      await new Promise((resolve, reject) => {
        const open = indexedDB.open('games-drawer');
        open.onsuccess = () => {
          const tx = open.result.transaction('saves', 'readwrite');
          tx.objectStore('saves').put(save, 'pyramid');
          tx.oncomplete = () => {
            open.result.close();
            resolve(null);
          };
          tx.onerror = reject;
        };
      });
    },
    { seed: game.seed, redeals: game.redeals, list, state },
  );
  await page.goto('./#/play/pyramid');
  // Let the game arrive first: a reload while its code is still loading is reported as an error.
  await settled(page);
  await page.reload();
  await settled(page);
}

test('a whole game with a redeal, won by touch', async ({ page }) => {
  test.setTimeout(600_000);
  const errors = watchForErrors(page);
  await quick(page);
  await openDeal(page, 'pyramid', WON.seed, { redeals: WON.redeals });
  for (const [i, move] of WON.moves.entries()) {
    await makeMove(page, move);
    if (i + 1 < WON.moves.length) await expect(moves(page), `move ${i + 1}: ${move}`).toHaveText(new RegExp(`^${i + 1} move`));
    await settled(page);
    if (move === 'redeal') await expect(moves(page)).toContainText('1 redeal left');
  }
  await expect(page.getByRole('heading', { name: 'You won. Well done.' })).toBeVisible();
  const [result] = await stored<GameResult[]>(page, 'results');
  expect(result).toMatchObject({
    gameId: 'pyramid', settingKey: 'redeals-2', seed: WON.seed, ending: 'won', moves: WON.moves.length, measures: { cardsLeft: 0 },
  });
  expect(await stored(page, 'saves', 'pyramid')).toBeUndefined();
  expect(errors).toEqual([]);
});

test('the chosen card says what is needed; wrong pairs and covered cards are explained', async ({ page }) => {
  const errors = watchForErrors(page);
  // Deal 21: the bottom row is free.
  await openDeal(page, 'pyramid', WON.seed, { redeals: '2' });
  await expect(prompt(page)).toHaveText('Tap two cards that make 13.');
  await expect(page.locator('.card.pyramid-covered')).toHaveCount(21);
  const state = pyramidEngine.create(WON.seed, { redeals: '2' });
  const covered = await topOf(page, 'p4-2');
  await tap(page, covered);
  await expect(page.locator('.toast.is-shown')).toContainText('lying on it');
  await expect(page.locator('.card.is-selected')).toHaveCount(0);
  // Two free cards that don't make 13.
  const bottom = [1, 2, 3, 4, 5, 6, 7].map((i) => `p7-${i}`);
  const first = bottom.find((p) => !pyramidEngine.press(state, p))!;
  const other = bottom.find((p) => p !== first && !pyramidEngine.press(state, p) && !pyramidEngine.apply(state, `${first}+${p}`).ok)!;
  await tap(page, await topOf(page, first));
  await expect(prompt(page)).toContainText('chosen. Find');
  await expect(page.locator('.card.is-selected')).toHaveCount(1);
  await tap(page, await topOf(page, other));
  await expect(page.locator('.toast.is-shown')).toContainText('not 13');
  await expect(moves(page)).toContainText('0 moves');
  // The second card is now the chosen one; touching it again puts it down.
  await tap(page, await topOf(page, other));
  await expect(prompt(page)).toHaveText('Tap two cards that make 13.');
  await page.locator('[data-id="hint"]').tap();
  await expect(page.locator('.toast.is-shown')).toContainText(/Take away|Turn/);
  expect(errors).toEqual([]);
});

test('undo goes back across a redeal, and a closed game resumes exactly', async ({ page, context }) => {
  await quick(page);
  const redeal = WON.moves.indexOf('redeal');
  await leaveAt(page, WON, redeal);
  const places = (p: Page) =>
    p.locator('.stage .card').evaluateAll((cards) => cards.map((c) => `${c.getAttribute('data-card')} ${c.getAttribute('data-pile')} ${c.getAttribute('data-index')} ${c.classList.contains('is-down')}`).sort());
  await expect(moves(page)).toContainText('2 redeals left');
  const before = await places(page);
  await makeMove(page, 'redeal');
  await expect(moves(page)).toContainText('1 redeal left');
  await settled(page);
  const after = await places(page);
  const save = await stored<SavedGame>(page, 'saves', 'pyramid');
  await page.close({ runBeforeUnload: false });

  const again = await context.newPage();
  await openHome(again);
  await again.locator('[data-id="continue"]').tap();
  await settled(again);
  await expect(moves(again)).toContainText('1 redeal left');
  expect(await places(again)).toEqual(after);
  expect(await stored<SavedGame>(again, 'saves', 'pyramid')).toMatchObject({ runId: save.runId, moves: save.moves, state: save.state });
  await again.locator('[data-id="undo"]').tap();
  await expect(moves(again)).toContainText('2 redeals left');
  await settled(again);
  expect(await places(again)).toEqual(before);
  // And on further back, past where it was closed. The whole way to the deal is in rules.test.ts.
  for (let i = 1; i <= 3; i++) {
    await again.locator('[data-id="undo"]').tap();
    await expect(moves(again)).toContainText(`${redeal - i} moves`);
  }
});

test('when stuck it says how many were left, and leaving records them (P12, P13)', async ({ page }) => {
  await leaveAt(page, STUCK, STUCK.moves.length);
  const left = replay(pyramidEngine, STUCK.seed, { redeals: STUCK.redeals }, STUCK.moves).at(-1)!.pyramid.filter(Boolean).length;
  const notice = page.getByRole('dialog', { name: 'No more pairs' });
  await expect(notice).toBeVisible();
  await expect(notice).toContainText(`${left} left`);
  for (const name of ['Undo', 'Restart this deal', 'New deal', 'Home', 'Keep looking']) await expect(notice.getByRole('button', { name })).toBeVisible();
  await notice.getByRole('button', { name: 'Keep looking' }).tap();
  await expect(prompt(page)).toHaveText(`No more pairs. ${left} pyramid cards left.`);
  await page.locator('[data-id="new-game"]').tap();
  await page.getByRole('dialog').locator('[data-id="new"]').tap();
  await expect.poll(() => stored<GameResult[]>(page, 'results')).toHaveLength(1);
  expect((await stored<GameResult[]>(page, 'results'))[0]).toMatchObject({ ending: 'natural', settingKey: 'redeals-0', measures: { cardsLeft: left } });
});

test('nothing scrolls sideways, on the iPad, a phone or a desktop', async ({ page }) => {
  await openDeal(page, 'pyramid', WON.seed, { redeals: '2' });
  for (const [width, height] of [[1180, 820], [820, 1180], [390, 844], [1440, 900]] as const) {
    await page.setViewportSize({ width, height });
    await settled(page);
    await noSidewaysScroll(page);
    // Every card and place is on the screen, once the table has been laid out afresh.
    const outside = () =>
      page.locator('.stage .card, .stage .slot').evaluateAll(
        (items, w) => items.filter((item) => item.getBoundingClientRect().left < -1 || item.getBoundingClientRect().right > w + 1).length,
        width,
      );
    await expect.poll(outside, { message: `${width}x${height}` }).toBe(0);
    await noSidewaysScroll(page);
  }
});
