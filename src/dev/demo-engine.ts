// A toy game for the development page: four players, five cards each, highest card takes the trick.
// It exists to show the shape of an engine with computer players. Not part of the app.
//
// Moves: `<seat>:<card>` plays a card; `clear` takes the finished trick away.
import { cardWords, standardDeck, valueOf } from '../engine/cards';
import type { CardId } from '../engine/cards';
import type { Engine } from '../engine/engine';
import { rngFor } from '../engine/rng';

export const SEATS = ['south', 'west', 'north', 'east'] as const;
export type SeatId = (typeof SEATS)[number];

export interface DemoState {
  hands: Record<SeatId, CardId[]>;
  trick: { seat: SeatId; card: CardId }[];
  won: Record<SeatId, number>;
  turn: SeatId;
}

/** What one seat may know. An AI is given this and nothing else. */
export interface DemoView {
  hand: CardId[];
  trick: DemoState['trick'];
}
export const viewFor = (state: DemoState, seat: SeatId): DemoView => ({ hand: state.hands[seat], trick: state.trick });

const winnerOf = (trick: DemoState['trick']): SeatId => trick.reduce((best, play) => (valueOf(play.card) > valueOf(best.card) ? play : best)).seat;
const isOver = (s: DemoState): boolean => s.trick.length === 0 && SEATS.every((seat) => s.hands[seat].length === 0);

export const demoEngine: Engine<DemoState> = {
  id: 'demo',
  version: 1,
  create(seed) {
    const deck = rngFor(seed, 'deal').shuffle(standardDeck());
    const hand = (i: number) => deck.slice(i * 5, i * 5 + 5).sort((a, b) => valueOf(a) - valueOf(b));
    return { hands: { south: hand(0), west: hand(1), north: hand(2), east: hand(3) }, trick: [], won: { south: 0, west: 0, north: 0, east: 0 }, turn: 'west' };
  },
  apply(state, move) {
    if (move === 'clear') {
      if (state.trick.length < 4) return { ok: false, reason: 'The trick isn’t finished.' };
      const winner = winnerOf(state.trick);
      return { ok: true, state: { ...state, trick: [], turn: winner, won: { ...state.won, [winner]: state.won[winner] + 1 } } };
    }
    const [seat, card] = move.split(':') as [SeatId, CardId];
    if (state.trick.length === 4) return { ok: false, reason: 'Wait for the trick to be taken.' };
    if (seat !== state.turn) return { ok: false, reason: 'It isn’t your turn yet.' };
    if (!state.hands[seat]?.includes(card)) return { ok: false, reason: `The ${cardWords(card)} isn’t in that hand.` };
    return {
      ok: true,
      state: {
        ...state,
        hands: { ...state.hands, [seat]: state.hands[seat].filter((c) => c !== card) },
        trick: [...state.trick, { seat, card }],
        turn: SEATS[(SEATS.indexOf(seat) + 1) % 4]!,
      },
    };
  },
  legalMoves: (s) => (s.trick.length === 4 ? ['clear'] : s.hands[s.turn].map((card) => `${s.turn}:${card}`)),
  outcome: (s) => (isOver(s) ? { won: SEATS.every((seat) => s.won.south >= s.won[seat]) } : null),
};
