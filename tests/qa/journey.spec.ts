// The whole app, as a player uses it: each of the ten games started, left, killed, resumed, won and lost,
// with what it leaves behind: pieces, statistics, records. Each game's own tests play it properly; here
// the point is that all ten fit the app the same way.
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { GameResult, SavedGame } from '../../src/contracts/result';
import { noSidewaysScroll, openHome, putGuideAway, stored, watchForErrors } from '../helpers/app';
import { arrived, JOURNEYS, openAt } from './positions';

interface Paid {
  paidDeals: string[];
  album: unknown[];
  current: { count: number } | null;
}

/** Pieces uncovered altogether. */
const uncovered = async (page: Page): Promise<number> => {
  const state = await stored<Paid | undefined>(page, 'rewards', 'state');
  return state ? state.album.length * 24 + (state.current?.count ?? 0) : 0;
};

async function endPanel(page: Page, heading: string): Promise<void> {
  await expect(page.getByRole('heading', { name: heading })).toBeVisible({ timeout: 60_000 });
  const panel = page.locator('.dialog-end');
  await expect(panel.locator('[data-id="play-again"]')).toHaveText('Play again');
  await expect(panel.locator('[data-id="choose-game"]')).toHaveText('Choose a game');
  await expect(panel.locator('[data-id="report"]')).toHaveText('Something went wrong?');
}

/** A picture finished along the way has a screen of its own to close, which may open before or after the tap. */
async function chooseGame(page: Page): Promise<void> {
  await expect(async () => {
    const carryOn = page.locator('[data-id="carry-on"]:visible');
    const choose = page.locator('[data-id="choose-game"]:visible');
    if (await carryOn.count()) await carryOn.first().tap({ timeout: 2000 });
    else if (await choose.count()) await choose.tap({ timeout: 2000 });
    await expect(page.getByRole('heading', { name: 'The Games Drawer' })).toBeVisible({ timeout: 1000 });
    await expect(page.locator('.shade')).toHaveCount(0, { timeout: 1000 });
  }).toPass();
}

for (const game of JOURNEYS) {
  test(`${game.name}: started, left, killed, resumed, won and lost`, async ({ page: first, context }) => {
    let errors = watchForErrors(first);
    let page = first;

    // Started, the way a player starts it.
    await openHome(page);
    await page.locator(`[data-game="${game.id}"]`).tap();
    await page.locator('[data-id="play"]').tap();
    await arrived(page, game.id);
    const movesAtStart = (await stored<SavedGame>(page, 'saves', game.id)).moves.length;
    await game.firstMove(page);
    await expect.poll(async () => (await stored<SavedGame>(page, 'saves', game.id)).moves.length).toBeGreaterThan(movesAtStart);
    await arrived(page, game.id);

    // Left.
    await page.locator('[data-id="home"]').tap();
    const carryOn = page.locator('[data-id="continue"]');
    await expect(carryOn).toContainText(`Carry on with ${game.name}`);
    await expect(carryOn).toContainText('just as you left it', { ignoreCase: true });
    if (['cribbage', 'euchre', 'sudoku', 'videopoker', 'yacht', 'fourrows'].includes(game.id)) await expect(carryOn).not.toContainText('move');
    await expect(page.locator(`[data-game="${game.id}"] .tile-flag`)).toHaveText('In progress');
    const left = await stored<SavedGame>(page, 'saves', game.id);
    expect(errors).toEqual([]);

    // Killed: the page goes without a word, and a new one opens.
    await page.close();
    page = await context.newPage();
    errors = watchForErrors(page);
    await openHome(page);
    await page.locator('[data-id="continue"]').tap();
    await arrived(page, game.id);
    const back = await stored<SavedGame>(page, 'saves', game.id);
    expect(back.runId).toBe(left.runId);
    expect(back.moves.slice(0, left.moves.length)).toEqual(left.moves);
    await noSidewaysScroll(page);

    // Won.
    const win = game.win();
    await openAt(page, game.id, win);
    const before = await uncovered(page);
    await win.finish(page);
    await endPanel(page, 'You won. Well done.');
    let results = await stored<GameResult[]>(page, 'results');
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({ gameId: game.id, ending: 'won', settingKey: win.settingKey, award: 'recorded' });
    expect(await stored(page, 'saves', game.id)).toBeUndefined();
    const afterWin = await uncovered(page);
    expect(afterWin).toBeGreaterThan(before);
    await chooseGame(page);
    await expect(page.locator('[data-id="continue"]')).toHaveCount(0);

    // Lost.
    const loss = game.loss?.();
    if (loss) {
      await openAt(page, game.id, loss, `journey-${game.id}-lost`);
      await loss.finish(page);
      await endPanel(page, 'Good game.');
      results = await stored<GameResult[]>(page, 'results');
      expect(results.map((r) => r.ending).sort()).toEqual(['natural', 'won']);
      expect(await stored(page, 'saves', game.id)).toBeUndefined();
      expect(await uncovered(page)).toBeGreaterThanOrEqual(afterWin);
      await chooseGame(page);
    }

    // Statistics and records.
    await page.goto('./#/history');
    await putGuideAway(page);
    const card = page.locator(`.history-game[data-game="${game.id}"]`);
    await expect(card).toBeVisible();
    // Played, won and lost, added up over the settings played (a draw-3 loss is kept apart from a draw-1 win).
    const sum = (column: number) =>
      card.locator('.history-setting').evaluateAll((rows, n) => rows.reduce((total, row) => total + Number(row.querySelectorAll('dd')[n]!.textContent), 0), column);
    await expect.poll(() => sum(0)).toBe(loss ? 2 : 1);
    expect(await sum(1)).toBe(1);
    expect(await sum(2)).toBe(loss ? 1 : 0);
    await expect(card.locator('.history-bests').first()).not.toBeEmpty();
    await expect(page.locator('.history-row')).toHaveCount(results.length);
    if (['sudoku', 'videopoker', 'cribbage', 'euchre', 'yacht', 'fourrows'].includes(game.id)) {
      await expect(page.locator('.history-recent')).not.toContainText('move');
    }
    await noSidewaysScroll(page);
    expect(errors).toEqual([]);
  });
}
