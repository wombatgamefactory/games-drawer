// In WebKit: every solitaire setting deals from its list, nothing repeats until the list is used up, and
// "Any deal" in Settings deals at random and says so.
import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { openHome, stored, watchForErrors } from '../helpers/app';

const SETTINGS = [
  ['klondike', 'draw-1', '1'],
  ['klondike', 'draw-3', '3'],
  ['spider', 'suits-1', '1'],
  ['spider', 'suits-2', '2'],
  ['spider', 'suits-4', '4'],
  ['freecell', 'standard', null],
  ['pyramid', 'redeals-0', '0'],
  ['pyramid', 'redeals-2', '2'],
  ['pyramid', 'redeals-unlimited', 'unlimited'],
] as const;

const bank = (name: string): number[] => (JSON.parse(readFileSync(`src/deals/banks/${name}.json`, 'utf8')) as { seeds: number[] }).seeds;

const table = (page: Page) => page.locator('.game-root');

/** The seed now on the table, once it has been dealt and saved. */
async function seedOnTable(page: Page, game: string): Promise<number> {
  await expect(page.locator('.stage .card').first()).toBeAttached();
  const seed = Number(await table(page).getAttribute('data-seed'));
  await expect.poll(async () => (await stored<{ seed: number } | undefined>(page, 'saves', game))?.seed).toBe(seed);
  return seed;
}

async function newDeal(page: Page, game: string): Promise<number> {
  const before = (await table(page).getAttribute('data-run'))!;
  await page.locator('[data-id="new-game"]').tap();
  await page.getByRole('dialog').locator('[data-id="new"]').tap();
  await expect(table(page)).not.toHaveAttribute('data-run', before);
  return seedOnTable(page, game);
}

function markUsed(page: Page, key: string, seeds: number[]): Promise<void> {
  return page.evaluate(
    ([name, used]) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('games-drawer');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction('deals', 'readwrite');
          tx.objectStore('deals').put(used, name);
          tx.oncomplete = () => {
            open.result.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    [key, seeds] as const,
  );
}

const knownWinnable = async (page: Page, game: string) => (await stored<{ knownWinnable: boolean }>(page, 'saves', game)).knownWinnable;

for (const [game, setting, value] of SETTINGS) {
  test(`${game} ${setting}: deals from its list, then any deal`, async ({ page }) => {
    const errors = watchForErrors(page);
    const key = `${game}.${setting}`;
    const seeds = bank(key);
    const gentlest = seeds.slice(0, 25);

    await openHome(page);
    await page.locator(`[data-game="${game}"]`).tap();
    if (value !== null) await page.locator(`[data-value="${value}"]`).tap();
    await page.locator('[data-id="play"]').tap();

    const first = await seedOnTable(page, game);
    expect(gentlest).toContain(first);
    expect(await knownWinnable(page, game)).toBe(true);
    const second = await newDeal(page, game);
    expect(gentlest.concat(seeds[25]!)).toContain(second);
    expect(second).not.toBe(first);
    expect(await stored<number[]>(page, 'deals', key)).toEqual([first, second]);

    // All but two used: those two come, once each, and only then does the list start again.
    const left = seeds.slice(-2);
    await markUsed(page, key, seeds.slice(0, -2));
    const third = await newDeal(page, game);
    const fourth = await newDeal(page, game);
    expect([third, fourth].sort()).toEqual([...left].sort());
    expect(await stored<number[]>(page, 'deals', key)).toHaveLength(seeds.length);
    expect(gentlest).toContain(await newDeal(page, game));
    expect(await stored<number[]>(page, 'deals', key)).toHaveLength(1);

    // Any deal.
    await page.locator('[data-id="menu"]').tap();
    await page.locator('[data-id="settings"]').tap();
    const settings = page.getByRole('dialog');
    await expect(settings.locator('[data-value="winnable"]')).toHaveAttribute('aria-checked', 'true');
    await expect(settings).toContainText('Every deal has a way to win');
    await expect(settings).toContainText('Some can’t be won');
    await settings.locator('[data-value="any"]').tap();
    await expect(settings.locator('[data-value="any"]')).toHaveAttribute('aria-checked', 'true');
    await expect(settings.locator('[data-value="winnable"]')).toHaveAttribute('aria-checked', 'false');
    await settings.locator('[data-id="close"]').tap();
    const random = await newDeal(page, game);
    expect(seeds).not.toContain(random);
    expect(await knownWinnable(page, game)).toBe(false);
    // An "any deal" uses nothing up.
    expect(await stored<number[]>(page, 'deals', key)).toHaveLength(1);
    expect(errors).toEqual([]);
  });
}
