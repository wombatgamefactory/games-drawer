// Screenshots of the help the game gives, to look at. Only runs when GD_SHOTS names a folder.
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { klondikeEngine as engine } from '../../src/games/klondike/engine/klondike';
import type { KlondikeState } from '../../src/games/klondike/engine/klondike';
import { openDeal, openHome, settled, tap, topOf } from '../helpers/app';
import { STUCK } from './games';
import { leaveAt } from './leave-at';

const folder = process.env.GD_SHOTS;
test.skip(!folder, 'set GD_SHOTS to a folder');

async function shot(page: Page, name: string): Promise<void> {
  const { width, height } = page.viewportSize()!;
  // Stop the pulse where the ring is at its ordinary size.
  await page.screenshot({ path: `${folder}/${name}-${width}x${height}.png`, animations: 'disabled' });
}

const turn = (s: KlondikeState): KlondikeState => {
  const applied = engine.apply(s, 'stock');
  if (!applied.ok) throw new Error(applied.reason);
  return applied.state;
};

/** A deal whose first two hints each move a card somewhere, one of them onto a column. */
function twoHints(): number {
  for (let seed = 1; ; seed++) {
    const [one, two] = engine.hints!(engine.create(seed, { draw: '1' }));
    if (one?.to?.startsWith('c') && two?.to?.startsWith('c')) return seed;
  }
}

test('hints and a chosen card', async ({ page }) => {
  await openDeal(page, 'klondike', twoHints(), { draw: '1' });
  await page.locator('[data-id="hint"]').tap();
  await shot(page, 'hint-first');
  await page.locator('[data-id="hint"]').tap();
  await shot(page, 'hint-second');
});

test('a chosen card with its places', async ({ page }) => {
  let seed = 0;
  let pile = '';
  while (!pile) {
    const state = engine.create(++seed, { draw: '1' });
    for (let i = 6; i >= 0 && !pile; i--) if (engine.targets(state, { pile: `c${i + 1}`, index: i }).length >= 2) pile = `c${i + 1}`;
  }
  await openHome(page);
  await page.locator('[data-id="settings"]').tap();
  await page.locator('[data-value="choose"]').tap();
  await openDeal(page, 'klondike', seed, { draw: '1' });
  await tap(page, await topOf(page, pile));
  await expect(page.locator('.is-target').first()).toBeVisible();
  await settled(page);
  await shot(page, 'chosen');
});

test('the two notices', async ({ page }) => {
  await leaveAt(page, 'klondike', STUCK.seed, { draw: STUCK.draw }, STUCK.moves);
  await expect(page.getByRole('dialog')).toBeVisible();
  await shot(page, 'notice-no-moves');
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: 390, height: 844 });
  // The table redraws just after the screen changes size.
  await expect
    .poll(() => page.locator('.stage .card').evaluateAll((cards) => cards.filter((c) => c.getBoundingClientRect().right > 391).length))
    .toBe(0);
  await settled(page);
  await shot(page, 'notice-no-moves-phone');
  await page.setViewportSize(size);
  await settled(page);
});

test('right through the deck', async ({ page }) => {
  let seed = 1;
  let turns = 0;
  for (; !turns; seed++) {
    const states = [engine.create(seed, { draw: '3' })];
    while (states.length < 30) {
      states.push(turn(states.at(-1)!));
      if (engine.safePlay!(states.at(-1)!) || engine.stuck(states.at(-1)!)) break;
      if (engine.rightThrough!(states)) {
        turns = states.length - 1;
        break;
      }
    }
    if (turns) break;
  }
  await openDeal(page, 'klondike', seed, { draw: '3' });
  for (let i = 1; i <= turns; i++) {
    await tap(page, await topOf(page, 'stock'));
    await expect(page.locator('.game-status')).toHaveText(new RegExp(`^${i} moves?$`));
    await settled(page);
  }
  await expect(page.getByRole('dialog', { name: 'Right through the deck' })).toBeVisible();
  await shot(page, 'notice-right-through');
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: 390, height: 844 });
  // The table redraws just after the screen changes size.
  await expect
    .poll(() => page.locator('.stage .card').evaluateAll((cards) => cards.filter((c) => c.getBoundingClientRect().right > 391).length))
    .toBe(0);
  await settled(page);
  await shot(page, 'notice-right-through-phone');
  await page.setViewportSize(size);
  await settled(page);
  await page.getByRole('dialog').locator('[data-id="show"]').tap();
  await shot(page, 'show-me');
});

test('the setting, during a game', async ({ page }) => {
  await openDeal(page, 'klondike', 21);
  await page.locator('[data-id="menu"]').tap();
  await page.getByRole('dialog').locator('[data-id="settings"]').tap();
  const choice = page.getByRole('group', { name: 'Play safe cards for me' });
  await choice.scrollIntoViewIfNeeded();
  await shot(page, 'setting');
});

test('hints in the other games', async ({ page }) => {
  await openDeal(page, 'freecell', 3);
  await page.locator('[data-id="hint"]').tap();
  await shot(page, 'freecell-hint');
  await openDeal(page, 'pyramid', 21, { redeals: '2' });
  await shot(page, 'pyramid-table');
  await page.locator('[data-id="hint"]').tap();
  await shot(page, 'pyramid-hint');
  await openDeal(page, 'spider', 3, { suits: '1' });
  await page.locator('[data-id="hint"]').tap();
  await shot(page, 'spider-hint');
});
