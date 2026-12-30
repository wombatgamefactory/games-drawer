// Sudoku in a real WebKit, by touch, in both orientations (the two projects in playwright.config.ts).
import { expect, test } from '@playwright/test';
import type { GameResult, SavedGame } from '../../src/contracts/result';
import { noSidewaysScroll, openHome, stored, watchForErrors } from '../helpers/app';
import { cell, number, openPuzzle, picture, puzzle, ready, say, tool } from './browser';

test('a whole puzzle solved by touch, both ways of entering, and it appears in history and rewards', async ({ page }) => {
  test.setTimeout(600_000);
  const errors = watchForErrors(page);
  const game = await openPuzzle(page, 11);
  // The first half by square then number.
  const half = game.empty.slice(0, Math.floor(game.empty.length / 2));
  for (const name of half) {
    await cell(page, name).tap();
    await number(page, game.answerAt(name)).tap();
    await expect(cell(page, name)).toHaveText(String(game.answerAt(name)));
  }
  // The rest by number then squares. Let go of the chosen square first.
  await cell(page, half.at(-1)!).tap();
  const rest = game.empty.slice(half.length);
  for (let digit = 1; digit <= 9; digit++) {
    const names = rest.filter((name) => game.answerAt(name) === digit);
    if (!names.length) continue;
    // Start from nothing chosen and nothing held.
    const held = await page.locator('.sudoku-number.is-held').count();
    if (held) await page.locator('.sudoku-number.is-held').tap();
    const chosen = page.locator('.sudoku-cell.is-chosen');
    if (await chosen.count()) await chosen.tap();
    await number(page, digit).tap();
    await expect(number(page, digit)).toHaveAttribute('aria-pressed', 'true');
    for (const name of names) {
      await cell(page, name).tap();
      await expect(cell(page, name)).toHaveText(String(digit));
    }
  }
  await expect(page.getByRole('heading', { name: 'You won. Well done.' })).toBeVisible();
  await expect(page.getByText('Gentle puzzle solved')).toBeVisible();
  const [result] = await stored<GameResult[]>(page, 'results');
  expect(result).toMatchObject({ gameId: 'sudoku', settingKey: 'gentle', seed: 11, ending: 'won', moves: game.empty.length });
  expect(result!.measures.seconds).toBeGreaterThan(0);
  expect(await stored(page, 'saves', 'sudoku')).toBeUndefined();
  // Rewards took it: the deal is paid for, and the panel counted pieces.
  expect(await stored<{ paidDeals: string[] }>(page, 'rewards', 'state')).toMatchObject({ paidDeals: ['sudoku|gentle|11'] });
  await expect(page.locator('.end-reward')).not.toBeEmpty();

  await page.locator('[data-id="choose-game"]').tap();
  await page.goto('./#/history');
  const card = page.locator('.history-game[data-game="sudoku"]');
  await expect(card).toBeVisible();
  await expect(card).toContainText('Gentle');
  await expect(card).toContainText('Shortest time');
  expect(errors).toEqual([]);
});

test('notes, level and a marked mistake are all there after closing and opening again', async ({ page }) => {
  const errors = watchForErrors(page);
  await openHome(page);
  await page.locator('.tile', { hasText: 'Sudoku' }).tap();
  // Gentle unless another is chosen.
  await expect(page.locator('[data-value="gentle"]')).toHaveAttribute('aria-checked', 'true');
  await page.locator('[data-value="medium"]').tap();
  await page.locator('[data-id="play"]').tap();
  await ready(page);
  const root = page.locator('.sudoku');
  const state = (await stored<SavedGame>(page, 'saves', 'sudoku'))!;
  expect(state.settingKey).toBe('medium');
  const game = puzzle(Number(await root.getAttribute('data-puzzle')), 'medium');
  const [a, b, c] = game.empty as [string, string, string];

  await tool(page, 'fill').tap();
  await expect(cell(page, a).locator('.sudoku-notes')).toBeVisible();
  const wrong = (game.answerAt(b) % 9) + 1;
  await cell(page, b).tap();
  await number(page, wrong).tap();
  await expect(cell(page, b)).toHaveClass(/is-wrong/);
  await expect(say(page)).toContainText('doesn’t belong there');
  // A note taken out, then notes switched back off.
  await tool(page, 'notes').tap();
  await expect(tool(page, 'notes')).toContainText('Notes on');
  await cell(page, c).tap();
  const notes = await cell(page, c).textContent();
  await number(page, Number(notes![0])).tap();
  await expect(cell(page, c)).toHaveText(notes!.slice(1));
  const beforeUndo = await picture(page);
  await number(page, Number(notes![0])).tap();
  await expect(cell(page, c)).toHaveText(notes!);
  await tool(page, 'undo').tap();
  await expect(cell(page, c)).toHaveText(notes!.slice(1));
  expect(await picture(page)).toEqual(beforeUndo);

  const before = await picture(page);
  await page.reload();
  await ready(page);
  expect(await picture(page)).toEqual(before);
  await expect(tool(page, 'notes')).toContainText('Notes on');
  await expect(page.locator('.game-status')).toHaveText('Medium puzzle');
  await expect(cell(page, b)).toHaveClass(/is-wrong/);
  // Undo still reaches all the way back, and rubbing out a mistake leaves the neighbours' notes alone.
  await tool(page, 'undo').tap();
  await tool(page, 'undo').tap();
  await expect(cell(page, b)).not.toHaveClass(/is-wrong/);
  await tool(page, 'undo').tap();
  await expect(page.locator('.sudoku-notes')).toHaveCount(0);
  await expect(tool(page, 'undo')).toBeDisabled();
  expect(errors).toEqual([]);
});

test('a hint speaks first and fills in only on the second press; a mistake comes first', async ({ page }) => {
  const errors = watchForErrors(page);
  const game = await openPuzzle(page, 3);
  const entered = page.locator('.sudoku-cell.is-entered');
  await tool(page, 'hint').tap();
  await expect(say(page)).toHaveClass(/is-hint/);
  await expect(page.locator('.sudoku-cell.is-focus')).toHaveCount(1);
  await expect(entered).toHaveCount(0);
  await expect(tool(page, 'hint')).toContainText('Fill it in');
  await tool(page, 'hint').tap();
  await expect(entered).toHaveCount(1);
  await expect(tool(page, 'hint')).toContainText('Hint');

  const [name] = game.empty.filter((n) => n !== game.empty[0]).slice(-1) as [string];
  await cell(page, name).tap();
  await number(page, (game.answerAt(name) % 9) + 1).tap();
  await expect(cell(page, name)).toHaveClass(/is-wrong/);
  await tool(page, 'hint').tap();
  await expect(say(page)).toContainText('First, a mistake');
  await expect(cell(page, name)).toHaveClass(/is-focus/);
  await tool(page, 'hint').tap();
  await expect(cell(page, name)).toHaveText('');
  expect(errors).toEqual([]);
});

test('with mistake checking off only clashes are marked', async ({ page }) => {
  const game = await openPuzzle(page, 5);
  await tool(page, 'menu').tap();
  await tool(page, 'game-options').tap();
  await page.locator('.dialog [data-value="off"]').tap();
  await tool(page, 'done').tap();
  // A wrong number that nothing in sight contradicts yet.
  const at = (n: string) => 'abcdefghi'.indexOf(n[0]!) * 9 + Number(n[1]) - 1;
  const seenBy = (n: string) =>
    [...game.givens].flatMap((v, i) => {
      const a = at(n);
      const same = Math.floor(i / 9) === Math.floor(a / 9) || i % 9 === a % 9 || (Math.floor(i / 27) === Math.floor(a / 27) && Math.floor((i % 9) / 3) === Math.floor((a % 9) / 3));
      return same && v !== '0' ? [Number(v)] : [];
    });
  const spot = game.empty.map((n) => ({ n, d: [1, 2, 3, 4, 5, 6, 7, 8, 9].find((d) => d !== game.answerAt(n) && !seenBy(n).includes(d)) })).find((s) => s.d)!;
  await cell(page, spot.n).tap();
  await number(page, spot.d!).tap();
  await expect(cell(page, spot.n)).toHaveText(String(spot.d));
  await expect(page.locator('.is-wrong, .is-clash')).toHaveCount(0);
  await tool(page, 'erase').tap();
  await number(page, seenBy(spot.n)[0]!).tap();
  await expect(cell(page, spot.n)).toHaveClass(/is-clash/);
  await expect(page.locator('.is-clash')).toHaveCount(2);
});

test('start this puzzle again, and a new game asks for a level', async ({ page }) => {
  const game = await openPuzzle(page, 8);
  await cell(page, game.empty[0]!).tap();
  await number(page, game.answerAt(game.empty[0]!)).tap();
  await tool(page, 'menu').tap();
  await tool(page, 'restart').tap();
  await page.locator('.dialog [data-id="restart"]').tap();
  await expect(page.locator('.sudoku-cell.is-entered')).toHaveCount(0);
  await expect(page.locator('.sudoku')).toHaveAttribute('data-puzzle', '8');
  await cell(page, game.empty[0]!).tap();
  await number(page, game.answerAt(game.empty[0]!)).tap();
  await tool(page, 'new-game').tap();
  await page.locator('.dialog [data-value="hard"]').tap();
  await page.locator('.dialog [data-id="new"]').tap();
  await expect(page.locator('.game-status')).toHaveText('Hard puzzle');
});

for (const [width, height] of [[1180, 820], [820, 1180], [390, 844], [1440, 900]] as const) {
  test(`everything fits at ${width}x${height}`, async ({ page }, info) => {
    test.skip(info.project.name !== 'landscape', 'the sizes are set here');
    await page.setViewportSize({ width, height });
    await openPuzzle(page, 2, 'hard');
    await tool(page, 'hint').tap();
    await noSidewaysScroll(page);
    const boxes = await page.locator('.sudoku-board, .sudoku-number, .sudoku-tools .btn, .sudoku-say').evaluateAll((all) =>
      all.map((e) => {
        const r = e.getBoundingClientRect();
        return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
      }),
    );
    for (const box of boxes) {
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(box.top).toBeGreaterThanOrEqual(0);
      expect(box.right).toBeLessThanOrEqual(width + 0.5);
      expect(box.bottom).toBeLessThanOrEqual(height + 0.5);
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
    }
    // The hint's words are all in view.
    expect(await say(page).evaluate((e) => e.scrollHeight - e.clientHeight)).toBeLessThanOrEqual(1);
  });
}
