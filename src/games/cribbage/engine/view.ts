// What one seat may know. The computer player is given this and nothing else: not the seed, not the
// pack, not the other hand, not the other player's two cards in the crib.
import type { CardId } from '../../../engine/cards';
import { other } from './cribbage';
import type { CribbageState, Phase, Seat } from './cribbage';

export interface CribbageView {
  seat: Seat;
  phase: Phase;
  dealer: Seat | null;
  turn: Seat;
  hand: CardId[];
  /** My own two cards in the crib. */
  discards: CardId[];
  starter: CardId | null;
  laid: { mine: CardId[]; theirs: CardId[] };
  seq: { by: Seat; card: CardId }[];
  total: number;
  /** How many cards the other player still holds. */
  theirCount: number;
  theySaidGo: boolean;
  /** The lowest count at which they said "Go" this hand, or 0. */
  theirLowGo: number;
  score: { mine: number; theirs: number };
}

export function viewFor(state: CribbageState, seat: Seat): CribbageView {
  const them = other(seat);
  return {
    seat,
    phase: state.phase,
    dealer: state.dealer,
    turn: state.turn,
    hand: [...state.hands[seat]],
    discards: [...state.discards[seat]],
    starter: state.starter,
    laid: { mine: [...state.laid[seat]], theirs: [...state.laid[them]] },
    seq: state.seq.map((p) => ({ ...p })),
    total: state.total,
    theirCount: state.hands[them].length,
    theySaidGo: state.said[them],
    theirLowGo: state.lowGo[them],
    score: { mine: state.score[seat], theirs: state.score[them] },
  };
}
