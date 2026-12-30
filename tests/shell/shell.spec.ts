// The shell in WebKit. Nothing here may depend on which games are built yet or on what the reward,
// photo, history and report folders draw, because those change.
import { readdirSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { noSidewaysScroll, openDeal, openHome, watchForErrors } from '../helpers/app';

const IPAD_SAFARI =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15';

test('home shows every game with a target big enough to touch', async ({ page }) => {
  const errors = watchForErrors(page);
  await openHome(page);
  await expect(page.locator('.tile[data-game]')).toHaveCount(10);
  for (const button of await page.locator('button:visible').all()) {
    const box = (await button.boundingBox())!;
    expect(box.height, await button.innerText()).toBeGreaterThanOrEqual(44);
    expect(box.width).toBeGreaterThanOrEqual(44);
  }
  expect(errors).toEqual([]);
});

test('a first game: start panel, options, instructions, table, home again', async ({ page }) => {
  await openHome(page);
  await page.locator('[data-game="klondike"]').tap();
  await expect(page.getByRole('heading', { name: 'Klondike', level: 2 })).toBeVisible();
  await page.locator('[data-id="how-to-play"]').tap();
  await expect(page.getByRole('dialog')).toContainText('Move all 52 cards onto the four piles');
  await page.getByRole('dialog').locator('[data-id="close"]').tap();
  await page.locator('[data-value="3"]').tap();
  await page.locator('[data-id="play"]').tap();
  await expect(page.locator('.stage .card')).toHaveCount(52);
  await page.locator('[data-id="menu"]').tap();
  await page.getByRole('dialog').locator('[data-id="how-to-play"]').tap();
  await expect(page.getByRole('dialog')).toContainText('Goal');
  await page.keyboard.press('Escape');
  await page.locator('[data-id="home"]').tap();
  await expect(page.locator('[data-id="continue"]')).toContainText('Carry on with Klondike');
  // The choice is remembered.
  await page.locator('[data-id="continue"]').tap();
  await page.locator('[data-id="new-game"]').tap();
  await expect(page.getByRole('dialog').locator('[data-value="3"]')).toHaveAttribute('aria-checked', 'true');
});

test('settings open over a game without leaving it, and are kept', async ({ page }) => {
  await openDeal(page, 'klondike', 3);
  await page.locator('[data-id="menu"]').tap();
  await page.locator('[data-id="settings"]').tap();
  await page.locator('[data-value="four"]').tap();
  await expect(page.locator('html')).toHaveAttribute('data-suits', 'four');
  await page.getByRole('dialog').locator('[data-id="close"]').tap();
  await expect(page.locator('.stage .card')).toHaveCount(52);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-suits', 'four');
});

test('no claim of winnable deals until there is a bank of them', async ({ page }) => {
  await page.goto('./#/settings');
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
  const present = readdirSync('src/deals/banks').some((name) => name.endsWith('.json'));
  await expect(page.getByText('Can be won')).toHaveCount(present ? 1 : 0);
});

test.describe('in a Safari tab on an iPad', () => {
  test.use({ userAgent: IPAD_SAFARI });
  test('the guide to the Home Screen appears once and says that games don’t carry over', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(Navigator.prototype, 'platform', { get: () => 'MacIntel' });
      Object.defineProperty(Navigator.prototype, 'maxTouchPoints', { get: () => 5 });
    });
    await page.goto('./');
    const guide = page.getByRole('dialog', { name: 'Put it on your Home Screen' });
    await expect(guide).toContainText('don’t carry over to the Home Screen app');
    await guide.locator('[data-id="not-now"]').tap();
    await expect(guide).toBeHidden();
    await page.reload();
    await expect(page.locator('.tile').first()).toBeVisible();
    await page.waitForTimeout(400);
    await expect(guide).toBeHidden();
    // It can still be found.
    await page.locator('[data-id="settings"]').tap();
    await expect(page.getByRole('heading', { name: 'Add to the Home Screen' })).toBeVisible();
  });
});

test('with storage blocked the app says so and still plays', async ({ page }) => {
  await page.addInitScript(() => {
    IDBFactory.prototype.open = () => {
      throw new DOMException('blocked', 'SecurityError');
    };
  });
  await openHome(page);
  await expect(page.locator('.banner')).toContainText('isn’t letting the app save');
  await page.locator('[data-game="klondike"]').tap();
  await page.locator('[data-id="play"]').tap();
  await expect(page.locator('.stage .card')).toHaveCount(52);
  // Kept while the app is open.
  await page.locator('[data-id="home"]').tap();
  await expect(page.locator('[data-id="continue"]')).toBeVisible();
});

test('a damaged save is no obstacle to playing', async ({ page }) => {
  await openHome(page);
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        const open = indexedDB.open('games-drawer');
        open.onsuccess = () => {
          const tx = open.result.transaction('saves', 'readwrite');
          const save = { schema: 1, runId: 'x', gameId: 'klondike', seed: 1, options: {}, settingKey: 'draw-1', moves: ['nonsense'], state: { unreadable: true }, updatedAt: 1 };
          tx.objectStore('saves').put(save, 'klondike');
          tx.oncomplete = () => {
            open.result.close();
            resolve(null);
          };
        };
      }),
  );
  await page.goto('./#/play/klondike');
  await expect(page.locator('.toast.is-shown')).toContainText('couldn’t be opened again');
  await page.locator('[data-id="play"]').tap();
  await expect(page.locator('.stage .card')).toHaveCount(52);
});

test('with the device full, playing carries on and the player is told once', async ({ page }) => {
  // One tap is to count as one move, so safe cards mustn't also go up by themselves (G11, on by default).
  await openHome(page);
  await page.locator('[data-id="settings"]').tap();
  await page.getByRole('group', { name: 'Play safe cards for me' }).locator('[data-value="off"]').tap();
  await openDeal(page, 'klondike', 3);
  await page.evaluate(() => {
    IDBObjectStore.prototype.put = () => {
      throw new DOMException('full', 'QuotaExceededError');
    };
  });
  await page.locator('.card[data-pile="stock"][data-top]').tap();
  await expect(page.locator('.toast.is-shown')).toContainText('This device is full');
  await expect(page.locator('.game-status')).toHaveText('1 move');
});

for (const [width, height] of [[1180, 820], [820, 1180], [390, 844], [1440, 900]] as const) {
  test(`nothing scrolls sideways at ${width} x ${height}`, async ({ page }, info) => {
    test.skip(info.project.name !== 'landscape', 'sizes are set here');
    await page.setViewportSize({ width, height });
    await openHome(page);
    await noSidewaysScroll(page);
    for (const screen of ['settings', 'album', 'history', 'how-pieces-work']) {
      await page.goto(`./#/${screen}`);
      await expect(page.locator(`.screen-${screen}`)).toBeVisible();
      await noSidewaysScroll(page);
    }
    await page.goto('./#/play/klondike');
    await expect(page.locator('.start-panel')).toBeVisible();
    await noSidewaysScroll(page);
    await openDeal(page, 'klondike', 5, { draw: '3' });
    await noSidewaysScroll(page);
    const bars = page.locator('.actions .btn:visible, .game-bar .btn:visible');
    for (const button of await bars.all()) {
      const box = (await button.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
  });
}
