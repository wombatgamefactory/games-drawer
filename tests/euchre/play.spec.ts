// Euchre in a real WebKit, in both orientations.
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { GameResult } from '../../src/contracts/result';
import { sittingOut } from '../../src/games/euchre/engine/euchre';
import type { EuchreState } from '../../src/games/euchre/engine/euchre';
import { noSidewaysScroll, openDeal, openHome, settled, stored, tap, watchForErrors } from '../helpers/app';
import { findPosition, openAt, save, table, takeTurn, waiting } from './browser';

test('a whole game by touch, to a win or a loss', async ({ page }) => {
  test.setTimeout(1_200_000);
  const errors = watchForErrors(page);
  await openHome(page);
  await page.locator('[data-id="settings"]').tap();
  await page.locator('[data-value="quick"]').tap();
  await openDeal(page, 'euchre', 11, { level: 'medium' });
  const end = page.getByRole('heading', { name: /You won\. Well done\.|Good game\./ });
  let turns = 0;
  for (; turns < 400; turns++) {
    await expect(end.or(page.locator('.game-root.euchre[data-wait]'))).toBeVisible({ timeout: 90_000 });
    if (await end.isVisible()) break;
    const before = (await save(page)).moves.length;
    const move = await takeTurn(page);
    // The last "next" ends the game, which takes the save away.
    await expect.poll(async () => (await save(page))?.moves.length ?? Infinity, { message: `turn ${turns}: ${move}` }).toBeGreaterThan(before);
  }
  await expect(end).toBeVisible();
  const [result] = await stored<GameResult[]>(page, 'results');
  expect(result).toMatchObject({ gameId: 'euchre', settingKey: 'medium', options: { level: 'medium' } });
  const { us, them, loneMarches, timesEuchred } = result!.highlights as Record<string, number>;
  expect(Math.max(us!, them!)).toBeGreaterThanOrEqual(10);
  expect(result!.ending).toBe(us! > them! ? 'won' : 'natural');
  expect(result!.measures.margin).toBe(us! > them! ? us! - them! : undefined);
  expect(loneMarches).toBeGreaterThanOrEqual(0);
  expect(timesEuchred).toBeGreaterThanOrEqual(0);
  expect(await stored(page, 'saves', 'euchre')).toBeUndefined();
  expect(errors).toEqual([]);
});

const handShown = (page: Page) => page.locator('.card[data-pile="south"]').evaluateAll((all) => all.map((c) => c.getAttribute('data-card')).sort());

async function reloadAndCompare(page: Page): Promise<void> {
  const before = await save(page);
  const hand = await handShown(page);
  await page.reload();
  await waiting(page);
  const after = await save(page);
  expect(after.moves).toEqual(before.moves);
  expect(after.state).toEqual(before.state);
  expect(await handShown(page)).toEqual(hand);
}

test('saves and resumes in the middle of the bidding and of a trick', async ({ page }) => {
  const errors = watchForErrors(page);
  // Your first turn to speak, after at least two others have had theirs.
  const found = findPosition((state, moves) => state.phase === 'bid1' && state.turn === 0 && moves.length >= 2 && !moves.some((m) => m.startsWith('south')));
  await openHome(page);
  await openDeal(page, 'euchre', found.seed, { level: 'medium' });
  expect(await waiting(page)).toBe('bid');
  expect((await save(page)).moves).toEqual(found.moves);
  await reloadAndCompare(page);
  await expect(page.locator('.euchre-panel')).toBeVisible();
  await expect(page.locator('[data-seat="west"] .bubble.is-shown, [data-seat="north"] .bubble.is-shown, [data-seat="east"] .bubble.is-shown').first()).toBeVisible();

  let midTrick = false;
  for (let turn = 0; turn < 40 && !midTrick; turn++) {
    const wanted = await waiting(page);
    midTrick = wanted === 'play' && (await save(page)).state.trick.length > 0;
    if (!midTrick) {
      const before = (await save(page)).moves.length;
      await takeTurn(page);
      await expect.poll(async () => (await save(page)).moves.length).toBeGreaterThan(before);
    }
  }
  expect(midTrick).toBe(true);
  const state = (await save(page)).state;
  await reloadAndCompare(page);
  await expect(page.locator('.card[data-pile^="play-"]')).toHaveCount(state.trick.length);
  expect(errors).toEqual([]);
});

test('a card that doesn’t follow suit is refused in words', async ({ page }) => {
  const follows = (card: string, led: string) => card[1] === led[1] && card[0] !== 'J' && led[0] !== 'J';
  const found = findPosition(
    (state) => state.phase === 'play' && state.turn === 0 && state.trick.length > 0 && sittingOut(state) === null &&
      state.hands[0]!.some((c) => follows(c, state.trick[0]!.card)) && state.hands[0]!.some((c) => c[1] !== state.trick[0]!.card[1] && c[0] !== 'J'),
  );
  await openAt(page, found);
  await waiting(page);
  const wrong = found.state.hands[0]!.find((c) => c[1] !== found.state.trick[0]!.card[1] && c[0] !== 'J')!;
  const card = page.locator(`.card[data-pile="south"][data-card="${wrong}"]`);
  await expect(card).toHaveClass(/is-dim/);
  await tap(page, card);
  await expect(page.locator('.toast')).toContainText('You must follow');
  expect((await save(page)).moves).toEqual(found.moves);
});

/** Everything that can be seen or pressed is wholly on the screen. */
async function fitsTheScreen(page: Page): Promise<void> {
  await noSidewaysScroll(page);
  const faults = await page.evaluate(() => {
    const out: string[] = [];
    const shown = document.querySelectorAll('.game-root .card:not(.is-gone), .euchre-panel, .euchre-panel button, .euchre-board, .seat-plate, .prompt:not(.is-empty), .bubble.is-shown');
    for (const element of shown) {
      const box = element.getBoundingClientRect();
      if (box.left < -1 || box.right > innerWidth + 1 || box.top < 0 || box.bottom > innerHeight + 1) out.push(`${element.className} ${element.textContent?.slice(0, 30)}`);
    }
    for (const button of document.querySelectorAll('.euchre-panel button')) {
      const box = button.getBoundingClientRect();
      if (box.height < 44 || box.width < 44) out.push(`small button ${button.textContent}`);
    }
    return out;
  });
  expect(faults).toEqual([]);
}

const AT_EVERY_SIZE: [string, (state: EuchreState, moves: string[]) => boolean][] = [
  ['the second round of bidding', (s, m) => s.phase === 'bid2' && s.turn === 0 && m.length > 4],
  ['a trick', (s) => s.phase === 'play' && s.turn === 0 && s.trick.length > 1],
  ['the end of a hand', (s) => s.phase === 'handDone'],
];

for (const [what, fits] of AT_EVERY_SIZE) {
  test(`nothing spills off the screen at any size: ${what}`, async ({ page }) => {
    const errors = watchForErrors(page);
    await openAt(page, findPosition(fits));
    await waiting(page);
    for (const [width, height] of [[1180, 820], [820, 1180], [390, 844], [1440, 900]] as const) {
      await page.setViewportSize({ width, height });
      await expect(table(page)).toBeVisible();
      // The table redraws after a turn of the iPad: wait until it has.
      await expect(async () => {
        await settled(page);
        await fitsTheScreen(page);
      }, `${width} x ${height}`).toPass({ timeout: 30_000 });
    }
    expect(errors).toEqual([]);
  });
}
