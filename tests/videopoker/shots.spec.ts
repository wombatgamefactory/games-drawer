// Screenshots for looking over, never compared. Skipped unless GD_SHOTS names a folder for them.
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { bestHold } from '../../src/games/videopoker/engine/best';
import { evaluate } from '../../src/games/videopoker/engine/hands';
import { openHome, settled } from '../helpers/app';
import { id, openAt, play, table, touch } from './browser';
import { findGame } from './players';

const folder = process.env.GD_SHOTS;
const SIZES = [
  [1180, 820],
  [820, 1180],
  [390, 844],
] as const;

/** Long enough for a hop or a ring to finish, once nothing is moving. */
async function shoot(page: Page, name: string): Promise<void> {
  if ((await page.locator('.stage .card').count()) > 0) await settled(page);
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getComputedTiming().iterations === Infinity));
  await page.screenshot({ path: `${folder}/${name}.png` });
}

for (const [width, height] of SIZES) {
  test(`screenshots at ${width}x${height}`, async ({ page }, info) => {
    test.skip(!folder || info.project.name !== 'landscape', 'only when asked for');
    await page.setViewportSize({ width, height });
    const size = `${width}x${height}`;

    // A first hand that pays two pairs or better once drawn, and a game that goes on to be won.
    const game = findGame(5, (g) => {
      const dealt = g.states[5];
      const drawn = g.states[6];
      return g.states.at(-1)!.won && dealt?.phase === 'draw' && evaluate(dealt.cards) === 8 && !!drawn && evaluate(drawn.cards) <= 7;
    });
    await openHome(page);
    await expect(page.locator('.rewards-card[data-ready]')).toBeVisible();
    await shoot(page, `home-${size}`);
    await openAt(page, game, 0);
    await shoot(page, `first-look-${size}`);
    await play(page, game, 0, 3);
    await shoot(page, `coins-in-${size}`);
    await play(page, game, 3, 5);
    const dealt = game.states[5]!;
    for (const place of bestHold(dealt.cards, 5).held) await id(page, `hold-${place + 1}`).tap();
    await shoot(page, `holds-${size}`);
    await page.locator('.actions [data-id="hint"]').tap();
    await shoot(page, `hint-${size}`);
    await openAt(page, game, 5);
    await play(page, game, 5, 6);
    await shoot(page, `paying-${size}`);
    await openAt(page, game, game.moves.length - 2);
    await touch(page, game.moves.at(-2)!, game.states.at(-3)!);
    await expect(table(page)).toHaveAttribute('data-wait', 'won');
    await shoot(page, `win-question-${size}`);
    await page.locator('[data-id="home"]').tap();
    await expect(page.locator('[data-id="continue"]')).toBeVisible();
    await shoot(page, `home-in-progress-${size}`);
  });
}
