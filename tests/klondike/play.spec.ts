// Klondike in a real WebKit, in both orientations (the two projects in playwright.config.ts).
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { GameResult, SavedGame } from '../../src/contracts/result';
import { replay } from '../../src/engine/engine';
import { klondikeEngine } from '../../src/games/klondike/engine/klondike';
import { drag, openDeal, openHome, settled, stored, tap, topOf, watchForErrors } from '../helpers/app';
import { safePlaysOff } from './leave-at';
import { STUCK, WON_DRAW_1, WON_DRAW_3 } from './games';

// These replay recorded games move by move, so the automatic safe plays are switched off: see help.spec.ts.
test.beforeEach(({ page }) => safePlaysOff(page));

const moves = (page: Page) => page.locator('.game-status');

/** Carry out an engine move by touch: chosen card, then where it goes. `byDrag` uses a drag instead. */
async function makeMove(page: Page, move: string, byDrag = false): Promise<void> {
  if (move === 'stock') {
    await tap(page, await topOf(page, 'stock'));
    return;
  }
  const [, from, to, count] = /^(\w+)>(\w+)(?::(\d+))?$/.exec(move)!;
  const pile = from === 'w' ? 'waste' : from!;
  const top = page.locator(`.card[data-pile="${pile}"][data-top]`);
  const index = Number(await top.getAttribute('data-index')) - (Number(count ?? 1) - 1);
  const card = page.locator(`.card[data-pile="${pile}"][data-index="${index}"]`);
  const suit = (await card.getAttribute('data-card'))![1];
  const target = await topOf(page, to === 'f' ? `f${suit}` : to!);
  if (byDrag) await drag(page, card, target);
  else {
    await tap(page, card);
    await tap(page, target);
  }
}

test('a whole game of Draw 1, won by touch', async ({ page }) => {
  test.setTimeout(600_000);
  const errors = watchForErrors(page);
  await openHome(page);
  await page.locator('[data-id="settings"]').tap();
  await page.locator('[data-value="choose"]').tap();
  await page.locator('[data-value="quick"]').tap();
  await openDeal(page, 'klondike', WON_DRAW_1.seed, { draw: '1' });
  for (const [i, move] of WON_DRAW_1.moves.entries()) {
    // Every fifth card is dragged, the rest tapped.
    await makeMove(page, move, i % 5 === 0);
    await expect(moves(page), `move ${i + 1}: ${move}`).toHaveText(new RegExp(`^${i + 1} move`));
    await settled(page);
  }
  await expect(page.getByRole('heading', { name: 'You won. Well done.' })).toBeVisible();
  const [result] = await stored<GameResult[]>(page, 'results');
  expect(result).toMatchObject({
    gameId: 'klondike', settingKey: 'draw-1', seed: WON_DRAW_1.seed, ending: 'won', moves: WON_DRAW_1.moves.length, dealKey: `klondike|draw-1|${WON_DRAW_1.seed}`,
  });
  expect(result!.activeSeconds).toBeGreaterThan(0);
  expect(await stored(page, 'saves', 'klondike')).toBeUndefined();
  await page.locator('[data-id="play-again"]').tap();
  await expect(moves(page)).toHaveText('0 moves');
  expect(errors).toEqual([]);
});

/** Put a game into storage part-way through, as if it had been left there. */
async function leaveAt(page: Page, game: { seed: number; draw: string; moves: string[] }, count: number): Promise<void> {
  await openHome(page);
  const list = game.moves.slice(0, count);
  const state = replay(klondikeEngine, game.seed, { draw: game.draw }, list).at(-1)!;
  await page.evaluate(
    async ({ seed, draw, list, state }) => {
      const now = Date.now();
      const save = {
        schema: 1, runId: `test-${seed}`, gameId: 'klondike', seed, options: { draw }, settingKey: `draw-${draw}`, knownWinnable: false, engineVersion: 1,
        moves: list, state, startedAt: now, updatedAt: now, activeMs: 65_000, playMs: 64_000,
      };
      await new Promise((resolve, reject) => {
        const open = indexedDB.open('games-drawer');
        open.onsuccess = () => {
          const tx = open.result.transaction('saves', 'readwrite');
          tx.objectStore('saves').put(save, 'klondike');
          tx.oncomplete = () => {
            open.result.close();
            resolve(null);
          };
          tx.onerror = reject;
        };
      });
    },
    { seed: game.seed, draw: game.draw, list, state },
  );
  await page.goto('./#/play/klondike');
  // Let the game arrive first: a reload while its code is still loading is reported as an error.
  await settled(page);
  await page.reload();
  await settled(page);
}

test('Finish plays out a won game (K14)', async ({ page }) => {
  const errors = watchForErrors(page);
  // The point at which Draw 3 has nothing face down and no spare cards.
  const { moves: list } = WON_DRAW_3;
  await leaveAt(page, WON_DRAW_3, list.lastIndexOf('w>f') + 1);
  await page.locator('[data-id="finish"]').tap();
  await expect(page.getByRole('heading', { name: 'You won. Well done.' })).toBeVisible();
  const [result] = await stored<GameResult[]>(page, 'results');
  expect(result).toMatchObject({ ending: 'won', settingKey: 'draw-3' });
  expect(errors).toEqual([]);
});

test('closing in the middle and opening again resumes exactly', async ({ page, context }) => {
  await openDeal(page, 'klondike', WON_DRAW_1.seed, { draw: '1' });
  for (const move of WON_DRAW_1.moves.slice(0, 8)) {
    await makeMove(page, move, true);
    await settled(page);
  }
  const places = (p: Page) =>
    p.locator('.stage .card').evaluateAll((cards) => cards.map((c) => `${c.getAttribute('data-card')} ${c.getAttribute('data-pile')} ${c.getAttribute('data-index')} ${c.className}`).sort());
  await expect(moves(page)).toHaveText('8 moves');
  const before = await places(page);
  const save = await stored<SavedGame>(page, 'saves', 'klondike');
  // Killed, not closed politely.
  await page.close({ runBeforeUnload: false });

  const again = await context.newPage();
  await openHome(again);
  await again.locator('[data-id="continue"]').tap();
  await settled(again);
  await expect(moves(again)).toHaveText('8 moves');
  expect(await places(again)).toEqual(before);
  const later = await stored<SavedGame>(again, 'saves', 'klondike');
  expect(later).toMatchObject({ runId: save.runId, seed: save.seed, moves: save.moves, state: save.state });
  // Undo goes all the way back, past the point where it was closed (G5).
  for (let i = 0; i < 8; i++) await again.locator('[data-id="undo"]').tap();
  await expect(moves(again)).toHaveText('0 moves');
  await expect(again.locator('[data-id="undo"]')).toBeDisabled();
});

test('a tap plays a card, a refused drop says why, and the card goes home', async ({ page }) => {
  await openDeal(page, 'klondike', WON_DRAW_1.seed, { draw: '1' });
  // The first moves of this deal take the end of column 5 to the top.
  await tap(page, await topOf(page, 'c5'));
  await expect(moves(page)).toHaveText('1 move');
  await settled(page);
  const card = page.locator('.card[data-pile="c7"][data-top]');
  const before = (await card.boundingBox())!;
  await drag(page, card, await topOf(page, 'c1'));
  await expect(page.locator('.toast.is-shown')).toContainText(/needs|Only a King|Nothing goes/);
  await settled(page);
  const after = (await card.boundingBox())!;
  expect(Math.abs(after.x - before.x) + Math.abs(after.y - before.y)).toBeLessThan(2);
  await expect(moves(page)).toHaveText('1 move');
});

test('choosing a card lights up where it can go', async ({ page }) => {
  await openHome(page);
  await page.locator('[data-id="settings"]').tap();
  await page.locator('[data-value="choose"]').tap();
  await openDeal(page, 'klondike', WON_DRAW_1.seed, { draw: '1' });
  await tap(page, await topOf(page, 'c5'));
  await expect(page.locator('.card.is-selected')).toHaveCount(1);
  expect(await page.locator('.is-target').count()).toBeGreaterThan(0);
  await page.locator('[data-id="hint"]').tap();
  await expect(page.locator('.is-selected')).toHaveCount(0);
  await expect(page.locator('.card.is-hint').first()).toBeAttached();
  await expect(page.locator('.toast.is-shown')).toContainText(/Move|Turn/);
});

test('the stuck notice offers a way on, and leaving from it is a natural end (G9, G13)', async ({ page }) => {
  await leaveAt(page, STUCK, STUCK.moves.length);
  const notice = page.getByRole('dialog', { name: 'No helpful moves left' });
  await expect(notice).toBeVisible();
  for (const name of ['Undo', 'Restart this deal', 'New deal', 'Home', 'Keep looking']) await expect(notice.getByRole('button', { name })).toBeVisible();
  await notice.getByRole('button', { name: 'Keep looking' }).tap();
  await expect(notice).toBeHidden();
  await expect(moves(page)).toHaveText(`${STUCK.moves.length} moves`);
  await page.locator('[data-id="new-game"]').tap();
  await page.getByRole('dialog').locator('[data-id="new"]').tap();
  // The reward panel may come first, once there is one.
  await expect.poll(() => stored<GameResult[]>(page, 'results')).toHaveLength(1);
  const [result] = await stored<GameResult[]>(page, 'results');
  expect(result).toMatchObject({ ending: 'natural', moves: STUCK.moves.length, activeSeconds: expect.any(Number) });
  expect(result!.activeSeconds).toBeGreaterThanOrEqual(65);
});

test('a new deal in mid-game records an early end; an untouched deal records nothing', async ({ page }) => {
  await openDeal(page, 'klondike', 21);
  const deal = async () => {
    const run = await page.locator('.game-root').getAttribute('data-run');
    await page.locator('[data-id="new-game"]').tap();
    await page.getByRole('dialog').locator('[data-value="3"]').tap();
    await page.getByRole('dialog').locator('[data-id="new"]').tap();
    await expect(page.locator('.game-root')).not.toHaveAttribute('data-run', run!);
    await settled(page);
  };
  await deal();
  expect(await stored<GameResult[]>(page, 'results')).toEqual([]);
  await tap(page, await topOf(page, 'stock'));
  await expect(page.locator('.card[data-pile="waste"]')).toHaveCount(3);
  await deal();
  await expect.poll(() => stored<GameResult[]>(page, 'results')).toHaveLength(1);
  expect((await stored<GameResult[]>(page, 'results'))[0]).toMatchObject({ ending: 'early', moves: 1, settingKey: 'draw-3' });
});

test('restart puts the deal back', async ({ page }) => {
  await openDeal(page, 'klondike', 21);
  const first = await page.locator('.card[data-top]').evaluateAll((cards) => cards.map((c) => c.getAttribute('data-card')).sort());
  for (let i = 0; i < 3; i++) {
    await tap(page, await topOf(page, 'stock'));
    await settled(page);
  }
  await page.locator('[data-id="menu"]').tap();
  await page.locator('[data-id="restart"]').tap();
  await page.getByRole('dialog').locator('[data-id="restart"]').tap();
  await expect(moves(page)).toHaveText('0 moves');
  await settled(page);
  expect(await page.locator('.card[data-top]').evaluateAll((cards) => cards.map((c) => c.getAttribute('data-card')).sort())).toEqual(first);
});

for (const game of ['klondike', 'freecell']) {
  test(`${game}: the suit piles run hearts, diamonds, clubs, spades`, async ({ page }) => {
    await openDeal(page, game, 1);
    await settled(page);
    const places = await page.locator('.slot[data-pile^="f"]').evaluateAll((slots) =>
      slots.map((slot) => ({ id: (slot as HTMLElement).dataset.pile!, box: slot.getBoundingClientRect() })).map(({ id, box }) => ({ id, along: box.left + box.top })),
    );
    expect(places.sort((a, b) => a.along - b.along).map((p) => p.id)).toEqual(['fH', 'fD', 'fC', 'fS']);
  });
}
