// FreeCell in a real WebKit, in both orientations (the two projects in playwright.config.ts).
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { GameResult, SavedGame } from '../../src/contracts/result';
import { replay } from '../../src/engine/engine';
import { freecellEngine } from '../../src/games/freecell/engine/freecell';
import { drag, noSidewaysScroll, openDeal, openHome, settled, stored, tap, topOf, watchForErrors } from '../helpers/app';
import { safePlaysOff } from '../klondike/leave-at';
import { STUCK, WON } from './games';

// These replay recorded games move by move, so the automatic safe plays are switched off: see help.spec.ts.
test.beforeEach(({ page }) => safePlaysOff(page));

const moves = (page: Page) => page.locator('.game-status');

/** Carry out an engine move by touch: the card, then where it goes. `byDrag` uses a drag instead. */
async function makeMove(page: Page, move: string, byDrag = false): Promise<void> {
  const [, from, to, count] = /^(\w+)>(\w+)(?::(\d+))?$/.exec(move)!;
  const top = page.locator(`.card[data-pile="${from}"][data-top]`);
  const index = Number(await top.getAttribute('data-index')) - (Number(count ?? 1) - 1);
  const card = page.locator(`.card[data-pile="${from}"][data-index="${index}"]`);
  const suit = (await card.getAttribute('data-card'))![1];
  const target = await topOf(page, to === 'f' ? `f${suit}` : to!);
  if (byDrag) await drag(page, card, target);
  else {
    await tap(page, card);
    await tap(page, target);
  }
}

async function chooseSettings(page: Page): Promise<void> {
  await openHome(page);
  await page.locator('[data-id="settings"]').tap();
  await page.locator('[data-value="choose"]').tap();
  await page.locator('[data-value="quick"]').tap();
}

/** Put a game into storage part-way through, as if it had been left there. */
async function leaveAt(page: Page, game: { seed: number; moves: string[] }, count: number): Promise<void> {
  await openHome(page);
  const list = game.moves.slice(0, count);
  const state = replay(freecellEngine, game.seed, {}, list).at(-1)!;
  await page.evaluate(
    async ({ seed, list, state }) => {
      const now = Date.now();
      const save = {
        schema: 1, runId: `test-${seed}`, gameId: 'freecell', seed, options: {}, settingKey: 'standard', knownWinnable: false, engineVersion: 1,
        moves: list, state, startedAt: now, updatedAt: now, activeMs: 65_000, playMs: 64_000,
      };
      await new Promise((resolve, reject) => {
        const open = indexedDB.open('games-drawer');
        open.onsuccess = () => {
          const tx = open.result.transaction('saves', 'readwrite');
          tx.objectStore('saves').put(save, 'freecell');
          tx.oncomplete = () => {
            open.result.close();
            resolve(null);
          };
          tx.onerror = reject;
        };
      });
    },
    { seed: game.seed, list, state },
  );
  await page.goto('./#/play/freecell');
  // Let the game arrive first: a reload while its code is still loading is reported as an error.
  await settled(page);
  await page.reload();
  await settled(page);
}

test('a whole game, won by touch, runs and all', async ({ page }) => {
  test.setTimeout(600_000);
  const errors = watchForErrors(page);
  await chooseSettings(page);
  await openDeal(page, 'freecell', WON.seed);
  for (const [i, move] of WON.moves.entries()) {
    // The game may offer to finish itself before the recording ends.
    if (await page.getByRole('heading', { name: 'You won. Well done.' }).isVisible()) break;
    await makeMove(page, move, i % 7 === 3);
    await expect(moves(page), `move ${i + 1}: ${move}`).toHaveText(new RegExp(`^${i + 1} move`));
    await settled(page);
  }
  await expect(page.getByRole('heading', { name: 'You won. Well done.' })).toBeVisible();
  const [result] = await stored<GameResult[]>(page, 'results');
  expect(result).toMatchObject({ gameId: 'freecell', settingKey: 'standard', seed: WON.seed, ending: 'won', moves: WON.moves.length });
  expect(await stored(page, 'saves', 'freecell')).toBeUndefined();
  expect(errors).toEqual([]);
});

test('Finish plays out a game that is certainly won (F12)', async ({ page }) => {
  const errors = watchForErrors(page);
  const states = replay(freecellEngine, WON.seed, {}, WON.moves);
  const ready = states.findIndex((s) => freecellEngine.finish(s) !== null);
  await leaveAt(page, WON, ready);
  await page.locator('[data-id="finish"]').tap();
  await expect(page.getByRole('heading', { name: 'You won. Well done.' })).toBeVisible();
  const [result] = await stored<GameResult[]>(page, 'results');
  expect(result).toMatchObject({ ending: 'won' });
  expect(errors).toEqual([]);
});

test('a run moves as one move and is undone as one; a closed game resumes exactly', async ({ page, context }) => {
  await chooseSettings(page);
  const run = WON.moves.findIndex((move) => move.includes(':'));
  await leaveAt(page, WON, run);
  const places = (p: Page) =>
    p.locator('.stage .card').evaluateAll((cards) => cards.map((c) => `${c.getAttribute('data-card')} ${c.getAttribute('data-pile')} ${c.getAttribute('data-index')}`).sort());
  const before = await places(page);
  await makeMove(page, WON.moves[run]!);
  await expect(moves(page)).toHaveText(`${run + 1} moves`);
  await settled(page);
  const after = await places(page);
  await page.locator('[data-id="undo"]').tap();
  await expect(moves(page)).toHaveText(`${run} moves`);
  await settled(page);
  expect(await places(page)).toEqual(before);
  await makeMove(page, WON.moves[run]!, true);
  await settled(page);
  await expect(moves(page)).toHaveText(`${run + 1} moves`);
  const save = await stored<SavedGame>(page, 'saves', 'freecell');
  await page.close({ runBeforeUnload: false });

  const again = await context.newPage();
  await openHome(again);
  await again.locator('[data-id="continue"]').tap();
  await settled(again);
  expect(await places(again)).toEqual(after);
  expect(await stored<SavedGame>(again, 'saves', 'freecell')).toMatchObject({ runId: save.runId, moves: save.moves, state: save.state });
  await again.locator('[data-id="undo"]').tap();
  await settled(again);
  expect(await places(again)).toEqual(before);
});

test('a tap plays the best move, a refused move says why, and a hint lights up', async ({ page }) => {
  await openDeal(page, 'freecell', 3);
  await tap(page, await topOf(page, 'c8'));
  await expect(moves(page)).toHaveText('1 move');
  await settled(page);
  // A drag onto a card it doesn't fit is refused in words, and the card goes back.
  const state = replay(freecellEngine, 3, {}, (await stored<SavedGame>(page, 'saves', 'freecell')).moves).at(-1)!;
  const to = [1, 2, 3, 4, 5, 6].find((i) => !freecellEngine.apply(state, `c1>c${i + 1}`).ok)!;
  const card = page.locator('.card[data-pile="c1"][data-top]');
  const before = (await card.boundingBox())!;
  await drag(page, card, await topOf(page, `c${to + 1}`));
  await expect(page.locator('.toast.is-shown')).toContainText(/needs|Nothing goes|only into/);
  await settled(page);
  const after = (await card.boundingBox())!;
  expect(Math.abs(after.x - before.x) + Math.abs(after.y - before.y)).toBeLessThan(2);
  await page.locator('[data-id="hint"]').tap();
  await expect(page.locator('.card.is-hint').first()).toBeAttached();
  await expect(page.locator('.toast.is-shown')).toContainText(/Move the/);
});

test('the stuck notice (F13), and leaving from it is a natural end', async ({ page }) => {
  await leaveAt(page, STUCK, STUCK.moves.length);
  const notice = page.getByRole('dialog', { name: 'No helpful moves left' });
  await expect(notice).toBeVisible();
  await notice.getByRole('button', { name: 'New deal' }).tap();
  await expect.poll(() => stored<GameResult[]>(page, 'results')).toHaveLength(1);
  expect((await stored<GameResult[]>(page, 'results'))[0]).toMatchObject({ ending: 'natural', moves: STUCK.moves.length });
});

test('nothing scrolls sideways, on the iPad, a phone or a desktop', async ({ page }) => {
  await openDeal(page, 'freecell', WON.seed);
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
