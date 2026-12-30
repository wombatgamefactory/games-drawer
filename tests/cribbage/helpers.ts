// Positions and drivers shared by the Cribbage tests.
import { expect } from 'vitest';
import { rngFor } from '../../src/engine/rng';
import { chooseMove } from '../../src/games/cribbage/engine/ai';
import type { Level } from '../../src/games/cribbage/engine/ai';
import { cribbageEngine } from '../../src/games/cribbage/engine/cribbage';
import type { CribbageState, Seat } from '../../src/games/cribbage/engine/cribbage';
import { viewFor } from '../../src/games/cribbage/engine/view';

export const cards = (text: string): string[] => (text ? text.split(' ') : []);

/** A state with the given parts, everything else as at the start. */
export function position(parts: Partial<CribbageState>): CribbageState {
  return { ...cribbageEngine.create(1, {}), dealer: 'opponent', handNo: 1, ...parts };
}

/** Ready to peg: four cards each, the non-dealer to lead. */
export function pegging(player: string, opponent: string, dealer: Seat = 'opponent'): CribbageState {
  const hands = { player: cards(player), opponent: cards(opponent) };
  return position({
    phase: 'play',
    dealer,
    hands,
    kept: { player: [...hands.player], opponent: [...hands.opponent] },
    starter: '8S',
    crib: [],
    turn: dealer === 'opponent' ? 'player' : 'opponent',
  });
}

export function apply(state: CribbageState, move: string): CribbageState {
  const applied = cribbageEngine.apply(state, move);
  expect(applied.ok, `${move}: ${applied.ok ? '' : applied.reason}`).toBe(true);
  return applied.ok ? applied.state : state;
}

export function refusal(state: CribbageState, move: string): string {
  const applied = cribbageEngine.apply(state, move);
  expect(applied.ok, `${move} should be refused`).toBe(false);
  return applied.ok ? '' : applied.reason;
}

/** The computer's move for whoever has to act, or the bookkeeping move. */
export function autoMove(state: CribbageState, levels: Record<Seat, Level>, seed: number, count: number): string {
  let seat: Seat;
  switch (state.phase) {
    case 'start':
      return 'cut';
    case 'deal':
      return 'deal';
    case 'clear':
      return 'clear';
    case 'show':
      return 'next';
    case 'discard':
      seat = state.discards.opponent.length === 0 ? 'opponent' : 'player';
      break;
    case 'starter':
      seat = state.dealer === 'player' ? 'opponent' : 'player';
      break;
    default:
      seat = state.turn;
  }
  return chooseMove(viewFor(state, seat), levels[seat], rngFor(seed, 'ai', seat, count));
}

/** Play a whole game between two computer players. */
export function playGame(seed: number, levels: Record<Seat, Level>, opening?: string): { state: CribbageState; moves: string[] } {
  let state = cribbageEngine.create(seed, {});
  const moves: string[] = [];
  while (!cribbageEngine.outcome(state)) {
    const move = moves.length === 0 && opening ? opening : autoMove(state, levels, seed, moves.length);
    const applied = cribbageEngine.apply(state, move);
    if (!applied.ok) throw new Error(`seed ${seed}, move ${moves.length} ${move}: ${applied.reason}`);
    state = applied.state;
    moves.push(move);
    if (moves.length > 3000) throw new Error(`seed ${seed}: the game never ends`);
  }
  return { state, moves };
}
