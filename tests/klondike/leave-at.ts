// Puts a game into storage part-way through, as if it had been left there, and opens it.
import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { replay } from '../../src/engine/engine';
import type { Engine, GameOptions } from '../../src/engine/engine';
import { freecellEngine } from '../../src/games/freecell/engine/freecell';
import { klondikeEngine } from '../../src/games/klondike/engine/klondike';
import { pyramidEngine } from '../../src/games/pyramid/engine/pyramid';
import { openHome, settled, stored } from '../helpers/app';

const ENGINES = { klondike: klondikeEngine, freecell: freecellEngine, pyramid: pyramidEngine } as const;
const KEYS = { klondike: (o: GameOptions) => `draw-${o.draw}`, freecell: () => 'standard', pyramid: (o: GameOptions) => `redeals-${o.redeals}` };

export async function leaveAt(
  page: Page,
  gameId: keyof typeof ENGINES,
  seed: number,
  options: Record<string, string>,
  moves: string[],
  /** A made-up position to open instead of the one the moves lead to. */
  made?: unknown,
): Promise<void> {
  await openHome(page);
  const state = made ?? replay(ENGINES[gameId] as Engine<unknown>, seed, options, moves).at(-1)!;
  const now = Date.now();
  const save = {
    schema: 1, runId: `test-${seed}`, gameId, seed, options, settingKey: KEYS[gameId](options), knownWinnable: false, engineVersion: 1,
    moves, state, startedAt: now, updatedAt: now, activeMs: 65_000, playMs: 64_000,
  };
  await page.evaluate(
    ([key, value]) =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open('games-drawer');
        open.onsuccess = () => {
          const tx = open.result.transaction('saves', 'readwrite');
          tx.objectStore('saves').put(value, key);
          tx.oncomplete = () => {
            open.result.close();
            resolve(null);
          };
          tx.onerror = reject;
        };
      }),
    [gameId, save] as const,
  );
  await page.goto(`./#/play/${gameId}`);
  // Let the game arrive first: a reload while its code is still loading is reported as an error.
  await settled(page);
  await page.reload();
  await settled(page);
}

/** G11 off, for tests that replay recorded games move by move: play is then as it was before G11. */
export async function safePlaysOff(page: Page): Promise<void> {
  await openHome(page);
  await page.locator('[data-id="settings"]').tap();
  await page.getByRole('group', { name: 'Play safe cards for me' }).locator('[data-value="off"]').tap();
  await expect.poll(async () => (await stored<{ safeCards?: boolean } | undefined>(page, 'settings', 'app'))?.safeCards).toBe(false);
}
