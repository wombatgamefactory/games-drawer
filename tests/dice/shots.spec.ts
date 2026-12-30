// Screenshots for looking over, never compared. Skipped unless GD_SHOTS names a folder for them.
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { moveFor, playGame as playFourRows } from '../fourrows/matches';
import { playGame as playYacht } from '../yacht/matches';
import { openHome } from '../helpers/app';
import { openAt, ready, setSpeed, still } from './browser';

const folder = process.env.GD_SHOTS;
const SIZES = [
  [1180, 820],
  [820, 1180],
  [390, 844],
] as const;

async function shoot(page: Page, name: string): Promise<void> {
  await still(page);
  await page.screenshot({ path: `${folder}/${name}.png` });
}

for (const [width, height] of SIZES) {
  const size = `${width}x${height}`;
  test.describe(size, () => {
    test.beforeEach(async ({ page }, info) => {
      test.skip(!folder || info.project.name !== 'landscape', 'only when asked for');
      await page.setViewportSize({ width, height });
      await setSpeed(page, 'quick');
    });

    test('yacht', async ({ page }) => {
      const game = playYacht(21, { player: 'hard', computer: 'medium' }, 'player', true);
      const turns = game.states.map((s, i) => ({ s, i })).filter(({ s }) => s.phase === 'turn' && s.turn === 'player');
      const at = async (i: number) => openAt(page, 'yacht', game.states[i]!, game.moves.slice(0, i));
      const home = async () => {
        await page.locator('[data-id="home"]').tap();
        await expect(page.locator('[data-id="continue"]')).toBeVisible();
      };
      await at(1);
      await shoot(page, `yacht-opening-${size}`);
      await home();
      const middle = turns.find(({ s }) => s.throws === 2 && s.cards.player.filter((p) => p !== null).length >= 7 && s.kept.some(Boolean)) ?? turns.find(({ s }) => s.throws === 2)!;
      await at(middle.i);
      await shoot(page, `yacht-middle-${size}`);
      await page.locator('[data-id="hint"]').tap();
      await shoot(page, `yacht-hint-${size}`);
      await home();
      const last = turns.filter(({ s }) => s.throws > 0).at(-1)!;
      await at(last.i);
      const box = page.locator('.yacht-box.is-offer').first();
      await box.tap();
      const zero = page.locator('[data-id="zero"]');
      if (await zero.isVisible()) await zero.tap();
      await expect(page.locator('.dialog-end')).toBeVisible({ timeout: 60_000 });
      await shoot(page, `yacht-end-${size}`);
      await page.locator('[data-id="choose-game"]').tap();
      await expect(page.locator('.tile')).toHaveCount(11);
      await expect(page.locator('.rewards-card[data-ready]')).toBeVisible();
      await shoot(page, `home-${size}`);
    });

    test('four rows', async ({ page }) => {
      const game = playFourRows(7, { player: 'hard', computer: 'medium' }, 'player', true);
      const at = async (i: number) => openAt(page, 'fourrows', game.states[i]!, game.moves.slice(0, i));
      const home = async () => {
        await page.locator('[data-id="home"]').tap();
        await expect(page.locator('[data-id="continue"]')).toBeVisible();
      };
      await at(1);
      await shoot(page, `fourrows-opening-${size}`);
      await home();
      const late = (i: number) => i > game.states.length * 0.6;
      const colour = game.states.findIndex((s, i) => late(i) && s.phase === 'colour' && s.turn === 'player' && moveFor(s, 'player', 'hard') !== 'c:pass');
      await at(colour);
      await shoot(page, `fourrows-middle-step2-${size}`);
      await page.locator('[data-id="hint"]').tap();
      await shoot(page, `fourrows-hint-${size}`);
      const take = moveFor(game.states[colour]!, 'player', 'hard').split(':');
      await page.locator(`.fr-sheet.is-mine [data-cell="${take[1]}-${take[2]}"]`).tap();
      await shoot(page, `fourrows-take-back-${size}`);
      await home();
      const white = game.states.findIndex((s, i) => i > game.states.length * 0.3 && s.phase === 'white' && s.turn === 'computer' && s.pending.computer !== undefined && moveFor(s, 'player', 'hard') !== 'p:pass');
      await at(white);
      await shoot(page, `fourrows-middle-step1-${size}`);
      await home();
      // The last thing the player does.
      let last = game.states.length - 2;
      while (last > 0 && !(game.states[last]!.phase === 'colour' && game.states[last]!.turn === 'player') && !(game.states[last]!.phase === 'white' && game.states[last]!.pending.player === undefined && game.states[last]!.pending.computer !== undefined)) last -= 1;
      await setSpeed(page, 'quick');
      await openAt(page, 'fourrows', game.states[last]!, game.moves.slice(0, last));
      const rest = game.moves.slice(last);
      const mine = rest[0]!.split(':');
      if (mine[1] === 'pass') await page.locator('[data-id="leave"]').tap();
      else await page.locator(`.fr-sheet.is-mine .fr-cell.is-open[data-cell^="${mine[1]}-"]`).tap();
      await page.locator('[data-id="carry-on"]').tap();
      await ready(page, 'fourrows');
      // Play on by leaving everything until the game is over.
      for (let i = 0; i < 40 && (await page.locator('.dialog-end').count()) === 0; i++) {
        const leave = page.locator('.fr-actions [data-id="leave"]');
        const throwing = page.locator('.fr-actions [data-id="throw"]');
        if (await leave.isVisible()) {
          await leave.tap();
          await page.locator('[data-id="carry-on"]').tap();
        } else if (await throwing.isVisible()) await throwing.tap();
        await expect(page.locator('.fr-actions [data-id], .dialog-end').first()).toBeVisible({ timeout: 30_000 });
      }
      await expect(page.locator('.dialog-end')).toBeVisible({ timeout: 60_000 });
      await shoot(page, `fourrows-end-${size}`);
      await openHome(page);
    });
  });
}
