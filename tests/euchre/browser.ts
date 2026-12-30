// Shared help for the Euchre browser tests.
import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { SavedGame } from '../../src/contracts/result';
import { chooseMove } from '../../src/games/euchre/engine/ai';
import { euchreEngine } from '../../src/games/euchre/engine/euchre';
import type { EuchreState } from '../../src/games/euchre/engine/euchre';
import { viewFor } from '../../src/games/euchre/engine/view';
import { openHome, settled, stored, tap } from '../helpers/app';

export const table = (page: Page) => page.locator('.game-root.euchre');
export const save = (page: Page) => stored<SavedGame & { state: EuchreState }>(page, 'saves', 'euchre');

/** Wait until the table wants something from the player; says what. */
export async function waiting(page: Page): Promise<'bid' | 'discard' | 'play' | 'next'> {
  await expect(table(page)).toHaveAttribute('data-wait', /bid|discard|play|next/, { timeout: 90_000 });
  await settled(page);
  return (await table(page).getAttribute('data-wait')) as 'bid';
}

/** Do by touch what an engine move says. */
export async function touch(page: Page, move: string): Promise<void> {
  const [, ...words] = move.split(':');
  const card = (id: string) => page.locator(`.card[data-pile="south"][data-card="${id}"]`);
  if (move === 'next') await page.locator('.euchre-panel [data-id="next"]').tap();
  else if (words[0] === 'discard') {
    await tap(page, card(words[1]!));
    await page.locator('.euchre-panel [data-id="discard"]').tap();
  } else if (['pass', 'order', 'alone', 'call'].includes(words[0]!)) {
    await page.locator(`.euchre-panel [data-id="${words.join('-')}"]`).tap();
  } else await tap(page, card(words[0]!));
}

/** The player's turn, played as a Medium computer would play it. Returns the move made. */
export async function takeTurn(page: Page): Promise<string> {
  const wanted = await waiting(page);
  const before = await save(page);
  const move = wanted === 'next' ? 'next' : chooseMove(viewFor(before.state, 0), 'medium');
  await touch(page, move);
  return move;
}

/** Play as the computers would until a position fits. */
export function findPosition(fits: (state: EuchreState, moves: string[]) => boolean, from = 1): { seed: number; moves: string[]; state: EuchreState } {
  for (let seed = from; seed < from + 3000; seed++) {
    let state = euchreEngine.create(seed, {});
    const moves: string[] = [];
    while (moves.length < 120 && !euchreEngine.outcome(state)) {
      if (fits(state, moves)) return { seed, moves, state };
      const move = state.phase === 'trickDone' ? 'clear' : state.phase === 'handDone' ? 'next' : chooseMove(viewFor(state, state.turn), 'medium');
      const applied = euchreEngine.apply(state, move);
      if (!applied.ok) throw new Error(applied.reason);
      state = applied.state;
      moves.push(move);
    }
  }
  throw new Error('No such position found');
}

/** Put a game into storage part-way through, as if it had been left there, and open it. */
export async function openAt(page: Page, game: { seed: number; moves: string[]; state: EuchreState }, speed = 'normal'): Promise<void> {
  await openHome(page);
  await page.evaluate(
    async ({ seed, moves, state, speed }) => {
      const now = Date.now();
      const saved = {
        schema: 1, runId: `test-${seed}`, gameId: 'euchre', seed, options: { level: 'medium' }, settingKey: 'medium', knownWinnable: false,
        engineVersion: 1, moves, state, extra: { touched: true }, startedAt: now, updatedAt: now, activeMs: 65_000, playMs: 64_000,
      };
      await new Promise((resolve, reject) => {
        const open = indexedDB.open('games-drawer');
        open.onsuccess = () => {
          const tx = open.result.transaction(['saves', 'settings'], 'readwrite');
          tx.objectStore('saves').put(saved, 'euchre');
          tx.objectStore('settings').put({ speed }, 'app');
          tx.oncomplete = () => {
            open.result.close();
            resolve(null);
          };
          tx.onerror = reject;
        };
      });
    },
    { ...game, speed },
  );
  await page.goto('./#/play/euchre');
  // Let the game arrive first: a reload while its code is still loading is reported as an error.
  await settled(page);
  // Settings are read once at start-up.
  await page.reload();
  await settled(page);
}
