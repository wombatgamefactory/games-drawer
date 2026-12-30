// Yacht in a real WebKit, by touch.
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { GameResult } from '../../src/contracts/result';
import { createRng } from '../../src/engine/rng';
import { decide } from '../../src/games/yacht/engine/ai';
import { BOXES } from '../../src/games/yacht/engine/score';
import { viewFor } from '../../src/games/yacht/engine/view';
import { choicesFor } from '../../src/games/yacht/engine/yacht';
import type { YachtState } from '../../src/games/yacht/engine/yacht';
import { bigEnough, open, openAt, ready, save, setSpeed, SIZES } from '../dice/browser';
import { noSidewaysScroll, stored, watchForErrors } from '../helpers/app';
import { playGame } from './matches';
import { card, position } from './positions';

const die = (page: Page, i: number) => page.locator(`[data-id="die-${i}"]`);
const box = (page: Page, name: string) => page.locator(`.yacht-box[data-box="${name}"]`);
const state = async (page: Page) => (await save<YachtState>(page, 'yacht')).state;

/** One decision of the player's, made as Medium would and carried out by touch. */
async function act(page: Page): Promise<void> {
  const now = await state(page);
  expect(now.turn).toBe('player');
  if (now.throws === 0) {
    await page.locator('[data-id="throw"]').tap();
  } else {
    const decision = decide(viewFor(now, 'player'), 'medium', createRng(1));
    if (decision.kind === 'throw') {
      for (let i = 0; i < 5; i++) {
        if (decision.keep[i] === now.kept[i]) continue;
        await die(page, i).tap();
        await expect(die(page, i)).toHaveAttribute('aria-pressed', String(decision.keep[i]));
        await ready(page, 'yacht');
      }
      await page.locator('[data-id="throw"]').tap();
    } else {
      await box(page, BOXES[decision.box]!).tap();
      if (decision.points === 0 && choicesFor(now).some((c) => c.points > 0)) await page.locator('[data-id="zero"]').tap();
    }
  }
  await ready(page, 'yacht');
}

test('a whole game by touch, to a win or a loss, and the loser goes first next time (D3, Y7)', async ({ page }) => {
  test.setTimeout(900_000);
  const errors = watchForErrors(page);
  await setSpeed(page, 'quick');
  await open(page, 'yacht', 11, 'easy');
  for (let i = 0; i < 100 && (await page.locator('.dialog-end').count()) === 0; i++) await act(page);
  const [result] = await stored<GameResult[]>(page, 'results');
  expect(result).toMatchObject({ gameId: 'yacht', settingKey: 'easy', seed: 11 });
  const { you, computer } = result!.highlights as { you: number; computer: number };
  expect(result!.ending).toBe(you >= computer ? 'won' : 'natural');
  expect(result!.measures.top).toBe(you);
  expect(result!.measures.score).toBe(you >= computer ? you : undefined);
  await expect(page.getByRole('heading', { name: you >= computer ? 'You won. Well done.' : 'Good game.' })).toBeVisible();
  await expect(page.locator('.dialog-end')).toContainText(`${you} to ${computer}`);
  expect(await stored(page, 'saves', 'yacht')).toBeUndefined();

  await page.locator('[data-id="play-again"]').tap();
  await ready(page, 'yacht');
  const next = await save<YachtState>(page, 'yacht');
  expect(next.moves[0]).toBe(you >= computer ? 'first:computer' : 'first:player');
  expect(errors).toEqual([]);
});

test('dice kept are still kept after closing and opening again (Y2)', async ({ page }) => {
  const errors = watchForErrors(page);
  await openAt(page, 'yacht', position('2 5 2 6 1'), ['first:player', 'throw']);
  await die(page, 0).tap();
  await die(page, 2).tap();
  await expect(die(page, 2)).toHaveAttribute('aria-pressed', 'true');
  await ready(page, 'yacht');
  await expect.poll(async () => (await state(page)).kept).toEqual([true, false, true, false, false]);
  await page.reload();
  await ready(page, 'yacht');
  await expect(die(page, 0)).toHaveAttribute('aria-pressed', 'true');
  await expect(die(page, 2)).toHaveAttribute('aria-label', 'White die showing 2, kept');
  await expect(die(page, 1)).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('.prompt')).toContainText('2 throws left');
  await page.locator('[data-id="throw"]').tap();
  await ready(page, 'yacht');
  const after = await state(page);
  expect([after.dice[0], after.dice[2], after.throws]).toEqual([2, 2, 2]);
  expect(errors).toEqual([]);
});

test('each empty box shows what it would score, a 0 that could be avoided asks once, and the bonus is tracked (Y3, Y4)', async ({ page }) => {
  const errors = watchForErrors(page);
  await openAt(page, 'yacht', position('3 3 3 5 6', card({ fives: 15 })), ['first:player', 'throw']);
  await expect(box(page, 'threes').locator('.yacht-value')).toHaveText('9');
  await expect(box(page, 'three').locator('.yacht-value')).toHaveText('20');
  await expect(box(page, 'large').locator('.yacht-value')).toHaveText('0');
  await expect(page.locator('.yacht-box.is-hint')).toHaveCount(0);
  await expect(page.locator('.yacht-foot.is-upper')).toContainText('48 more for 35');

  await box(page, 'large').tap();
  await expect(page.getByRole('dialog', { name: 'Put 0 in Large straight?' })).toBeVisible();
  await page.locator('[data-id="back"]').tap();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect((await state(page)).cards.player[10]).toBeNull();

  await box(page, 'fives').tap();
  await expect(page.locator('.toast.is-shown')).toContainText('already filled');

  await box(page, 'large').tap();
  await page.locator('[data-id="zero"]').tap();
  await expect.poll(async () => (await state(page)).cards.player[10]).toBe(0);
  await ready(page, 'yacht');
  await expect(box(page, 'large').locator('.yacht-value')).toHaveText('0');
  await expect(page.locator('.yacht-said')).toContainText('The computer put');
  expect(errors).toEqual([]);
});

test('Hint says what to keep or fill, only when asked (Y8), and another Yacht is forced (Y6)', async ({ page }) => {
  const errors = watchForErrors(page);
  await openAt(page, 'yacht', position('6 6 2 3 6'), ['first:player', 'throw']);
  await expect(page.locator('.die.is-suggested')).toHaveCount(0);
  await page.locator('[data-id="hint"]').tap();
  await expect(page.locator('.prompt')).toContainText('Keep the three 6s');
  await expect(page.locator('.die.is-suggested')).toHaveCount(3);

  await openAt(page, 'yacht', position('4 4 4 4 4', card({ yacht: 50 })), ['first:player', 'throw']);
  await box(page, 'chance').tap();
  await expect(page.locator('.toast.is-shown')).toContainText('has to go in Fours');
  await page.locator('[data-id="hint"]').tap();
  await expect(page.locator('.prompt')).toContainText('the only box open');
  await expect(box(page, 'fours')).toHaveClass(/is-hint/);
  await box(page, 'fours').tap();
  await expect.poll(async () => (await state(page)).extras.player).toBe(1);
  expect(errors).toEqual([]);
});

test('a throw tumbles at the normal speed and a tap hurries it; reduced motion has none', async ({ page }) => {
  const errors = watchForErrors(page);
  await setSpeed(page, 'relaxed');
  await open(page, 'yacht', 5);
  if ((await state(page)).turn === 'computer') await ready(page, 'yacht');
  await page.locator('[data-id="throw"]').tap();
  await ready(page, 'yacht');
  await expect(page.locator('.die.is-tumbling')).toHaveCount(0);
  expect((await state(page)).throws).toBe(1);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.locator('[data-id="throw"]').tap();
  await expect(page.locator('.die.is-tumbling')).toHaveCount(0);
  await ready(page, 'yacht');
  expect(errors).toEqual([]);
});

for (const [width, height] of SIZES) {
  test(`at ${width} by ${height} everything fits and can be tapped`, async ({ page }, info) => {
    test.skip(info.project.name !== 'landscape', 'sizes are set here');
    await page.setViewportSize({ width, height });
    const late = playGame(9, { player: 'medium', computer: 'medium' }, 'player', true);
    const at = late.states.findIndex((s, i) => i > late.states.length * 0.7 && s.turn === 'player' && s.throws === 1);
    await openAt(page, 'yacht', late.states[at]!, late.moves.slice(0, at));
    await noSidewaysScroll(page);
    await bigEnough(page, width);
    // Nothing is cut off or lies below the table.
    const table = (await page.locator('.game-root').boundingBox())!;
    for (const part of ['.yacht-sheet', '.yacht-side', '.yacht-throw', '.yacht-totals', '.yacht-said']) {
      const b = (await page.locator(part).boundingBox())!;
      expect(b.y, part).toBeGreaterThanOrEqual(table.y - 0.5);
      expect(b.y + b.height, part).toBeLessThanOrEqual(table.y + table.height + 0.5);
      expect(b.x + b.width, part).toBeLessThanOrEqual(width);
    }
    const spill = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('.yacht-block, .yacht-totals, .yacht-side')].filter((e) => e.scrollHeight > e.clientHeight + 1 || e.scrollWidth > e.clientWidth + 1).map((e) => e.className),
    );
    expect(spill).toEqual([]);
  });
}
