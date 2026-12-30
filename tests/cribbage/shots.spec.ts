// Screenshots for looking at the table by eye. Skipped unless GD_SHOTS names a folder outside the repo:
//
//   GD_SHOTS=<folder> node scripts/run.mjs browser tests/cribbage/shots
import { test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { canPlay, showing } from '../../src/games/cribbage/engine/cribbage';
import { settled, tap } from '../helpers/app';
import { hand, leaveAt, positionWhere, ready } from './table';

const folder = process.env.GD_SHOTS;

async function shoot(page: Page, name: string): Promise<void> {
  await settled(page);
  // Pegs and fading words.
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
  const size = page.viewportSize()!;
  await page.screenshot({ path: `${folder}/${name}-${size.width}x${size.height}.png` });
}

test.skip(!folder, 'only when asked for');

for (const small of [false, true]) {
  test(`${small ? 'phone and desktop' : 'ipad'} screenshots`, async ({ page }, info) => {
    test.setTimeout(600_000);
    if (small) await page.setViewportSize(info.project.name === 'landscape' ? { width: 1440, height: 900 } : { width: 390, height: 844 });
    const go = async (at: ReturnType<typeof positionWhere>, options: Record<string, string> = {}) => {
      await page.goto('./');
      await leaveAt(page, at, options);
    };

    await go(positionWhere(6, (s) => s.phase === 'discard' && s.discards.opponent.length === 2 && s.dealer === 'player'));
    await tap(page, hand(page).locator('nth=0'));
    await tap(page, hand(page).locator('nth=1'));
    await shoot(page, 'discard');

    await go(positionWhere(6, (s) => s.phase === 'starter' && s.dealer === 'opponent'));
    await shoot(page, 'cut');

    const mid = positionWhere(12, (s) => s.phase === 'play' && s.turn === 'player' && s.seq.length === 3 && s.handNo > 3 && canPlay(s, 'player') && s.events.length > 0);
    await go(mid);
    await shoot(page, 'pegging');

    // The biggest hand to hand, part of the way through.
    const big = positionWhere(12, (s) => s.phase === 'show' && s.handNo > 2 && showing(s)!.count.items.length >= 5 && s.show!.step === 4);
    await go(big);
    await ready(page);
    await shoot(page, 'show');

    await go(positionWhere(8, (s) => s.phase === 'show' && s.dealer === 'opponent'), { count: 'on' });
    await shoot(page, 'guess');

    const last = positionWhere(5, (s) => s.phase === 'show' && s.dealer === 'opponent' && s.show!.index === 0 && s.show!.step === 0 && s.handNo > 4 && showing(s)!.count.total > 0);
    const state = { ...last.state, score: { player: 120, opponent: 88 }, back: { player: 109, opponent: 79 } };
    await go({ state, moves: last.moves });
    for (let i = 0; i < 4; i++) {
      await ready(page);
      if (await page.locator('.dialog-end').count()) break;
      await page.locator('[data-id="next"]').tap();
    }
    await page.locator('.dialog-end').waitFor();
    await shoot(page, 'end');

    await page.locator('[data-id="choose-game"]').tap();
    await page.goto('./#/play/cribbage');
    await page.locator('[data-id="how-to-play"]').tap();
    await page.locator('.dialog-how-to').waitFor();
    await page.screenshot({ path: `${folder}/how-to-${page.viewportSize()!.width}x${page.viewportSize()!.height}.png` });
    await page.locator('.dialog-how-to .dialog-body').evaluate((body) => body.scrollTo(0, body.scrollHeight));
    await page.screenshot({ path: `${folder}/how-to-end-${page.viewportSize()!.width}x${page.viewportSize()!.height}.png` });
  });
}
