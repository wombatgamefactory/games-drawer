// Setting up the browser tests: rewards states and games part-way through, put straight into storage.
import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { klondikeEngine } from '../../src/games/klondike/engine/klondike';
import { pieceOrder } from '../../src/rewards/engine/picture';
import type { Subject } from '../../src/rewards/engine/picture';
import { fresh } from '../../src/rewards/engine/state';
import type { State } from '../../src/rewards/engine/state';
import { readFileSync } from 'node:fs';
import { openHome, putGuideAway } from '../helpers/app';

interface Starter {
  id: string;
  width: number;
  height: number;
  subject?: Subject;
  file: string;
  caption?: string;
}
export const starters = JSON.parse(readFileSync('public/starter/list.json', 'utf8')) as Starter[];

/** A state with `finished` starter pictures in the album and the next one `count` pieces along. */
export function stateWith(count: number, finished = 0, extra: Partial<State> = {}): State {
  const picture = starters[finished]!;
  const today = new Date().toISOString().slice(0, 10);
  return {
    ...fresh(),
    welcomePaid: true,
    lastOpenDate: today,
    knownPhotoIds: starters.map((s) => s.id),
    seenGames: ['klondike'],
    current: { photoId: picture.id, round: 1, order: pieceOrder(picture.id, 1, picture.width, picture.height, picture.subject), count, width: picture.width, height: picture.height },
    album: starters.slice(0, finished).map((s, i) => ({ photoId: s.id, firstDoneDate: `2026-12-${String(2 + i * 3).padStart(2, '0')}`, round: 1, firstSeq: i + 1, lastSeq: i + 1 })),
    seq: finished,
    ...extra,
  };
}

/** How many finished pictures most tests put in the album: a few, however long the list is. */
export const FEW = Math.min(3, starters.length - 1);

/** Every picture finished once and the first one come round again, `count` pieces along (RW27). */
export function secondRound(count: number, extra: Partial<State> = {}): State {
  const state = stateWith(count, starters.length - 1);
  const first = starters[0]!;
  const last = starters.at(-1)!;
  return {
    ...state,
    album: [...state.album, { photoId: last.id, firstDoneDate: '2026-12-29', round: 1, firstSeq: starters.length, lastSeq: starters.length }],
    seq: starters.length,
    current: { photoId: first.id, round: 2, order: pieceOrder(first.id, 2, first.width, first.height, first.subject), count, width: first.width, height: first.height },
    ...extra,
  };
}

export async function put(page: Page, store: string, key: string, value: unknown): Promise<void> {
  await page.evaluate(
    ([name, wanted, item]) =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open('games-drawer');
        open.onsuccess = () => {
          const tx = open.result.transaction(name as string, 'readwrite');
          tx.objectStore(name as string).put(item, wanted as string);
          tx.oncomplete = () => {
            open.result.close();
            resolve(null);
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    [store, key, value] as const,
  );
}

export async function cardReady(page: Page): Promise<void> {
  await expect(page.locator('.rewards-card[data-ready] .rewards-jigsaw')).toBeVisible();
}

export async function home(page: Page): Promise<void> {
  await openHome(page);
  await cardReady(page);
}

/** The home screen as it looks with this state stored. */
export async function homeWith(page: Page, state: State): Promise<void> {
  await home(page);
  await put(page, 'rewards', 'state', state);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'The Games Drawer' })).toBeVisible();
  await putGuideAway(page);
}

/**
 * A game of Klondike left one move in, after ten minutes' play: dealing again ends it early, which
 * earns 3 for the time, plus whatever else applies.
 */
export async function leftGame(page: Page, seed = 7): Promise<void> {
  const state = klondikeEngine.create(seed, { draw: '1' });
  const moved = klondikeEngine.apply(state, 'stock');
  if (!moved.ok) throw new Error(moved.reason);
  const now = Date.now();
  await put(page, 'saves', 'klondike', {
    schema: 1, runId: `left-${seed}-${now}`, gameId: 'klondike', seed, options: { draw: '1' }, settingKey: 'draw-1', knownWinnable: false,
    engineVersion: klondikeEngine.version, moves: ['stock'], state: moved.state, startedAt: now, updatedAt: now, activeMs: 600_000, playMs: 600_000,
  });
}

/** Open the left game and deal another, which shows the end panel. */
export async function endLeftGame(page: Page): Promise<void> {
  await page.locator('[data-game="klondike"]').tap();
  await expect(page.locator('.stage .card')).toHaveCount(52);
  await page.locator('[data-id="new-game"]').tap();
  await page.locator('[data-id="new"]').tap();
  await expect(page.getByRole('heading', { name: 'All done.' })).toBeVisible();
}
