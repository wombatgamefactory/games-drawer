// How the shell treats a two-sided game. The toy game stands in for Cribbage, so this doesn't depend on
// whether the real one is built.
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { GameResult } from '../../src/contracts/result';
import { openHome, settled, stored } from '../helpers/app';

test.beforeEach(async ({ page }) => {
  const js = (body: string) => ({ contentType: 'text/javascript', body });
  await page.route('**/src/games/cribbage/manifest.ts*', (route) =>
    route.fulfill(
      js(`import { manifest as model } from '/games-drawer/src/games/klondike/manifest.ts';
        export const manifest = { ...model, id: 'cribbage', name: 'Toy game', status: 'ready', kind: 'opponent', options: [], winnableDeals: false,
          settingKey: () => 'standard', settingLabel: () => 'Standard' };`),
    ),
  );
  await page.route('**/src/games/cribbage/index.ts*', (route) =>
    route.fulfill(
      js(`import { demoEngine } from '/games-drawer/src/dev/demo-engine.ts';
        import { mountDemo } from '/games-drawer/src/dev/demo-game.ts';
        import { manifest } from './manifest.ts';
        export const game = { manifest, engine: { ...demoEngine, id: 'cribbage' }, mount: mountDemo };`),
    ),
  );
});

const myTurn = async (page: Page) => {
  await expect(page.locator('.prompt')).toHaveText('Your turn: play a card');
  await settled(page);
};
const playOne = async (page: Page) => {
  await myTurn(page);
  await page.locator('.card[data-pile="south"]').first().tap();
};

test('leaving a two-sided game for a new one asks first (RW30), and it counts as ended early', async ({ page }) => {
  await openHome(page);
  await page.locator('[data-game="cribbage"]').tap();
  await page.locator('[data-id="play"]').tap();
  await playOne(page);
  await page.locator('[data-id="new-game"]').tap();
  const dialog = page.getByRole('dialog', { name: 'Start a new game?' });
  await expect(dialog).toContainText('This one won’t bring any pieces.');
  await dialog.getByRole('button', { name: 'Keep playing' }).tap();
  expect(await stored<GameResult[]>(page, 'results')).toEqual([]);
  await page.locator('[data-id="new-game"]').tap();
  await dialog.getByRole('button', { name: 'Start new' }).tap();
  await expect.poll(() => stored<GameResult[]>(page, 'results')).toHaveLength(1);
  expect((await stored<GameResult[]>(page, 'results'))[0]).toMatchObject({ gameId: 'cribbage', ending: 'early' });
});

test('closing in the middle of a trick resumes there, and the game runs to its end', async ({ page }) => {
  await openHome(page);
  await page.locator('[data-game="cribbage"]').tap();
  await page.locator('[data-id="play"]').tap();
  await myTurn(page);
  const hand = await page.locator('.card[data-pile="south"]').evaluateAll((cards) => cards.map((c) => c.getAttribute('data-card')).sort());
  const played = await page.locator('.card[data-pile^="play-"]').count();
  await page.reload();
  await myTurn(page);
  expect(await page.locator('.card[data-pile="south"]').evaluateAll((cards) => cards.map((c) => c.getAttribute('data-card')).sort())).toEqual(hand);
  expect(await page.locator('.card[data-pile^="play-"]').count()).toBe(played);
  for (let i = 0; i < 5; i++) await playOne(page);
  await expect(page.getByRole('heading', { name: /^(You won\. Well done\.|Good game\.)$/ })).toBeVisible();
  const [result] = await stored<GameResult[]>(page, 'results');
  expect(['won', 'natural']).toContain(result!.ending);
  expect(result!.measures).toHaveProperty('tricks');
});
