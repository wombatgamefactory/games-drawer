// Cribbage in a real WebKit, in both orientations (the two projects in playwright.config.ts).
import { expect, test } from '@playwright/test';
import type { GameResult, SavedGame } from '../../src/contracts/result';
import type { CribbageState } from '../../src/games/cribbage/engine/cribbage';
import { canPlay, showing } from '../../src/games/cribbage/engine/cribbage';
import { noSidewaysScroll, openDeal, openHome, settled, stored, tap, watchForErrors } from '../helpers/app';
import { hand, leaveAt, picture, positionWhere, ready, takeTurn, whatNow } from './table';
import type { Turn } from './table';

const savedState = async (page: Parameters<typeof stored>[0]) => (await stored<SavedGame>(page, 'saves', 'cribbage')).state as CribbageState;

test('a whole game by touch, to a win or a loss, and the loser deals first next time (C2, C5)', async ({ page }) => {
  test.setTimeout(900_000);
  const errors = watchForErrors(page);
  await openHome(page);
  await page.locator('[data-id="settings"]').tap();
  await page.locator('[data-value="quick"]').tap();
  await openDeal(page, 'cribbage', 11, { level: 'easy' });
  const seen = new Set<Turn>();
  for (let i = 0; i < 700; i++) {
    const turn = await takeTurn(page);
    seen.add(turn);
    if (turn === 'end') break;
  }
  for (const turn of ['cut', 'deal', 'discard', 'starter', 'play', 'count', 'end'] as const) expect([...seen]).toContain(turn);
  const [result] = await stored<GameResult[]>(page, 'results');
  expect(result).toMatchObject({ gameId: 'cribbage', settingKey: 'easy', seed: 11 });
  expect(['won', 'natural']).toContain(result!.ending);
  const { you, computer } = result!.highlights as { you: number; computer: number };
  expect(Math.max(you, computer)).toBe(121);
  if (result!.ending === 'won') expect(result!.measures.margin).toBe(you - computer);
  else expect(result!.measures.margin).toBeUndefined();
  expect(result!.highlights.bestHand).toBeGreaterThan(0);
  // C28: win or lose, the highest hand is among the figures shown.
  expect(result!.measures.bestHand).toBe(result!.highlights.bestHand);
  await expect(page.getByRole('heading', { name: result!.ending === 'won' ? 'You won. Well done.' : 'Good game.' })).toBeVisible();
  expect(await stored(page, 'saves', 'cribbage')).toBeUndefined();

  await page.locator('[data-id="play-again"]').tap();
  await ready(page);
  await expect(page.locator('.cribbage-dock .prompt')).toContainText(result!.ending === 'won' ? 'The computer deals first' : 'You deal first');
  expect((await savedState(page)).dealer).toBe(result!.ending === 'won' ? 'opponent' : 'player');
  expect(errors).toEqual([]);
});

test('choosing for the crib, cutting, and a card that won’t go says why (C7, C8, C11)', async ({ page }) => {
  const errors = watchForErrors(page);
  await openDeal(page, 'cribbage', 4);
  await ready(page);
  while ((await whatNow(page)) !== 'discard') await takeTurn(page).then(() => ready(page));
  await expect(page.locator('[data-id="discard"]')).toBeDisabled();
  await tap(page, hand(page).locator('nth=0'));
  await tap(page, hand(page).locator('nth=1'));
  await tap(page, hand(page).locator('nth=2'));
  // A third card takes the place of the first.
  await expect(page.locator('.card.is-selected')).toHaveCount(2);
  await expect(page.locator('[data-id="discard"]')).toBeEnabled();

  // Somewhere a card of yours won't fit under 31.
  const stuck = positionWhere(3, (s) => s.phase === 'play' && s.turn === 'player' && canPlay(s, 'player') && s.hands.player.some((c) => s.total + Math.min(10, '_A23456789TJQK'.indexOf(c[0]!)) > 31));
  await leaveAt(page, stuck);
  const dim = page.locator('.card[data-pile="hand"].is-dim').first();
  await tap(page, dim);
  await expect(page.locator('.toast.is-shown')).toContainText('can’t go past 31');
  expect((await savedState(page)).total).toBe(stuck.state.total);
  expect(errors).toEqual([]);
});

test('when none of your cards fits, “Go” is said for you and play carries on (C12)', async ({ page }) => {
  const errors = watchForErrors(page);
  const at = positionWhere(5, (s) => s.phase === 'play' && s.turn === 'player' && s.hands.player.length > 0 && !canPlay(s, 'player'));
  // Left at that very moment, so that opening it again must also carry on by itself.
  await leaveAt(page, at);
  await expect.poll(async () => (await stored<SavedGame>(page, 'saves', 'cribbage')).moves.slice(at.moves.length)[0]).toBe('player:go');
  await expect(page.locator('[data-id="go"]')).toHaveCount(0);
  await ready(page);
  const after = await savedState(page);
  expect(after.phase !== 'play' || (after.turn === 'player' && canPlay(after, 'player'))).toBe(true);
  expect(errors).toEqual([]);
});

test('“Just the total” pegs the whole hand at once and shows no count', async ({ page }) => {
  const errors = watchForErrors(page);
  const at = positionWhere(12, (s) => s.phase === 'show' && s.handNo > 1 && s.show!.step === 1 && showing(s)!.count.items.length >= 4);
  const { owner, count } = showing(at.state)!;
  const first = count.items[0]!.points;
  await leaveAt(page, at);
  await page.locator('[data-id="just-total"]').tap();
  await expect(page.locator('.cribbage-call')).toHaveText(`${count.total} points`);
  await expect(page.locator('.cribbage-calls')).toHaveCount(0);
  await expect(page.locator('[data-id="just-total"]')).toHaveCount(0);
  await ready(page);
  const after = await savedState(page);
  expect(after.score[owner]).toBe(at.state.score[owner] + count.total - first);
  expect(after.show).toMatchObject({ index: at.state.show!.index, step: count.items.length });
  // The next hand is counted, or not, as the player likes.
  await page.locator('[data-id="next"]').tap();
  await ready(page);
  expect((await savedState(page)).show?.step ?? 0).toBe(0);
  expect(errors).toEqual([]);
});

test('closed in the middle of pegging, it resumes exactly', async ({ page }) => {
  const errors = watchForErrors(page);
  const at = positionWhere(6, (s) => s.phase === 'play' && s.turn === 'player' && s.seq.length === 2 && canPlay(s, 'player'));
  await leaveAt(page, at);
  await takeTurn(page);
  await ready(page);
  const before = await picture(page);
  const save = await stored<SavedGame>(page, 'saves', 'cribbage');
  await page.reload();
  await expect(page.locator('.cribbage-board')).toBeVisible();
  await ready(page);
  await expect.poll(() => picture(page)).toBe(before);
  expect(await stored<SavedGame>(page, 'saves', 'cribbage')).toMatchObject({ runId: save.runId, moves: save.moves, state: save.state });
  expect(errors).toEqual([]);
});

test('closed in the middle of the count, it resumes at the same step (C19)', async ({ page }) => {
  const errors = watchForErrors(page);
  const at = positionWhere(8, (s) => s.phase === 'show' && showing(s)!.count.items.length >= 3);
  await leaveAt(page, at);
  await takeTurn(page);
  await ready(page);
  await takeTurn(page);
  await ready(page);
  await expect(page.locator('.cribbage-calls li')).toHaveCount(2);
  await expect(page.locator('.card.is-selected').first()).toBeVisible();
  const before = await picture(page);
  await page.reload();
  await expect(page.locator('.cribbage-board')).toBeVisible();
  await ready(page);
  await expect.poll(() => picture(page)).toBe(before);
  expect((await savedState(page)).show).toMatchObject({ step: 2 });
  expect(errors).toEqual([]);
});

test('counting your own hand first: asked, then told kindly, with the right score pegged (C24)', async ({ page }) => {
  const errors = watchForErrors(page);
  const at = positionWhere(8, (s) => s.phase === 'show' && s.dealer === 'opponent');
  await leaveAt(page, at, { count: 'on' });
  await expect(page.getByText('What do you make it?')).toBeVisible();
  await page.locator('[data-guess="29"]').tap();
  await expect(page.locator('.cribbage-verdict')).toContainText('You made it 29.');
  await ready(page);
  while ((await whatNow(page)) === 'count' && (await savedState(page)).show?.index === 0) await takeTurn(page).then(() => ready(page));
  const state = await savedState(page);
  expect(state.score.opponent).toBe(at.state.score.opponent);
  expect(state.score.player).toBeGreaterThanOrEqual(at.state.score.player);
  // Turned off again from the menu, nothing more is asked.
  await page.locator('[data-id="menu"]').tap();
  await page.locator('[data-id="game-options"]').tap();
  await page.getByRole('dialog').locator('[data-value="off"]').tap();
  await page.locator('[data-id="done"]').tap();
  await expect(page.locator('[data-guess]')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('the winning move shows the end, with the skunk and the margin kept (C26, C27, C28)', async ({ page }) => {
  const at = positionWhere(5, (s) => s.phase === 'show' && s.dealer === 'opponent' && s.show!.index === 0 && s.show!.step === 0 && showing(s)!.count.total > 0);
  const state: CribbageState = { ...at.state, score: { player: 120, opponent: 80 }, back: { player: 110, opponent: 70 } };
  await leaveAt(page, { state, moves: at.moves });
  for (let i = 0; i < 4 && (await whatNow(page)) !== 'end'; i++) await takeTurn(page).then(() => ready(page));
  await expect(page.getByRole('heading', { name: 'You won. Well done.' })).toBeVisible();
  await expect(page.locator('.end-facts')).toContainText('121 to 80');
  await expect(page.locator('.end-facts')).toContainText('Skunk to you');
  await expect(page.locator('.cribbage-board')).toHaveAttribute('data-player', '121');
  const [result] = await stored<GameResult[]>(page, 'results');
  expect(result).toMatchObject({ ending: 'won', measures: { margin: 41 }, highlights: { you: 121, computer: 80, skunk: 'skunk' } });
});

for (const size of [
  { width: 1180, height: 820 },
  { width: 820, height: 1180 },
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
]) {
  test(`at ${size.width} by ${size.height} nothing scrolls sideways or falls off the table`, async ({ page }, info) => {
    test.skip(info.project.name !== 'landscape', 'the sizes are set here, so once is enough');
    await page.setViewportSize(size);
    const spots = [
      positionWhere(6, (s) => s.phase === 'discard' && s.discards.opponent.length === 2),
      positionWhere(6, (s) => s.phase === 'play' && s.turn === 'player' && s.seq.length === 2),
      positionWhere(8, (s) => s.phase === 'show' && s.dealer === 'opponent'),
    ];
    for (const [i, at] of spots.entries()) {
      if (i > 0) await page.goto('./');
      await leaveAt(page, at);
      await settled(page);
      await noSidewaysScroll(page);
      const outside = await page.evaluate(() => {
        const table = document.querySelector('.game-root')!.getBoundingClientRect();
        return [...document.querySelectorAll<HTMLElement>('.stage .card:not(.is-gone):not(.is-buried), .cribbage-over > *, .cribbage-dock .btn, .cribbage-panel [data-id="next"]')]
          .filter((e) => e.offsetParent !== null && e.getBoundingClientRect().width > 0)
          .filter((e) => {
            const box = e.getBoundingClientRect();
            return box.left < table.left - 1 || box.right > table.right + 1 || box.top < table.top - 1 || box.bottom > table.bottom + 1;
          })
          .map((e) => `${e.className} ${e.getAttribute('data-card') ?? ''}`);
      });
      expect(outside, `position ${i}`).toEqual([]);
    }
  });
}
