// Pictures to look at, not checks. Set GD_SHOTS to a folder to take them.
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { advise } from '../../src/games/sudoku/engine/hint';
import { sudokuEngine } from '../../src/games/sudoku/engine/sudoku';
import type { SudokuState } from '../../src/games/sudoku/engine/sudoku';
import { putGuideAway, stored } from '../helpers/app';
import { cell, number, openPuzzle, ready, say, tool } from './browser';
import type { SavedGame } from '../../src/contracts/result';

const folder = process.env.GD_SHOTS;
const SIZES = [[1180, 820], [820, 1180], [390, 844]] as const;

test.skip(!folder, 'only when pictures are wanted');

/** Put a position into the saved game and open it. */
async function leaveAs(page: Page, state: SudokuState, moves: string[]): Promise<void> {
  const save = (await stored<SavedGame>(page, 'saves', 'sudoku'))!;
  await page.goto('./#/');
  await page.evaluate(
    (item) =>
      new Promise((resolve) => {
        const open = indexedDB.open('games-drawer');
        open.onsuccess = () => {
          const tx = open.result.transaction('saves', 'readwrite');
          tx.objectStore('saves').put(item, 'sudoku');
          tx.oncomplete = () => resolve(open.result.close());
        };
      }),
    { ...save, state, moves },
  );
  await page.goto('./#/play/sudoku');
  await ready(page);
  await putGuideAway(page);
}

for (const [width, height] of SIZES) {
  test(`pictures at ${width}x${height}`, async ({ page }, info) => {
    test.skip(info.project.name !== 'landscape', 'the sizes are set here');
    test.setTimeout(600_000);
    await page.setViewportSize({ width, height });
    const shot = (name: string) => page.screenshot({ path: `${folder}/${width}x${height}-${name}.png` });
    const game = await openPuzzle(page, 4, 'medium');
    await shot('1-new');

    // The middle of a game, by following hints, then notes and a chosen square.
    let state = sudokuEngine.create(4, { level: 'medium' });
    const moves = [`puzzle:4`];
    const make = (move: string) => {
      const applied = sudokuEngine.apply(state, move);
      if (!applied.ok) throw new Error(applied.reason);
      state = applied.state;
      moves.push(move);
    };
    for (let i = 0; i < 22; i++) make(advise(state)!.move);
    make('fill');
    await leaveAs(page, state, moves);
    const filled = [...state.cells].findIndex((v, i) => v !== '0' && i > 30);
    const chosen = `${'abcdefghi'[Math.floor(filled / 9)]}${(filled % 9) + 1}`;
    await cell(page, chosen).tap();
    await shot('2-middle');
    await tool(page, 'notes').tap();
    await number(page, 7).tap();
    await cell(page, chosen).tap();
    await number(page, 7).tap();
    await shot('2b-noting');
    await tool(page, 'notes').tap();

    // A hint: a simple one, and one that rules numbers out.
    await tool(page, 'hint').tap();
    await expect(say(page)).toHaveClass(/is-hint/);
    await shot('3-hint');
    // The first step of this puzzle that rules numbers out rather than filling one in.
    let early = sudokuEngine.create(4, { level: 'medium' });
    const earlyMoves = ['puzzle:4'];
    while (advise(early)!.kind !== 'rule') {
      const applied = sudokuEngine.apply(early, advise(early)!.move);
      if (!applied.ok) throw new Error(applied.reason);
      earlyMoves.push(advise(early)!.move);
      early = applied.state;
    }
    await leaveAs(page, early, earlyMoves);
    await tool(page, 'hint').tap();
    await shot('3b-hint-rule');
    await tool(page, 'hint').tap();
    await shot('3c-ruled-out');

    // A mistake, marked.
    await leaveAs(page, state, moves);
    const empty = game.empty.find((n) => state.cells['abcdefghi'.indexOf(n[0]!) * 9 + Number(n[1]) - 1] === '0')!;
    await cell(page, empty).tap();
    await number(page, (game.answerAt(empty) % 9) + 1).tap();
    await expect(cell(page, empty)).toHaveClass(/is-wrong/);
    await shot('4-mistake');
    await tool(page, 'hint').tap();
    await shot('4b-mistake-hint');
    await tool(page, 'hint').tap();

    // All but one, then the finish.
    let next = advise(state);
    const rest: string[] = [];
    while (next) {
      rest.push(next.move);
      const applied = sudokuEngine.apply(state, next.move);
      if (!applied.ok) throw new Error(applied.reason);
      if (sudokuEngine.outcome(applied.state)) break;
      state = applied.state;
      moves.push(next.move);
      next = advise(state);
    }
    await leaveAs(page, state, moves);
    await tool(page, 'hint').tap();
    await tool(page, 'hint').tap();
    await expect(page.locator('.sudoku-board.is-solved')).toBeVisible();
    await shot('5-solved-board');
    await expect(page.getByRole('heading', { name: 'You won. Well done.' })).toBeVisible();
    // Wait for the pieces to have settled.
    await page.waitForFunction(() => document.querySelector('.dialog-end')!.getAnimations({ subtree: true }).every((a) => a.playState !== 'running'));
    await shot('5b-finish');

    // The commonest hint of all, with the numbers that are its reason circled.
    await page.locator('[data-id="choose-game"]').tap();
    await page.goto('./#/play/sudoku?seed=6&level=gentle');
    await ready(page);
    await tool(page, 'hint').tap();
    await shot('6-gentle-hint');
  });
}
