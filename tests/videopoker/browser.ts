// Browser help for Video Poker: doing by touch what an engine move says, and putting a game into storage.
import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { SavedGame } from '../../src/contracts/result';
import type { Move } from '../../src/engine/engine';
import type { VideoPokerState } from '../../src/games/videopoker/engine/videopoker';
import { openHome, settled, stored, tap } from '../helpers/app';
import type { Played } from './players';

export const table = (page: Page) => page.locator('.game-root.videopoker');
export const save = (page: Page) => stored<SavedGame & { state: VideoPokerState; extra: { held: number[]; hinted: boolean } }>(page, 'saves', 'videopoker');
export const id = (page: Page, name: string) => page.locator(`.videopoker [data-id="${name}"]:visible`);
export const card = (page: Page, place: number) => page.locator(`.card[data-pile="h${place}"]`);

/** Wait until the table shows exactly this position and is still. */
export async function showing(page: Page, state: VideoPokerState): Promise<void> {
  if (state.phase === 'over') return;
  const root = table(page);
  await expect(root).toHaveAttribute('data-wait', state.phase);
  await expect(root).toHaveAttribute('data-coins', String(state.coins));
  await expect(root).toHaveAttribute('data-bet', String(state.bet));
  await expect(root).toHaveAttribute('data-hand', String(state.hands));
  await settled(page);
}

/** Do by touch what an engine move says. */
export async function touch(page: Page, move: Move, before: VideoPokerState): Promise<void> {
  if (move === 'coin') await (before.bet === 0 ? id(page, 'bank') : id(page, 'add')).tap();
  else if (move.startsWith('draw:')) {
    // Turn about: one card is held by tapping it, the next by its button.
    for (const [n, place] of [...move.slice(5).replace('-', '')].map(Number).entries()) {
      if (n % 2 === 0) await tap(page, card(page, place));
      else await id(page, `hold-${place + 1}`).tap();
      await expect(id(page, `hold-${place + 1}`)).toHaveAttribute('aria-pressed', 'true');
    }
    await id(page, 'draw').tap();
  } else if (move === 'finish') {
    if (before.phase === 'won') await id(page, 'finish-now').tap();
    else await page.locator('.actions [data-id="finish"]').tap();
  } else await id(page, move).tap();
}

/** Play moves `from` to `to` of a game by touch. */
export async function play(page: Page, game: Played, from = 0, to = game.moves.length): Promise<void> {
  for (let i = from; i < to; i++) {
    await touch(page, game.moves[i]!, game.states[i]!);
    await showing(page, game.states[i + 1]!);
  }
}

/** Put a game into storage as if it had been left after `upTo` moves, and open it. */
export async function openAt(page: Page, game: Played, upTo: number): Promise<void> {
  await openHome(page);
  await page.evaluate(
    async ({ seed, moves, state }) => {
      const now = Date.now();
      const saved = {
        schema: 1, runId: `test-${seed}-${moves.length}`, gameId: 'videopoker', seed, options: {}, settingKey: 'standard', knownWinnable: false,
        engineVersion: 1, moves, state, extra: { held: [], hinted: false }, startedAt: now, updatedAt: now, activeMs: 400_000, playMs: 400_000,
      };
      await new Promise((resolve, reject) => {
        const open = indexedDB.open('games-drawer');
        open.onsuccess = () => {
          const tx = open.result.transaction(['saves'], 'readwrite');
          tx.objectStore('saves').put(saved, 'videopoker');
          tx.oncomplete = () => {
            open.result.close();
            resolve(null);
          };
          tx.onerror = reject;
        };
      });
    },
    { seed: game.seed, moves: game.moves.slice(0, upTo), state: game.states[upTo]! },
  );
  await page.goto('./#/play/videopoker');
  await showing(page, game.states[upTo]!);
}
