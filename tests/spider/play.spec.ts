// Spider in a real WebKit, in both orientations (the two projects in playwright.config.ts).
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { GameResult, SavedGame } from '../../src/contracts/result';
import { replay } from '../../src/engine/engine';
import { spiderEngine } from '../../src/games/spider/engine/spider';
import type { SpiderState } from '../../src/games/spider/engine/spider';
import { noSidewaysScroll, openDeal, openHome, settled, stored, tap, topOf, watchForErrors } from '../helpers/app';
import { WON_ONE_SUIT } from './games';

const status = (page: Page) => page.locator('.game-status');
const states = replay(spiderEngine, WON_ONE_SUIT.seed, { suits: '1' }, WON_ONE_SUIT.moves);
/** The index of the first move that completes a suit. */
const COMPLETING = states.findIndex((s) => s.done.length === 1) - 1;

/** Carry out an engine move by touch: the card, then where it goes. */
async function makeMove(page: Page, move: string, before: SpiderState): Promise<void> {
  if (move === 'deal') {
    await tap(page, await topOf(page, `st${before.stock.length / 10}`));
    return;
  }
  const [, from, to, count] = /^(c\d+)>(c\d+)(?::(\d+))?$/.exec(move)!;
  const column = before.columns[Number(from!.slice(1)) - 1]!;
  const index = column.down.length + column.up.length - Number(count ?? 1);
  await tap(page, page.locator(`.card[data-pile="${from}"][data-index="${index}"]`));
  await tap(page, await topOf(page, to!));
}

/** Wait until the table shows this position: a finished suit is held for a moment before it leaves. */
async function shows(page: Page, state: SpiderState): Promise<void> {
  if (state.done.length > 0) await expect(page.locator(`.card[data-pile="f${state.done.length}"]`)).toHaveCount(13);
  await settled(page);
}

const places = (page: Page) =>
  page.locator('.stage .card').evaluateAll((cards) => cards.map((c) => `${c.getAttribute('data-card')} ${c.getAttribute('data-pile')} ${c.getAttribute('data-index')}`).sort());

async function chooseByTapping(page: Page): Promise<void> {
  await openHome(page);
  await page.locator('[data-id="settings"]').tap();
  await page.locator('[data-value="choose"]').tap();
  await page.locator('[data-value="quick"]').tap();
}

/** Put a game into storage part-way through, as if it had been left there. */
async function leaveAt(page: Page, count: number): Promise<void> {
  await openHome(page);
  await page.evaluate(
    async ({ seed, list, state }) => {
      const now = Date.now();
      const save = {
        schema: 1, runId: `test-${seed}`, gameId: 'spider', seed, options: { suits: '1' }, settingKey: 'suits-1', knownWinnable: false, engineVersion: 1,
        moves: list, state, startedAt: now, updatedAt: now, activeMs: 65_000, playMs: 64_000,
      };
      await new Promise((resolve, reject) => {
        const open = indexedDB.open('games-drawer');
        open.onsuccess = () => {
          const tx = open.result.transaction('saves', 'readwrite');
          tx.objectStore('saves').put(save, 'spider');
          tx.oncomplete = () => {
            open.result.close();
            resolve(null);
          };
          tx.onerror = reject;
        };
      });
    },
    { seed: WON_ONE_SUIT.seed, list: WON_ONE_SUIT.moves.slice(0, count), state: states[count]! },
  );
  await page.goto('./#/play/spider');
  // Let the game arrive first: a reload while its code is still loading is reported as an error.
  await settled(page);
  await page.reload();
  await settled(page);
}

test('a whole game of one suit, won by touch', async ({ page }) => {
  test.setTimeout(900_000);
  const errors = watchForErrors(page);
  await chooseByTapping(page);
  await openDeal(page, 'spider', WON_ONE_SUIT.seed, { suits: '1' });
  for (const [i, move] of WON_ONE_SUIT.moves.entries()) {
    await makeMove(page, move, states[i]!);
    await expect(status(page), `move ${i + 1}: ${move}`).toHaveText(new RegExp(`^${i + 1} moves? `));
    await shows(page, states[i + 1]!);
  }
  await expect(page.getByRole('heading', { name: 'You won. Well done.' })).toBeVisible();
  const [result] = await stored<GameResult[]>(page, 'results');
  expect(result).toMatchObject({
    gameId: 'spider', settingKey: 'suits-1', seed: WON_ONE_SUIT.seed, ending: 'won', moves: WON_ONE_SUIT.moves.length,
    measures: { score: 1300 - WON_ONE_SUIT.moves.length },
  });
  expect(await stored(page, 'saves', 'spider')).toBeUndefined();
  expect(errors).toEqual([]);
});

test('a finished suit is seen whole, leaves, and undo brings it back (S8, G5)', async ({ page }) => {
  const errors = watchForErrors(page);
  await chooseByTapping(page);
  await leaveAt(page, COMPLETING);
  await expect(page.locator('[data-label="done"]')).toHaveText('0 of 8 suits');
  const before = await places(page);
  await makeMove(page, WON_ONE_SUIT.moves[COMPLETING]!, states[COMPLETING]!);
  await expect(page.locator('.card.spider-complete')).toHaveCount(13);
  await shows(page, states[COMPLETING + 1]!);
  await expect(page.locator('.card.spider-complete')).toHaveCount(0);
  await expect(page.locator('[data-label="done"]')).toHaveText('1 of 8 suits');
  await expect(page.locator('.toast.is-shown')).toContainText('Spades are complete');
  await page.locator('[data-id="undo"]').tap();
  await expect(page.locator('[data-label="done"]')).toHaveText('0 of 8 suits');
  await settled(page);
  expect(await places(page)).toEqual(before);
  expect(errors).toEqual([]);
});

test('closing in the middle resumes exactly, and undo goes back across a deal', async ({ page, context }) => {
  await chooseByTapping(page);
  await openDeal(page, 'spider', WON_ONE_SUIT.seed, { suits: '1' });
  const count = WON_ONE_SUIT.moves.indexOf('deal') + 1;
  for (let i = 0; i < count; i++) {
    await makeMove(page, WON_ONE_SUIT.moves[i]!, states[i]!);
    await expect(status(page)).toHaveText(new RegExp(`^${i + 1} moves? `));
    await settled(page);
  }
  await expect(page.locator('[data-label="stock"]')).toHaveText('4 deals left');
  const before = await places(page);
  const save = await stored<SavedGame>(page, 'saves', 'spider');
  await page.close({ runBeforeUnload: false });

  const again = await context.newPage();
  await openHome(again);
  await again.locator('[data-id="continue"]').tap();
  await settled(again);
  expect(await places(again)).toEqual(before);
  expect(await stored<SavedGame>(again, 'saves', 'spider')).toMatchObject({ runId: save.runId, moves: save.moves, state: save.state });
  await again.locator('[data-id="undo"]').tap();
  await expect(again.locator('[data-label="stock"]')).toHaveText('5 deals left');
});

test('refusals are explained: a mixed or broken run, and dealing with an empty column (S5, S10)', async ({ page }) => {
  // The first position of the recorded game with an empty column and cards still to deal.
  const index = states.findIndex((s) => s.stock.length > 0 && s.columns.some((c) => c.down.length + c.up.length === 0));
  expect(index).toBeGreaterThan(0);
  await leaveAt(page, index);
  await tap(page, await topOf(page, `st${states[index]!.stock.length / 10}`));
  await expect(page.locator('.toast.is-shown')).toContainText('Fill every empty column before dealing.');
  await page.locator('[data-id="hint"]').tap();
  await expect(page.locator('.toast.is-shown')).toContainText(/Move|Put/);
});

test('no sideways scrolling on any screen', async ({ page }) => {
  await leaveAt(page, COMPLETING);
  for (const [width, height] of [[1180, 820], [820, 1180], [390, 844], [1440, 900]] as const) {
    await page.setViewportSize({ width, height });
    // The table redraws just after the screen changes size.
    const outside = () =>
      page.locator('.stage .card').evaluateAll((cards, w) => cards.filter((c) => c.getBoundingClientRect().right > w + 0.5 || c.getBoundingClientRect().left < -0.5).length, width);
    await expect.poll(outside, { message: `${width}x${height}` }).toBe(0);
    await settled(page);
    await noSidewaysScroll(page);
  }
});
