// Putting results and games straight into storage for the history and report browser tests.
import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { openHome, putGuideAway } from '../helpers/app';

/** Many entries in one transaction. */
export async function fill(page: Page, store: string, entries: [string, unknown][]): Promise<void> {
  await page.evaluate(
    ([name, items]) =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open('games-drawer');
        open.onsuccess = () => {
          const tx = open.result.transaction(name, 'readwrite');
          for (const [key, value] of items) tx.objectStore(name).put(value, key);
          tx.oncomplete = () => {
            open.result.close();
            resolve(null);
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    [store, entries] as const,
  );
}

/** The home screen on a first visit, with the welcome things out of the way for good. */
export async function ready(page: Page): Promise<void> {
  await openHome(page);
  await expect(page.locator('html.is-ready')).toBeAttached();
  await fill(page, 'settings', [['flags', { 'welcome-seen': true, 'home-screen-guide-seen': true }]]);
  await page.reload();
  await expect(page.locator('html.is-ready')).toBeAttached();
  await putGuideAway(page);
}

export async function screen(page: Page, address: string): Promise<void> {
  await page.goto(address);
  await expect(page.locator('html.is-ready')).toBeAttached();
}
