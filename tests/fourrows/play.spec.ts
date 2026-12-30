// Four Rows in a real WebKit, by touch.
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { GameResult } from '../../src/contracts/result';
import { createRng } from '../../src/engine/rng';
import { decide } from '../../src/games/fourrows/engine/ai';
import { colourOptions, whiteOptions } from '../../src/games/fourrows/engine/fourrows';
import type { FourRowsState } from '../../src/games/fourrows/engine/fourrows';
import { viewFor } from '../../src/games/fourrows/engine/view';
import { bigEnough, open, openAt, ready, save, setSpeed, SIZES } from '../dice/browser';
import { noSidewaysScroll, stored, watchForErrors } from '../helpers/app';
import { playGame } from './matches';
import { dice, sheet, thrown } from './positions';

const cell = (page: Page, key: string) => page.locator(`.fr-sheet.is-mine [data-cell="${key}"]`);
const state = async (page: Page) => (await save<FourRowsState>(page, 'fourrows')).state;
const button = (page: Page, id: string) => page.locator(`.fr-actions [data-id="${id}"]`);

/** One of the player's turns to act, chosen as Medium would and carried out by touch. */
async function act(page: Page): Promise<void> {
  const before = await save<FourRowsState>(page, 'fourrows');
  const now = before.state;
  if (now.phase === 'throw') await button(page, 'throw').tap();
  else {
    const take = decide(viewFor(now, 'player'), 'medium', createRng(1));
    if (take) await cell(page, `${take.colour}-${take.number}`).tap();
    else await button(page, 'leave').tap();
    // Carry on, unless the moment has already passed.
    await button(page, 'carry-on').tap({ timeout: 2000 }).catch(() => undefined);
  }
  await expect.poll(async () => (await stored<{ moves: string[] } | undefined>(page, 'saves', 'fourrows'))?.moves.length ?? -1, { timeout: 30_000 }).not.toBe(before.moves.length);
  await ready(page, 'fourrows');
}

test('a whole game by touch, to a win or a loss, and the loser throws first next time (D3, R9)', async ({ page }) => {
  test.setTimeout(900_000);
  const errors = watchForErrors(page);
  await setSpeed(page, 'quick');
  await open(page, 'fourrows', 11, 'easy');
  for (let i = 0; i < 200 && (await page.locator('.dialog-end').count()) === 0; i++) await act(page);
  const [result] = await stored<GameResult[]>(page, 'results');
  expect(result).toMatchObject({ gameId: 'fourrows', settingKey: 'easy', seed: 11 });
  const { you, computer } = result!.highlights as { you: number; computer: number };
  expect(result!.ending).toBe(you >= computer ? 'won' : 'natural');
  expect(result!.measures.top).toBe(you);
  await expect(page.getByRole('heading', { name: you >= computer ? 'You won. Well done.' : 'Good game.' })).toBeVisible();
  await expect(page.locator('.dialog-end')).toContainText(`${you} to ${computer}`);

  await page.locator('[data-id="play-again"]').tap();
  await ready(page, 'fourrows');
  expect((await save<FourRowsState>(page, 'fourrows')).moves[0]).toBe(you >= computer ? 'first:computer' : 'first:player');
  expect(errors).toEqual([]);
});

test('one tap crosses off, with a moment to take it back; a number that can’t be taken says why (R2, R4)', async ({ page }) => {
  const errors = watchForErrors(page);
  await setSpeed(page, 'relaxed');
  await openAt(page, 'fourrows', thrown({ dice: dice([3, 3]), mine: sheet({ red: [5, 7] }) }), ['first:player', 'throw', 'o:pass']);
  await expect(page.locator('.fr-step')).toContainText('Your throw · Step 1');
  await expect(page.locator('.fr-white strong')).toHaveText('6');
  await expect(page.locator('.fr-sheet.is-mine .fr-cell.is-open')).toHaveCount(3);
  await cell(page, 'red-6').tap();
  await expect(page.locator('.toast.is-shown')).toContainText('has been passed');
  await cell(page, 'blue-9').tap();
  await expect(page.locator('.toast.is-shown')).toContainText('The white dice make 6, not 9.');

  await cell(page, 'blue-6').tap();
  await expect(cell(page, 'blue-6')).toHaveClass(/is-crossed/);
  await expect(page.locator('.fr-sheet.is-mine [data-row="blue"] .fr-score b')).toHaveText('1');
  await button(page, 'take-back').tap();
  await expect(cell(page, 'blue-6')).not.toHaveClass(/is-crossed/);
  expect((await state(page)).sheets.player.rows.blue).toEqual([]);

  await cell(page, 'green-6').tap();
  await button(page, 'carry-on').tap();
  await expect.poll(async () => (await state(page)).sheets.player.rows.green).toEqual([6]);
  expect(errors).toEqual([]);
});

test('saves between the two steps, shows which dice make each number, and Leave it can be a miss (R5, R6)', async ({ page }) => {
  const errors = watchForErrors(page);
  await setSpeed(page, 'normal');
  await openAt(page, 'fourrows', thrown({ dice: dice([2, 5], { red: 3, yellow: 1, green: 6, blue: 2 }) }), ['first:player', 'throw', 'o:pass']);
  await button(page, 'leave').tap();
  // Left alone, the moment passes by itself.
  await expect.poll(async () => (await state(page)).phase, { timeout: 30_000 }).toBe('colour');
  await page.reload();
  await ready(page, 'fourrows');
  await expect(page.locator('.fr-step')).toContainText('Step 2');
  await expect(page.locator('.fr-chip')).toHaveCount(8);
  await expect(page.locator('.fr-chip[data-sum="red-0"]')).toHaveAttribute('aria-label', 'White 2 and red 3 make 5');
  await expect(cell(page, 'red-5')).toHaveClass(/is-open/);
  await expect(button(page, 'leave')).toContainText('a miss');
  await button(page, 'leave').tap();
  await button(page, 'carry-on').tap();
  await expect.poll(async () => (await state(page)).sheets.player.misses).toBe(1);
  await expect(page.locator('.fr-said')).toContainText('A miss for you');
  expect(errors).toEqual([]);
});

test('a step with nothing to take passes by itself, and Hint gives a reason (R12, R13)', async ({ page }) => {
  const errors = watchForErrors(page);
  await openAt(page, 'fourrows', thrown({ dice: dice([1, 1]) }), ['first:player', 'throw', 'o:pass']);
  await page.locator('[data-id="hint"]').tap();
  await expect(page.locator('.fr-words')).toContainText('it gives up nothing');
  await expect(page.locator('.fr-cell.is-hint')).toHaveCount(1);

  const stuck = sheet({ red: [11], yellow: [11], green: [3], blue: [3] });
  await openHomeAgain(page);
  await openAt(page, 'fourrows', thrown({ dice: dice([3, 3]), mine: stuck, turn: 'computer' }), ['first:computer', 'throw', 'o:pass']);
  await expect.poll(async () => (await state(page)).events.some((e) => e.kind === 'pass' && e.stuck && e.seat === 'player'), { timeout: 30_000 }).toBe(true);
  expect(errors).toEqual([]);
});

/** Leave the table before a different position is put in its place. */
async function openHomeAgain(page: Page): Promise<void> {
  await page.locator('[data-id="home"]').tap();
  await expect(page.locator('[data-id="continue"]')).toBeVisible();
}

for (const [width, height] of SIZES) {
  test(`at ${width} by ${height} nothing scrolls sideways and everything can be tapped`, async ({ page }, info) => {
    test.skip(info.project.name !== 'landscape', 'sizes are set here');
    await page.setViewportSize({ width, height });
    const late = playGame(9, { player: 'medium', computer: 'medium' }, 'player', true);
    const at = late.states.findIndex(
      (s, i) => i > late.states.length * 0.6 && s.phase === 'colour' && s.turn === 'player' && colourOptions(s.sheets.player, s.closed, s.dice).length > 0 && whiteOptions(s.sheets.player, [], s.dice).length >= 0,
    );
    await openAt(page, 'fourrows', late.states[at]!, late.moves.slice(0, at));
    await noSidewaysScroll(page);
    await bigEnough(page, width);
    const spill = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('.game-root, .fr-sheet, .fr-row, .fr-middle')].filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.className),
    );
    expect(spill).toEqual([]);
    // No part lies over another.
    const overlaps = await page.evaluate(() => {
      const parts = [...document.querySelectorAll('.fr-sheet, .fr-middle > *, .fr-actions .btn')].map((e) => ({ name: e.className, box: e.getBoundingClientRect() }));
      return parts.flatMap((a, i) =>
        parts.slice(i + 1).flatMap((b) =>
          Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left) > 1 && Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top) > 1 && !(window.innerWidth < 561 && b.name.includes('btn'))
            ? [`${a.name} / ${b.name}`]
            : [],
        ),
      );
    });
    expect(overlaps).toEqual([]);
    // On an iPad or a desktop the whole table is in view at once.
    if (width >= 700) expect(await page.locator('.game-root').evaluate((e) => e.scrollHeight - e.clientHeight)).toBeLessThanOrEqual(1);
  });
}
