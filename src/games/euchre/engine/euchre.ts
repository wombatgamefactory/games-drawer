// Euchre with Australian bidding (rules E1 to E26).
//
// Seats run clockwise: 0 south (the player), 1 west, 2 north (partner), 3 east. Sides are seat % 2.
//
// Moves (every change to the game is one of these):
//   <seat>:pass              pass, in either round of bidding
//   <seat>:order             accept the turned-up suit with your partner ("order it up", "pick it up")
//   <seat>:alone             accept the turned-up suit and play alone ("turn it down" for the dealer's partner)
//   <seat>:call:<suit>       name another suit, with your partner (round 2)
//   <seat>:call:<suit>:alone name another suit and play alone
//   <seat>:discard:<card>    the dealer throws one away after picking up
//   <seat>:<card>            play a card
//   clear                    take the finished trick away (and score after the fifth)
//   next                     deal the next hand, or end the game if a side has 10
import { cardWords, suitWord } from '../../../engine/cards';
import type { CardId, Suit } from '../../../engine/cards';
import type { Applied, Engine, Move } from '../../../engine/engine';
import { rngFor } from '../../../engine/rng';
import { effectiveSuit, euchreDeck, isLeftBower, legalCards, SUIT_ORDER, winningPlay } from './cards';

export const SEATS = ['south', 'west', 'north', 'east'] as const;
export type SeatName = (typeof SEATS)[number];
export type Seat = 0 | 1 | 2 | 3;
export type Side = 0 | 1;
export const WINNING_SCORE = 10; // E23

export const nextSeat = (seat: Seat): Seat => ((seat + 1) % 4) as Seat;
export const partnerOf = (seat: Seat): Seat => ((seat + 2) % 4) as Seat;
export const sideOf = (seat: Seat): Side => (seat % 2) as Side;

export type Phase = 'bid1' | 'bid2' | 'discard' | 'play' | 'trickDone' | 'handDone' | 'over';
export type BidKind = 'pass' | 'order' | 'alone' | 'call' | 'call-alone';
export interface Bid {
  seat: Seat;
  round: 1 | 2;
  kind: BidKind;
  suit: Suit | null;
}
export interface Play {
  seat: Seat;
  card: CardId;
}
export interface Trick {
  plays: Play[];
  winner: Seat;
}

export type HandResult =
  | { kind: 'thrown'; dealer: Seat }
  | {
      kind: 'played';
      maker: Seat;
      suit: Suit;
      alone: boolean;
      /** Tricks won by the makers' side. */
      makerTricks: number;
      /** The side that scored, and how much (E22). */
      side: Side;
      points: number;
    };

export interface Tally {
  hands: number;
  marches: [number, number];
  loneMarches: [number, number];
  /** Times each side euchred the other. */
  euchres: [number, number];
}

export interface EuchreState {
  seed: number;
  handNo: number;
  dealer: Seat;
  phase: Phase;
  turn: Seat;
  hands: CardId[][];
  upcard: CardId;
  /** The three cards nobody sees (E8). */
  kitty: CardId[];
  bids: Bid[];
  trumps: Suit | null;
  maker: Seat | null;
  alone: boolean;
  discard: CardId | null;
  leader: Seat;
  trick: Play[];
  done: Trick[];
  tricks: [number, number];
  score: [number, number];
  last: HandResult | null;
  tally: Tally;
}

/** The seat that takes no part, if the maker is alone. */
export function sittingOut(state: { maker: Seat | null; alone: boolean }): Seat | null {
  return state.alone && state.maker !== null ? partnerOf(state.maker) : null;
}

export function seatAfter(state: { maker: Seat | null; alone: boolean }, seat: Seat): Seat {
  const next = nextSeat(seat);
  return next === sittingOut(state) ? nextSeat(next) : next;
}

/** E7: packets of 3, 2, 3, 2 then 2, 3, 2, 3, starting left of the dealer; then the up-card and three unseen. */
export function dealFrom(deck: readonly CardId[], dealer: Seat): { hands: CardId[][]; upcard: CardId; kitty: CardId[] } {
  const hands: CardId[][] = [[], [], [], []];
  let at = 0;
  let seat = nextSeat(dealer);
  for (const count of [3, 2, 3, 2, 2, 3, 2, 3]) {
    hands[seat]!.push(...deck.slice(at, at + count));
    at += count;
    seat = nextSeat(seat);
  }
  return { hands, upcard: deck[20]!, kitty: deck.slice(21, 24) };
}

function newHand(seed: number, handNo: number, dealer: Seat, score: [number, number], tally: Tally): EuchreState {
  const deal = dealFrom(rngFor(seed, 'deal', handNo).shuffle(euchreDeck()), dealer);
  return {
    seed, handNo, dealer, phase: 'bid1', turn: nextSeat(dealer), ...deal, bids: [], trumps: null, maker: null, alone: false,
    discard: null, leader: nextSeat(dealer), trick: [], done: [], tricks: [0, 0], score, last: null, tally,
  };
}

/** E22 */
export function pointsFor(makerTricks: number, alone: boolean): { makers: boolean; points: number } {
  if (makerTricks < 3) return { makers: false, points: 2 };
  if (makerTricks === 5) return { makers: true, points: alone ? 4 : 2 };
  return { makers: true, points: 1 };
}

const no = (reason: string): Applied<EuchreState> => ({ ok: false, reason });
const yes = (state: EuchreState): Applied<EuchreState> => ({ ok: true, state });

/** E14: after the fourth hand is played or the calls have all passed. */
function startPlay(state: EuchreState): EuchreState {
  // E18 and E19: left of the dealer leads, or left of a lone maker whoever dealt.
  const leader = nextSeat(state.alone ? state.maker! : state.dealer);
  return { ...state, phase: 'play', turn: leader, leader };
}

function bid(state: EuchreState, parts: string[]): Applied<EuchreState> {
  const [, word, suitText, aloneText] = parts;
  const seat = state.turn;
  const round = state.phase === 'bid1' ? 1 : 2;
  const record = (kind: BidKind, suit: Suit | null): Bid[] => [...state.bids, { seat, round, kind, suit }];

  if (word === 'pass') {
    const bids = record('pass', null);
    if (seat !== state.dealer) return yes({ ...state, bids, turn: nextSeat(seat) });
    if (round === 1) return yes({ ...state, bids, phase: 'bid2', turn: nextSeat(seat) }); // E14
    // E15: thrown in, no score.
    return yes({ ...state, bids, phase: 'handDone', turn: 0, last: { kind: 'thrown', dealer: state.dealer } });
  }

  if (round === 1) {
    const suit = effectiveSuit(state.upcard, null);
    if ((word !== 'order' && word !== 'alone') || suitText !== undefined) {
      return no(`This time round you can only accept ${suitWord(suit)} or pass.`);
    }
    // E10
    if (word === 'order' && seat === partnerOf(state.dealer)) {
      return no(`Your partner dealt, so you can only accept ${suitWord(suit)} by playing alone.`);
    }
    const chosen: EuchreState = { ...state, bids: record(word, suit), trumps: suit, maker: seat, alone: word === 'alone' };
    // E13: a dealer who sits out picks nothing up.
    if (sittingOut(chosen) === state.dealer) return yes(startPlay(chosen));
    const hands = chosen.hands.map((hand, i) => (i === state.dealer ? [...hand, state.upcard] : hand));
    return yes({ ...chosen, hands, phase: 'discard', turn: state.dealer }); // E11
  }

  const suit = suitText as Suit;
  if (word !== 'call' || !SUIT_ORDER.includes(suit) || (aloneText !== undefined && aloneText !== 'alone')) {
    return no('Name one of the three other suits, or pass.');
  }
  if (suit === effectiveSuit(state.upcard, null)) return no(`${suitWord(suit)} was turned down, so it can’t be trumps this hand.`); // E14
  const alone = aloneText === 'alone';
  return yes(startPlay({ ...state, bids: record(alone ? 'call-alone' : 'call', suit), trumps: suit, maker: seat, alone }));
}

/** Why a card in the hand may not be played now, in words a player can use. */
export function followReason(hand: readonly CardId[], led: CardId, card: CardId, trumps: Suit): string {
  const suit = effectiveSuit(led, trumps);
  const name = suitWord(suit).toLowerCase();
  let text = `You must follow ${name}.`;
  const left = hand.find((c) => isLeftBower(c, trumps));
  if (left && suit === trumps) text += ` Your ${cardWords(left)} counts as a ${name.slice(0, -1)}.`;
  // The left bower looks as though it follows its printed suit, so say why it doesn't.
  if (isLeftBower(card, trumps) && card[1] === suit) text += ` The ${cardWords(card)} is a trump here, not a ${name.slice(0, -1)}.`;
  return text;
}

function play(state: EuchreState, card: CardId): Applied<EuchreState> {
  const seat = state.turn;
  const hand = state.hands[seat]!;
  const trumps = state.trumps!;
  if (!hand.includes(card)) return no('That card isn’t in your hand.');
  const led = state.trick[0]?.card;
  if (!legalCards(hand, led, trumps).includes(card)) return no(followReason(hand, led!, card, trumps));
  const hands = state.hands.map((cards, i) => (i === seat ? cards.filter((c) => c !== card) : cards));
  const trick = [...state.trick, { seat, card }];
  const full = trick.length === (state.alone ? 3 : 4);
  return yes({ ...state, hands, trick, phase: full ? 'trickDone' : 'play', turn: full ? winningPlay(trick, trumps).seat : seatAfter(state, seat) });
}

function clear(state: EuchreState): EuchreState {
  const winner = winningPlay(state.trick, state.trumps!).seat;
  const tricks: [number, number] = [...state.tricks];
  tricks[sideOf(winner)]++;
  const done = [...state.done, { plays: state.trick, winner }];
  const after: EuchreState = { ...state, trick: [], done, tricks, leader: winner, turn: winner, phase: 'play' };
  if (done.length < 5) return after; // E24: all five are played.

  const maker = state.maker!;
  const makers = sideOf(maker);
  const makerTricks = tricks[makers];
  const result = pointsFor(makerTricks, state.alone);
  const side = (result.makers ? makers : 1 - makers) as Side;
  const score: [number, number] = [...state.score];
  score[side] += result.points;
  const bump = (pair: [number, number], at: Side, when: boolean): [number, number] =>
    when ? [pair[0] + (at === 0 ? 1 : 0), pair[1] + (at === 1 ? 1 : 0)] : pair;
  const tally: Tally = {
    hands: state.tally.hands,
    marches: bump(state.tally.marches, makers, makerTricks === 5),
    loneMarches: bump(state.tally.loneMarches, makers, makerTricks === 5 && state.alone),
    euchres: bump(state.tally.euchres, side, !result.makers),
  };
  return {
    ...after, phase: 'handDone', turn: 0, score, tally,
    last: { kind: 'played', maker, suit: state.trumps!, alone: state.alone, makerTricks, side, points: result.points },
  };
}

export const isDecided = (score: readonly number[]): boolean => score.some((points) => points >= WINNING_SCORE);

export const euchreEngine: Engine<EuchreState> = {
  id: 'euchre',
  version: 1,

  create(seed) {
    const dealer = rngFor(seed, 'first-dealer').int(4) as Seat; // E5
    return newHand(seed, 0, dealer, [0, 0], { hands: 1, marches: [0, 0], loneMarches: [0, 0], euchres: [0, 0] });
  },

  apply(state, move) {
    if (move === 'clear') return state.phase === 'trickDone' ? yes(clear(state)) : no('The trick isn’t finished.');
    if (move === 'next') {
      if (state.phase !== 'handDone') return no('The hand isn’t finished.');
      if (isDecided(state.score)) return yes({ ...state, phase: 'over' });
      // E6: the deal passes clockwise, thrown-in hands included.
      return yes(newHand(state.seed, state.handNo + 1, nextSeat(state.dealer), state.score, { ...state.tally, hands: state.tally.hands + 1 }));
    }
    const parts = move.split(':');
    const seat = SEATS.indexOf(parts[0] as SeatName);
    if (seat < 0) return no('That isn’t a move in Euchre.');
    if (state.phase === 'trickDone') return no('Wait for the trick to be taken.');
    if (state.phase === 'handDone' || state.phase === 'over') return no('This hand is over.');
    if (seat !== state.turn) return no('It isn’t your turn yet.');
    if (state.phase === 'bid1' || state.phase === 'bid2') return bid(state, parts);
    if (state.phase === 'discard') {
      const card = parts[2]!;
      if (parts[1] !== 'discard') return no('Choose a card to throw away first.');
      const hand = state.hands[seat]!;
      if (!hand.includes(card)) return no('That card isn’t in your hand.'); // E12: any of the six.
      const hands = state.hands.map((cards, i) => (i === seat ? cards.filter((c) => c !== card) : cards));
      return yes(startPlay({ ...state, hands, discard: card }));
    }
    return parts.length === 2 ? play(state, parts[1]!) : no('Play a card.');
  },

  legalMoves(state): Move[] {
    const me = SEATS[state.turn];
    switch (state.phase) {
      case 'bid1':
        return [`${me}:pass`, ...(state.turn === partnerOf(state.dealer) ? [] : [`${me}:order`]), `${me}:alone`];
      case 'bid2':
        return [
          `${me}:pass`,
          ...SUIT_ORDER.filter((suit) => suit !== state.upcard[1]).flatMap((suit) => [`${me}:call:${suit}`, `${me}:call:${suit}:alone`]),
        ];
      case 'discard':
        return state.hands[state.turn]!.map((card) => `${me}:discard:${card}`);
      case 'play':
        return legalCards(state.hands[state.turn]!, state.trick[0]?.card, state.trumps!).map((card) => `${me}:${card}`);
      case 'trickDone':
        return ['clear'];
      case 'handDone':
        return ['next'];
      case 'over':
        return [];
    }
  },

  outcome: (state) => (state.phase === 'over' ? { won: state.score[0] > state.score[1] } : null),
};
