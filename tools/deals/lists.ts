// The nine lists of winnable deals, one for each game and setting, and how each one is solved.
import { replay } from '../../src/engine/engine';
import type { GameOptions, Move } from '../../src/engine/engine';
import type { SolitaireEngine } from '../../src/engine/solitaire';
import { klondikeEngine } from '../../src/games/klondike/engine/klondike';
import type { KlondikeState } from '../../src/games/klondike/engine/klondike';
import { spiderEngine } from '../../src/games/spider/engine/spider';
import type { SpiderState } from '../../src/games/spider/engine/spider';
import { freecellEngine } from '../../src/games/freecell/engine/freecell';
import type { FreeCellState } from '../../src/games/freecell/engine/freecell';
import { solve as solveFreeCell } from '../../src/games/freecell/engine/solver';
import { pyramidEngine } from '../../src/games/pyramid/engine/pyramid';
import type { PyramidState } from '../../src/games/pyramid/engine/pyramid';
import { solve as solvePyramid } from '../../src/games/pyramid/engine/solver';
import { solveKlondike } from './solve-klondike';
import { solveSpider } from './solve-spider';

export type GameName = 'klondike' | 'spider' | 'freecell' | 'pyramid';

export interface DealList {
  /** The bank's file name without ".json": `<game>.<setting key>`. */
  name: string;
  game: GameName;
  settingKey: string;
  options: GameOptions;
  /** Seeds are tried in turn from here. Each list has its own range, so no two lists share a layout. */
  first: number;
  /** How many proven deals the list holds. */
  size: number;
  engine: SolitaireEngine<any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  /** Moves that win this deal, or null if none was found within the search limit. */
  solve(seed: number): Move[] | null;
}

const engines = { klondike: klondikeEngine, spider: spiderEngine, freecell: freecellEngine, pyramid: pyramidEngine };

// The setting keys are those the manifests give; a test holds them to it. (The manifests draw pictures, so
// they can't be loaded outside the app's own build.)
function list(game: GameName, settingKey: string, options: GameOptions, first: number, size: number): DealList {
  const engine = engines[game] as SolitaireEngine<unknown>;
  const solveState = (state: unknown): Move[] | null => {
    if (game === 'klondike') return solveKlondike(state as KlondikeState, 100_000);
    if (game === 'spider') return solveSpider(state as SpiderState);
    if (game === 'freecell') return solveFreeCell(state as FreeCellState, 60_000);
    return solvePyramid(state as PyramidState, 2_000_000);
  };
  return {
    name: `${game}.${settingKey}`,
    game,
    settingKey,
    options,
    first,
    size,
    engine,
    solve: (seed) => solveState(engine.create(seed, options)),
  };
}

export const LISTS: DealList[] = [
  list('klondike', 'draw-1', { draw: '1' }, 10_001, 1000),
  list('klondike', 'draw-3', { draw: '3' }, 20_001, 1000),
  list('spider', 'suits-1', { suits: '1' }, 30_001, 1000),
  list('spider', 'suits-2', { suits: '2' }, 40_001, 1000),
  list('spider', 'suits-4', { suits: '4' }, 50_001, 1000),
  list('freecell', 'standard', {}, 60_001, 1000),
  list('pyramid', 'redeals-0', { redeals: '0' }, 70_001, 1000),
  list('pyramid', 'redeals-2', { redeals: '2' }, 80_001, 1000),
  list('pyramid', 'redeals-unlimited', { redeals: 'unlimited' }, 90_001, 1000),
];

export function listNamed(name: string): DealList {
  const found = LISTS.find((l) => l.name === name);
  if (!found) throw new Error(`There is no list called ${name}`);
  return found;
}

/** Does the real engine accept every move, and is the game won at the end of them? */
export function proves(list: DealList, seed: number, moves: readonly Move[]): boolean {
  try {
    const states = replay(list.engine, seed, list.options, moves);
    return list.engine.outcome(states[states.length - 1])?.won === true;
  } catch {
    return false;
  }
}
