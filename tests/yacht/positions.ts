// Made-up positions for the Yacht tests.
import { BOXES, emptyCard } from '../../src/games/yacht/engine/score';
import type { Box, Card } from '../../src/games/yacht/engine/score';
import { applyYacht, createYacht } from '../../src/games/yacht/engine/yacht';
import type { YachtState } from '../../src/games/yacht/engine/yacht';

/** A card with only these boxes filled. */
export const card = (filled: Partial<Record<Box, number>> = {}): Card => emptyCard().map((_, i) => filled[BOXES[i]!] ?? null);

/** A card with every box filled with nought except those named as empty. */
export const only = (empty: Box[], filled: Partial<Record<Box, number>> = {}): Card => BOXES.map((box) => (empty.includes(box) ? null : (filled[box] ?? 0)));

export const dice = (text: string): number[] => text.split(' ').map(Number);

/** The player's turn after one throw, with these dice and this card. */
export function position(thrown: string, mine: Card = card(), changes: Partial<YachtState> = {}): YachtState {
  const start = createYacht(1);
  return { ...start, turn: 'player', opened: true, dice: dice(thrown), throws: 1, throwNo: 1, cards: { player: mine, computer: card() }, ...changes };
}

export function apply(state: YachtState, move: string): YachtState {
  const applied = applyYacht(state, move);
  if (!applied.ok) throw new Error(`${move}: ${applied.reason}`);
  return applied.state;
}

export function reason(state: YachtState, move: string): string {
  const applied = applyYacht(state, move);
  return applied.ok ? '' : applied.reason;
}
