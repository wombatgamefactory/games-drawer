// Computer against computer: both seats are played by the game's own players, through the engine.
import { createRng, rngFor } from '../../src/engine/rng';
import { chooseMove, WEIGHTS } from '../../src/games/yacht/engine/ai';
import type { Level, Weights } from '../../src/games/yacht/engine/ai';
import { viewFor } from '../../src/games/yacht/engine/view';
import { applyYacht, createYacht, scoreOf, winnerOf } from '../../src/games/yacht/engine/yacht';
import type { Seat, YachtState } from '../../src/games/yacht/engine/yacht';

export interface Played {
  state: YachtState;
  moves: string[];
  states: YachtState[];
}

export function playGame(seed: number, levels: Record<Seat, Level>, first?: Seat, keepStates = false, weights: Weights = WEIGHTS): Played {
  let state = createYacht(seed);
  const moves: string[] = [];
  const states = keepStates ? [state] : [];
  const apply = (move: string) => {
    const applied = applyYacht(state, move);
    if (!applied.ok) throw new Error(`${move} refused: ${applied.reason}`);
    state = applied.state;
    moves.push(move);
    if (keepStates) states.push(state);
  };
  if (first) apply(`first:${first}`);
  for (let i = 0; state.phase !== 'over'; i++) {
    if (i > 600) throw new Error('A game that never ends');
    const seat = state.turn;
    apply(chooseMove(viewFor(state, seat), levels[seat], rngFor(seed, 'ai', state.throwNo), weights));
  }
  return { state, moves, states };
}

export interface Series {
  games: number;
  /** Games won by the first named level. */
  won: number;
  averages: [number, number];
  highest: number;
}

/** `a` against `b`, each going first in turn. */
export function series(a: Level, b: Level, games: number, from = 1): Series {
  let won = 0;
  let sumA = 0;
  let sumB = 0;
  let highest = 0;
  for (let i = 0; i < games; i++) {
    const seed = from + i;
    const { state } = playGame(seed, { player: a, computer: b }, i % 2 === 0 ? 'player' : 'computer');
    if (winnerOf(state) === 'player') won += 1;
    sumA += scoreOf(state, 'player');
    sumB += scoreOf(state, 'computer');
    highest = Math.max(highest, scoreOf(state, 'player'), scoreOf(state, 'computer'));
  }
  return { games, won, averages: [sumA / games, sumB / games], highest };
}

export const someSeed = (n: number): number => createRng(n).int(1_000_000_000);
