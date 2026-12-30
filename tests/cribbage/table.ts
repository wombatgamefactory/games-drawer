// Browser help for the Cribbage table: taking a turn by touch and putting a game into storage.
import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { cribbageEngine } from '../../src/games/cribbage/engine/cribbage';
import type { CribbageState } from '../../src/games/cribbage/engine/cribbage';
import { openHome, settled, tap } from '../helpers/app';
import { autoMove } from './helpers';

/** Wait until the table wants a touch (or the game has ended) and nothing is moving. */
export async function ready(page: Page): Promise<void> {
  await page.waitForFunction(() => document.querySelector('.cribbage-over[data-ready="true"]') !== null || document.querySelector('.dialog-end') !== null, undefined, {
    timeout: 60_000,
  });
  await settled(page);
}

export type Turn = 'end' | 'cut' | 'deal' | 'discard' | 'starter' | 'play' | 'guess' | 'count';

export function whatNow(page: Page): Promise<Turn> {
  return page.evaluate(() => {
    const has = (selector: string) => {
      const found = document.querySelector<HTMLElement>(selector);
      return found !== null && found.closest('[hidden]') === null;
    };
    if (has('.dialog-end')) return 'end';
    if (has('[data-guess]')) return 'guess';
    if (has('.cribbage-panel [data-id="next"]')) return 'count';
    if (has('.cribbage-dock [data-id="cut"]')) return 'cut';
    if (has('.cribbage-dock [data-id="deal"]')) return 'deal';
    if (has('.cribbage-dock [data-id="discard"]')) return 'discard';
    if (has('[data-id="cut-pack"]')) return 'starter';
    return 'play';
  });
}

export const hand = (page: Page) => page.locator('.card[data-pile="hand"]');

/** One touch, or the few that make one move. */
export async function takeTurn(page: Page): Promise<Turn> {
  await ready(page);
  const turn = await whatNow(page);
  if (turn === 'end') return turn;
  if (turn === 'cut' || turn === 'deal') await page.locator(`[data-id="${turn}"]`).tap();
  else if (turn === 'guess') await page.locator('[data-guess="8"]').tap();
  else if (turn === 'count') await page.locator('[data-id="next"]').tap();
  else if (turn === 'starter') await page.locator('[data-id="cut-pack"]').tap();
  else if (turn === 'discard') {
    await tap(page, hand(page).locator('nth=0'));
    await tap(page, hand(page).locator('nth=1'));
    await page.locator('[data-id="discard"]').tap();
  } else await tap(page, page.locator('.card[data-pile="hand"]:not(.is-dim)').first());
  return turn;
}

/** A position reached by two computer players, for dropping into the middle of a game. */
export function positionWhere(seed: number, wanted: (state: CribbageState) => boolean): { state: CribbageState; moves: string[] } {
  let state = cribbageEngine.create(seed, { level: 'medium' });
  const moves: string[] = [];
  while (!wanted(state)) {
    if (cribbageEngine.outcome(state)) throw new Error(`seed ${seed}: no such position`);
    const move = autoMove(state, { player: 'medium', opponent: 'medium' }, seed, moves.length);
    const applied = cribbageEngine.apply(state, move);
    if (!applied.ok) throw new Error(applied.reason);
    state = applied.state;
    moves.push(move);
  }
  return { state, moves };
}

/** Put a game into storage part-way through, as if it had been left there, and open it. */
export async function leaveAt(page: Page, at: { state: CribbageState; moves: string[] }, options: Record<string, string> = {}): Promise<void> {
  await openHome(page);
  await page.evaluate(
    async ({ state, moves, options }) => {
      const now = Date.now();
      const save = {
        schema: 1, runId: `test-${state.seed}`, gameId: 'cribbage', seed: state.seed, options: { level: 'medium', count: 'off', ...options },
        settingKey: 'medium', knownWinnable: false, engineVersion: 1, moves, state, extra: { touched: true },
        startedAt: now, updatedAt: now, activeMs: 300_000, playMs: 300_000,
      };
      await new Promise((resolve, reject) => {
        const open = indexedDB.open('games-drawer');
        open.onsuccess = () => {
          const tx = open.result.transaction('saves', 'readwrite');
          tx.objectStore('saves').put(save, 'cribbage');
          tx.oncomplete = () => {
            open.result.close();
            resolve(null);
          };
          tx.onerror = reject;
        };
      });
    },
    { ...at, options },
  );
  await page.goto('./#/play/cribbage');
  await expect(page.locator('.cribbage-board')).toBeVisible();
  await ready(page);
}

/** Where every card lies, the scores and the count: what "resumed exactly" means. */
export function picture(page: Page): Promise<string> {
  return page.evaluate(() => {
    const cards = [...document.querySelectorAll('.stage .card')]
      .filter((c) => !c.classList.contains('is-gone') && c.getAttribute('data-pile') !== 'deck')
      .map((c) => `${c.getAttribute('data-card')} ${c.getAttribute('data-pile')} ${c.getAttribute('data-index')}`)
      .sort();
    const board = document.querySelector<HTMLElement>('.cribbage-board')!;
    const pegs = [...board.querySelectorAll('.cribbage-peg')].map((p) => p.getAttribute('data-hole')).sort();
    const words = [...document.querySelectorAll<HTMLElement>('.cribbage-dock, .cribbage-panel, .cribbage-count')].filter((e) => !e.hidden).map((e) => e.textContent);
    return JSON.stringify({ cards, pegs, words, you: board.dataset.player, them: board.dataset.opponent });
  });
}
