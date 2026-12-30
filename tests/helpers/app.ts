// Shared help for the browser tests. Everything here uses real pointer input: touches for taps and,
// because WebKit's test driver has no touch drag, the mouse for drags.
import { expect } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

/** Fails the test on any page error. Call before the first goto. */
export function watchForErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  return errors;
}

/** The home screen, with the first-visit guide put away if it appears. */
export async function openHome(page: Page): Promise<void> {
  await page.goto('./');
  await expect(page.getByRole('heading', { name: 'The Games Drawer' })).toBeVisible();
  await putGuideAway(page);
}

export async function putGuideAway(page: Page): Promise<void> {
  const later = page.locator('[data-id="not-now"]');
  if (await later.isVisible()) await later.tap();
}

/** Start one exact deal. Only works when that game has none in progress. */
export async function openDeal(page: Page, game: string, seed: number, options: Record<string, string> = {}): Promise<void> {
  const query = new URLSearchParams({ seed: String(seed), ...options });
  await page.goto(`./#/play/${game}?${query}`);
  await expect(page.locator('.stage .card').first()).toBeAttached();
  await settled(page);
}

/** Wait until no card is moving. */
export async function settled(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const cards = [...document.querySelectorAll('.stage .card')];
    return cards.length > 0 && cards.every((card) => card.getAnimations({ subtree: true }).every((a) => a.playState !== 'running'));
  });
}

/** The top card of a pile, or its empty place. */
export async function topOf(page: Page, pile: string): Promise<Locator> {
  const card = page.locator(`.card[data-pile="${pile}"][data-top]`);
  return (await card.count()) > 0 ? card : page.locator(`.slot[data-pile="${pile}"]`);
}

/** Tap the visible part of a card: its top strip, since others may lie over the rest. */
export async function tap(page: Page, target: Locator): Promise<void> {
  const box = (await target.boundingBox())!;
  await page.touchscreen.tap(box.x + box.width * 0.5, box.y + Math.min(9, box.height / 2));
}

/** Pick up a card by its top strip and let go over the middle of a pile. */
export async function drag(page: Page, from: Locator, to: Locator): Promise<void> {
  const a = (await from.boundingBox())!;
  const b = (await to.boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + 9);
  await page.mouse.down();
  await page.mouse.move((a.x + b.x) / 2 + a.width / 2, (a.y + b.y) / 2 + 20, { steps: 4 });
  await page.mouse.move(b.x + b.width / 2, b.y + 14, { steps: 4 });
  await page.mouse.up();
}

export async function noSidewaysScroll(page: Page): Promise<void> {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over).toBeLessThanOrEqual(0);
}

/** Read a value straight from the app's storage. */
export function stored<T>(page: Page, store: string, key?: string): Promise<T> {
  return page.evaluate(
    ([name, wanted]) =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open('games-drawer');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const table = open.result.transaction(name!).objectStore(name!);
          const request = wanted === undefined ? table.getAll() : table.get(wanted);
          request.onsuccess = () => {
            open.result.close();
            resolve(request.result);
          };
        };
      }),
    [store, key] as const,
  ) as Promise<T>;
}
