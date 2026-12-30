// Screenshots of the photo screens, for looking at by eye. Only taken when GD_SHOTS names a folder.
import { readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { pathToFileURL } from 'node:url';
import { ALPHABET, formatCode } from '../../src/photos/code';
import { enterCode, field, makePhotos, openSettings, servePack } from './browser';

const folder = process.env.GD_SHOTS;
test.use({ serviceWorkers: 'block' });

test('the photo screens', async ({ page, context }, info) => {
  test.skip(!folder, 'set GD_SHOTS to take them');
  const work = await makePhotos();
  const size = info.project.name === 'landscape' ? '1180x820' : '820x1180';
  const shot = async (on: Page, name: string) => {
    await on.screenshot({ path: path.join(folder!, `${name}-${size}.png`), animations: 'disabled' });
  };
  await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'standalone', { get: () => true }));
  await servePack(context, work);

  await page.goto('./');
  const welcome = page.getByRole('dialog', { name: 'Welcome to The Games Drawer' });
  await expect(welcome).toBeVisible();
  await shot(page, 'welcome');
  await welcome.locator('[data-id="start-playing"]').tap();

  await openSettings(page);
  await field(page).tap();
  // A made-up code, part typed.
  await field(page).pressSequentially('kmtb wrhd zefs');
  await page.locator('.photos-section').evaluate((section) => section.scrollIntoView({ block: 'center' }));
  await shot(page, 'entering-code');

  const wrong = ALPHABET[(ALPHABET.indexOf(work.code[9]!) + 1) % ALPHABET.length]!;
  await enterCode(page, work.code.slice(0, 9) + wrong + work.code.slice(10));
  await expect(page.locator('.photos-message')).toContainText('third group');
  await shot(page, 'mistyped-code');

  await enterCode(page, formatCode(work.code));
  await expect(page.locator('.photos-progress')).toContainText('All');
  await shot(page, 'photos-on');

  await page.locator('[data-id="family-photos-off"]').tap();
  await expect(page.getByRole('dialog')).toBeVisible();
  await shot(page, 'turn-off');

  // The tool's own preview page.
  const preview = readdirSync(work.input).find((name) => name.startsWith('preview-v'))!;
  await page.goto(pathToFileURL(path.join(work.input, preview)).href);
  await expect.poll(() => page.evaluate(() => [...document.images].every((i) => i.complete && i.naturalWidth > 0))).toBe(true);
  await shot(page, 'preview-page');
  rmSync(work.root, { recursive: true, force: true });
});
