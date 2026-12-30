// Pictures of the history, backup and report screens, for looking at by eye. Skipped unless GD_SHOTS
// names a folder outside the repo.
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { openDeal } from '../helpers/app';
import { fill, ready, screen } from './browser';
import { manyResults, result, saved } from './data';

const folder = process.env.GD_SHOTS;
test.skip(!folder, 'set GD_SHOTS to take screenshots');

async function shoot(page: Page, name: string, fullPage = false): Promise<void> {
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
  const size = page.viewportSize()!;
  await page.screenshot({ path: `${folder}/${name}-${size.width}x${size.height}.png`, fullPage });
}

test('history, backup, summary and report', async ({ page }) => {
  await ready(page);
  await screen(page, './#/history');
  await expect(page.locator('.history[data-ready]')).toBeAttached();
  await shoot(page, 'history-empty');

  await fill(page, 'results', [['one', result({ id: 'one', endedAt: Date.now() })]]);
  await page.reload();
  await expect(page.locator('.history[data-ready]')).toBeAttached();
  await shoot(page, 'history-one');

  await fill(page, 'results', manyResults(240, Date.now() - 3_600_000).map((r) => [r.id, r]));
  await page.reload();
  await expect(page.locator('.history[data-ready]')).toBeAttached();
  await shoot(page, 'history-many');
  await shoot(page, 'history-many-full', true);

  for (const game of ['klondike', 'spider', 'euchre']) {
    await screen(page, `./#/play/${game}`);
    await expect(page.locator('.history-summary')).toBeVisible();
    await shoot(page, `summary-${game}`);
  }

  await screen(page, './#/settings');
  await page.locator('.history-backup').scrollIntoViewIfNeeded();
  await shoot(page, 'settings-backup');
  await page.locator('[data-id="save-copy"]').tap();
  await expect(page.locator('.history-dialog')).toBeVisible();
  await shoot(page, 'copy-ready');
  const download = page.waitForEvent('download');
  await page.locator('[data-id="keep-copy"]').tap();
  const path = await (await download).path();
  await fill(page, 'saves', [['klondike', saved()]]);
  const choosing = page.waitForEvent('filechooser');
  await page.locator('[data-id="restore-copy"]').tap();
  await (await choosing).setFiles(path);
  await expect(page.locator('.history-restore')).toBeVisible();
  await shoot(page, 'restore-question');
  await page.locator('[data-id="no"]').tap();

  await openDeal(page, 'klondike', 4, { draw: '1' });
  await page.locator('[data-id="menu"]').tap();
  await page.locator('[data-id="report"]').tap();
  await expect(page.locator('.report[data-ready]')).toBeAttached();
  await shoot(page, 'report-form');
  await page.locator('.report-words').fill('The red Jack will not move onto the black Queen.');
  await page.evaluate(() =>
    window.navigation?.addEventListener('navigate', (event) => event.destination.url.startsWith('mailto:') && event.preventDefault()),
  );
  await page.locator('[data-id="report-email"]').tap();
  await expect(page.getByRole('heading', { name: 'Nearly there: press Send' })).toBeVisible();
  await shoot(page, 'report-sent');
});
