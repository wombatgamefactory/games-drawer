// Computer against computer: both seats are played by the game's own players, through the engine.
import { rngFor } from '../../src/engine/rng';
import { chooseMove, WEIGHTS } from '../../src/games/fourrows/engine/ai';
import type { Level, Weights } from '../../src/games/fourrows/engine/ai';
import { applyFourRows, createFourRows, scoreOf, winnerOf } from '../../src/games/fourrows/engine/fourrows';
import type { FourRowsState, Seat } from '../../src/games/fourrows/engine/fourrows';
import { viewFor } from '../../src/games/fourrows/engine/view';

export interface Played {
  state: FourRowsState;
  moves: string[];
  states: FourRowsState[];
}

/** The player's seat answers to the same judgement, its step 1 move written with its own letter. */
export function moveFor(state: FourRowsState, seat: Seat, level: Level, weights: Weights = WEIGHTS): string {
  if (state.phase === 'throw') return 'throw';
  const rng = rngFor(state.seed, 'ai', seat, state.throwNo, state.phase);
  const move = chooseMove(viewFor(state, seat), level, rng, weights);
  return seat === 'player' ? move.replace(/^o:/, 'p:') : move;
}

export function playGame(
  seed: number,
  levels: Record<Seat, Level>,
  first?: Seat,
  keepStates = false,
  weights: Partial<Record<Seat, Weights>> = {},
): Played {
  let state = createFourRows(seed);
  const moves: string[] = [];
  const states = keepStates ? [state] : [];
  const apply = (move: string) => {
    const applied = applyFourRows(state, move);
    if (!applied.ok) throw new Error(`${move} refused: ${applied.reason}`);
    state = applied.state;
    moves.push(move);
    if (keepStates) states.push(state);
  };
  if (first) apply(`first:${first}`);
  for (let i = 0; state.phase !== 'over'; i++) {
    if (i > 2000) throw new Error('A game that never ends');
    const seat: Seat = state.phase === 'white' ? (state.pending.computer === undefined ? 'computer' : 'player') : state.turn;
    apply(moveFor(state, seat, levels[seat], weights[seat]));
  }
  return { state, moves, states };
}

export interface Series {
  games: number;
  /** Games won by the first named level. */
  won: number;
  averages: [number, number];
  throws: number;
  highest: number;
}

/** `a` against `b`, each throwing first in turn. */
export function series(a: Level, b: Level, games: number, from = 1, weights: Partial<Record<Seat, Weights>> = {}): Series {
  let won = 0;
  let sumA = 0;
  let sumB = 0;
  let throws = 0;
  let highest = 0;
  for (let i = 0; i < games; i++) {
    const { state } = playGame(from + i, { player: a, computer: b }, i % 2 === 0 ? 'player' : 'computer', false, weights);
    // A tie is shared here; in the app it goes to the player (D4).
    const difference = scoreOf(state, 'player') - scoreOf(state, 'computer');
    won += difference > 0 ? 1 : difference === 0 ? 0.5 : 0;
    sumA += scoreOf(state, 'player');
    sumB += scoreOf(state, 'computer');
    throws += state.throwNo;
    highest = Math.max(highest, scoreOf(state, 'player'), scoreOf(state, 'computer'));
  }
  return { games, won, averages: [sumA / games, sumB / games], throws: throws / games, highest };
}

export { winnerOf };
