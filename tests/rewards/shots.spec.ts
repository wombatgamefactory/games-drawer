// Pictures of every reward screen, for looking at by eye. Skipped unless GD_SHOTS names a folder
// outside the repo.
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { cardReady, endLeftGame, FEW, homeWith, leftGame, secondRound, starters, stateWith } from './browser';

const folder = process.env.GD_SHOTS;
test.skip(!folder, 'set GD_SHOTS to take screenshots');

const settled = (page: Page) => page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running') && [...document.images].every((i) => i.complete));

async function shoot(page: Page, name: string, project: string): Promise<void> {
  await settled(page);
  const size = page.viewportSize()!;
  await page.screenshot({ path: `${folder}/${name}-${project === 'landscape' || project === 'portrait' ? `${size.width}x${size.height}` : project}.png` });
}

async function everything(page: Page, project: string): Promise<void> {
  for (const [count, done] of [[0, 0], [10, FEW], [23, FEW], [10, 0]] as const) {
    await homeWith(page, stateWith(count, done, { paidDeals: [] }));
    await cardReady(page);
    await expect(page.locator('.rewards-count')).toHaveText(`${count} of 24 pieces`);
    await shoot(page, `home-${count}${count === 10 && done === 0 ? '-none-finished' : ''}`, project);
  }

  await homeWith(page, stateWith(5, FEW, { seenGames: [] }));
  await cardReady(page);
  await leftGame(page, 11);
  await endLeftGame(page);
  await page.waitForFunction(() => Number(document.querySelector('.rewards-end .rewards-jigsaw')?.getAttribute('data-count')) >= 10);
  const at = page.viewportSize()!;
  await page.screenshot({ path: `${folder}/game-end-arriving-${at.width}x${at.height}.png` });
  await expect(page.locator('.rewards-end .rewards-jigsaw')).toHaveAttribute('data-reveal', 'done');
  await shoot(page, 'game-end', project);

  await homeWith(page, stateWith(20, FEW));
  await cardReady(page);
  await leftGame(page, 12);
  await endLeftGame(page);
  await expect(page.locator('.rewards-finished .is-whole')).toBeVisible();
  await expect(page.locator('.rewards-finished .rewards-earned')).toHaveCSS('opacity', '0');
  await expect(page.locator('.rewards-finished .rewards-mount')).toHaveCSS('opacity', '0');
  await shoot(page, 'finished-picture', project);
  await page.locator('.rewards-finished [data-id="carry-on"]').tap();
  await expect(page.locator('.rewards-next .rewards-jigsaw')).toHaveAttribute('data-reveal', 'done');
  await shoot(page, 'next-picture', project);

  await homeWith(page, stateWith(9, starters.length - 1));
  await cardReady(page);
  await page.goto('./#/album');
  // Those out of sight are not fetched until they are scrolled to.
  await expect(page.locator('.rewards-album-item img').first()).toBeVisible();
  await shoot(page, 'album', project);
  await page.locator('.rewards-album-item[data-photo]').first().tap();
  await expect(page.locator('.rewards-viewer-stage img')).toBeVisible();
  await shoot(page, 'album-full-screen', project);

  // Round two: the step that first shows an old favourite, the home card after it, and the album.
  await homeWith(page, stateWith(20, starters.length - 1));
  await cardReady(page);
  await leftGame(page, 13);
  await endLeftGame(page);
  await page.locator('.rewards-finished [data-id="carry-on"]').tap();
  await expect(page.locator('.rewards-next .rewards-jigsaw')).toHaveAttribute('data-reveal', 'done');
  await shoot(page, 'repeat-next-picture', project);
  await homeWith(page, secondRound(0, { repeatNotice: true }));
  await cardReady(page);
  await expect(page.locator('.rewards-note')).toContainText('old favourite');
  await shoot(page, 'repeat-home', project);
  await homeWith(page, secondRound(11));
  await cardReady(page);
  await page.goto('./#/album');
  await expect(page.locator('.rewards-album-item img').first()).toBeVisible();
  await shoot(page, 'repeat-album', project);

  await page.goto('./#/how-pieces-work');
  await expect(page.locator('.rewards-how')).toBeVisible();
  await shoot(page, 'how-pieces-work', project);
}

test('screenshots at the iPad sizes', async ({ page }, info) => {
  await everything(page, info.project.name);
});

for (const [width, height] of [[390, 844], [1440, 900]] as const) {
  test(`screenshots at ${width} by ${height}`, async ({ page }, info) => {
    test.skip(info.project.name !== 'landscape', 'the sizes are set here');
    await page.setViewportSize({ width, height });
    await everything(page, `${width}x${height}`);
  });
}
