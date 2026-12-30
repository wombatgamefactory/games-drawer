// All ten games. Complete: building a game means replacing the files in its own folder, never
// touching this one. The manifests load at start-up; the games themselves load when first opened.
import type { GameId, GameManifest, GameModule } from '../contracts/game';
import { manifest as cribbage } from './cribbage/manifest';
import { manifest as euchre } from './euchre/manifest';
import { manifest as fourrows } from './fourrows/manifest';
import { manifest as freecell } from './freecell/manifest';
import { manifest as klondike } from './klondike/manifest';
import { manifest as pyramid } from './pyramid/manifest';
import { manifest as spider } from './spider/manifest';
import { manifest as sudoku } from './sudoku/manifest';
import { manifest as videopoker } from './videopoker/manifest';
import { manifest as yacht } from './yacht/manifest';

/**
 * App stores give simulated gambling an adult rating. Set this to false to leave Video Poker out of a
 * build: no tile, no route and none of the game's code. Nothing else needs to change.
 */
const VIDEO_POKER = true as boolean;

/** In home-screen order. */
export const GAMES: readonly GameManifest[] = [klondike, spider, freecell, pyramid, cribbage, euchre, sudoku, ...(VIDEO_POKER ? [videopoker] : []), yacht, fourrows];

/** A game left out of this build (there may still be a save of it) reads as not ready. */
export const manifestOf = (id: GameId): GameManifest => GAMES.find((game) => game.id === id) ?? { ...klondike, id, status: 'coming-soon' };

const LOADERS: Partial<Record<GameId, () => Promise<{ game: unknown }>>> = {
  klondike: () => import('./klondike/index'),
  spider: () => import('./spider/index'),
  freecell: () => import('./freecell/index'),
  pyramid: () => import('./pyramid/index'),
  cribbage: () => import('./cribbage/index'),
  euchre: () => import('./euchre/index'),
  sudoku: () => import('./sudoku/index'),
  ...(VIDEO_POKER ? { videopoker: () => import('./videopoker/index') } : {}),
  yacht: () => import('./yacht/index'),
  fourrows: () => import('./fourrows/index'),
};

export async function loadGame(id: GameId): Promise<GameModule> {
  return (await LOADERS[id]!()).game as GameModule;
}
