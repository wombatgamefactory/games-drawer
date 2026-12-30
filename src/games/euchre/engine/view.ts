// What one seat may know (E26), and what it can work out from that. The AI is given a view and nothing else.
import type { CardId, Suit } from '../../../engine/cards';
import { effectiveSuit, euchreDeck, power } from './cards';
import { nextSeat, sittingOut } from './euchre';
import type { Bid, EuchreState, Phase, Play, Seat, Trick } from './euchre';

export interface EuchreView {
  seat: Seat;
  hand: CardId[];
  handNo: number;
  dealer: Seat;
  phase: Phase;
  turn: Seat;
  upcard: CardId;
  bids: Bid[];
  trumps: Suit | null;
  maker: Seat | null;
  alone: boolean;
  /** Only the dealer knows what the dealer threw away. */
  discard: CardId | null;
  leader: Seat;
  trick: Play[];
  done: Trick[];
  tricks: [number, number];
  score: [number, number];
  /** How many cards each seat is holding: anyone can count them. */
  held: number[];
}

export function viewFor(state: EuchreState, seat: Seat): EuchreView {
  return {
    seat,
    hand: state.hands[seat]!,
    handNo: state.handNo,
    dealer: state.dealer,
    phase: state.phase,
    turn: state.turn,
    upcard: state.upcard,
    bids: state.bids,
    trumps: state.trumps,
    maker: state.maker,
    alone: state.alone,
    discard: seat === state.dealer ? state.discard : null,
    leader: state.leader,
    trick: state.trick,
    done: state.done,
    tricks: state.tricks,
    score: state.score,
    held: state.hands.map((hand) => hand.length),
  };
}

export const playedCards = (view: EuchreView): CardId[] => [...view.done.flatMap((t) => t.plays), ...view.trick].map((p) => p.card);

/** True if the dealer took the up-card into hand (E11). */
export function wasPickedUp(view: EuchreView): boolean {
  return view.bids.some((b) => b.round === 1 && b.kind !== 'pass') && sittingOut(view) !== view.dealer;
}

const DECK = euchreDeck();
const worked = new WeakMap<EuchreView, CardId[]>();

/** Cards that could be in another player's hand, as far as this seat knows. */
export function unseenCards(view: EuchreView): CardId[] {
  const held = worked.get(view);
  if (held) return held;
  const known = new Set<CardId>([...view.hand, ...playedCards(view)]);
  if (view.discard) known.add(view.discard);
  // Turned down, or left on the table by a dealer who sits out. In round 1 it is face up and in nobody's hand.
  if (!wasPickedUp(view)) known.add(view.upcard);
  const unseen = DECK.filter((card) => !known.has(card));
  worked.set(view, unseen);
  return unseen;
}

/** The suits each seat has shown it has none of, by not following. */
export function voids(view: EuchreView): Set<Suit>[] {
  const out = [new Set<Suit>(), new Set<Suit>(), new Set<Suit>(), new Set<Suit>()];
  for (const plays of [...view.done.map((t) => t.plays), view.trick]) {
    const led = plays[0] && effectiveSuit(plays[0].card, view.trumps);
    for (const play of plays) if (effectiveSuit(play.card, view.trumps) !== led) out[play.seat]!.add(led!);
  }
  return out;
}

/** Seats still to play to this trick after this one. */
export function toPlayAfter(view: EuchreView): Seat[] {
  const out = sittingOut(view);
  const played = new Set(view.trick.map((p) => p.seat));
  const left: Seat[] = [];
  for (let seat = nextSeat(view.seat); seat !== view.seat; seat = nextSeat(seat)) {
    if (seat !== out && !played.has(seat)) left.push(seat);
  }
  return left;
}

/** Could one of these seats hold a card that beats `card` in a trick led with `led`? */
export function canBeBeaten(view: EuchreView, card: CardId, led: Suit, by: readonly Seat[]): boolean {
  const trumps = view.trumps!;
  const shown = voids(view);
  const mine = power(card, trumps, led);
  const picked = wasPickedUp(view);
  return unseenCards(view).some((other) => {
    if (power(other, trumps, led) <= mine) return false;
    const suit = effectiveSuit(other, trumps);
    return by.some((seat) => !shown[seat]!.has(suit) && !(picked && other === view.upcard && seat !== view.dealer));
  });
}
