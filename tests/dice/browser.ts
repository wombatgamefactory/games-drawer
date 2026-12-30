// Browser help for the two dice games.
import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { SavedGame } from '../../src/contracts/result';
import { openHome, stored } from '../helpers/app';

export const root = (page: Page, game: string) => page.locator(`.game-root.${game}`);

/** Wait until the table is waiting for the player, or the game is over. */
export async function ready(page: Page, game: string): Promise<void> {
  await expect(page.locator(`.game-root.${game}[data-ready="true"], .dialog-end`).first()).toBeVisible({ timeout: 60_000 });
}

export const save = async <S>(page: Page, game: string) => (await stored<SavedGame & { state: S }>(page, 'saves', game));

/** Nothing left of a tumble or a pop: for looking at, and for screenshots. */
export async function still(page: Page): Promise<void> {
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getComputedTiming().iterations === Infinity));
}

export async function setSpeed(page: Page, speed: 'quick' | 'normal' | 'relaxed'): Promise<void> {
  await openHome(page);
  await page.locator('[data-id="settings"]').tap();
  await page.locator(`[data-value="${speed}"]`).tap();
}

export async function open(page: Page, game: string, seed: number, level = 'medium'): Promise<void> {
  await page.goto(`./#/play/${game}?seed=${seed}&level=${level}`);
  await ready(page, game);
}

/** Put a game into storage as if it had been left at this position, and open it. */
export async function openAt(page: Page, game: string, state: unknown, moves: string[], level = 'medium'): Promise<void> {
  await openHome(page);
  await page.evaluate(
    async ({ game, state, moves, level }) => {
      const now = Date.now();
      const saved = {
        schema: 1, runId: `test-${moves.length}-${now}`, gameId: game, seed: (state as { seed: number }).seed, options: { level }, settingKey: level,
        knownWinnable: false, engineVersion: 1, moves, state, extra: { touched: true }, startedAt: now, updatedAt: now, activeMs: 400_000, playMs: 400_000,
      };
      await new Promise((resolve, reject) => {
        const request = indexedDB.open('games-drawer');
        request.onsuccess = () => {
          const tx = request.result.transaction(['saves'], 'readwrite');
          tx.objectStore('saves').put(saved, game);
          tx.oncomplete = () => {
            request.result.close();
            resolve(null);
          };
          tx.onerror = reject;
        };
      });
    },
    { game, state, moves, level },
  );
  await page.goto(`./#/play/${game}`);
  await ready(page, game);
}

/** Every visible button is big enough, and on the screen from side to side. */
export async function bigEnough(page: Page, width: number): Promise<void> {
  for (const button of await page.locator('button:visible:enabled').all()) {
    const box = (await button.boundingBox())!;
    const what = await button.evaluate((b) => b.outerHTML.slice(0, 90));
    expect(Math.round(box.height), what).toBeGreaterThanOrEqual(44);
    expect(Math.round(box.width), what).toBeGreaterThanOrEqual(44);
    expect(box.x, what).toBeGreaterThanOrEqual(-0.5);
    expect(box.x + box.width, what).toBeLessThanOrEqual(width + 0.5);
  }
}

export const SIZES = [
  [1180, 820],
  [820, 1180],
  [390, 844],
  [1440, 900],
] as const;
