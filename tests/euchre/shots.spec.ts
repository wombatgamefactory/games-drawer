// Screenshots to look at, not a test. Skipped unless GD_SHOTS names a folder outside the repo:
//   GD_SHOTS=<folder> GD_PORT=4330 node scripts/run.mjs browser tests/euchre/shots --workers=2
import { expect, test } from '@playwright/test';
import { isLeftBower } from '../../src/games/euchre/engine/cards';
import { partnerOf, sittingOut } from '../../src/games/euchre/engine/euchre';
import type { EuchreState } from '../../src/games/euchre/engine/euchre';
import { openDeal, openHome, settled, watchForErrors } from '../helpers/app';
import { findPosition, openAt, table, waiting } from './browser';

const folder = process.env.GD_SHOTS;
const leftIn = (s: EuchreState, cards: string[]) => s.trumps !== null && cards.some((c) => isLeftBower(c, s.trumps!));
const inTrick = (s: EuchreState) => s.trick.map((p) => p.card);

const SHOTS: [string, (s: EuchreState, moves: string[]) => boolean, ('wait' | 'phase')?][] = [
  ['bid-round-1', (s, m) => s.phase === 'bid1' && s.turn === 0 && s.dealer !== 0 && partnerOf(s.dealer) !== 0 && m.length >= 1],
  ['bid-round-1-dealers-partner', (s) => s.phase === 'bid1' && s.turn === 0 && partnerOf(s.dealer) === 0],
  ['bid-round-1-dealer', (s) => s.phase === 'bid1' && s.turn === 0 && s.dealer === 0],
  ['bid-round-2', (s) => s.phase === 'bid2' && s.turn === 0 && s.bids.length >= 6],
  ['discard', (s) => s.phase === 'discard' && s.turn === 0],
  ['trick-left-bower', (s) => s.phase === 'play' && s.turn === 0 && s.trick.length >= 2 && leftIn(s, inTrick(s))],
  ['hand-left-bower', (s) => s.phase === 'play' && s.turn === 0 && s.trick.length >= 1 && leftIn(s, s.hands[0]!)],
  ['trick-finished', (s) => s.phase === 'trickDone' && s.trick.length === 4 && leftIn(s, inTrick(s)), 'phase'],
  ['lone-hand', (s) => s.phase === 'play' && s.turn === 0 && s.alone && s.trick.length >= 1 && sittingOut(s) !== 0],
  ['lone-partner-you-sit-out', (s) => s.phase === 'trickDone' && sittingOut(s) === 0 && s.done.length >= 1, 'phase'],
  ['hand-end', (s) => s.phase === 'handDone' && s.last?.kind === 'played'],
  ['hand-thrown-in', (s) => s.phase === 'handDone' && s.last?.kind === 'thrown'],
];

test('how-to-play', async ({ page }, info) => {
  test.skip(!folder, 'set GD_SHOTS to take screenshots');
  await openHome(page);
  await openDeal(page, 'euchre', 3, { level: 'medium' });
  await page.locator('[data-id="menu"]').tap();
  await page.getByRole('button', { name: 'How to play' }).tap();
  await page.locator('.how-to figure').scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${folder}/how-to-play-${info.project.name}.png`, animations: 'disabled' });
});

for (const [name, fits, until] of SHOTS) {
  test(name, async ({ page }, info) => {
    test.skip(!folder, 'set GD_SHOTS to take screenshots');
    const errors = watchForErrors(page);
    const found = findPosition(fits);
    await openAt(page, found, 'relaxed');
    if (until === 'phase') await expect(table(page)).toHaveAttribute('data-phase', 'trickDone');
    else await waiting(page);
    await settled(page);
    await page.screenshot({ path: `${folder}/${name}-${info.project.name}.png`, animations: 'disabled' });
    if (name === 'bid-round-2' || name === 'trick-left-bower') {
      await page.setViewportSize({ width: 390, height: 844 });
      await expect(async () => {
        await settled(page);
        const size = await page.locator('.stage').boundingBox();
        expect(size!.width).toBeLessThanOrEqual(390);
      }).toPass();
      await page.screenshot({ path: `${folder}/${name}-phone-from-${info.project.name}.png`, animations: 'disabled' });
    }
    expect(errors).toEqual([]);
  });
}
