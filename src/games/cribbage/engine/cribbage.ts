// Cribbage for two, to 121 (rules C1-C28 of the specification). Pure.
//
// Moves. Seats are `player` (the person) and `opponent` (the computer).
//   cut                      each takes a card for first deal (C3, C4); only as the opening
//   deal:<seat>              opening when there was an earlier game: that seat deals first (C5)
//   deal                     deal the next hand
//   <seat>:discard:5S,JD     two cards to the crib (C7)
//   lift:<n>                 the non-dealer cuts, lifting n cards, 4 to 36 (C8)
//   <seat>:play:5S           lay a card (C10, C11)
//   <seat>:go                say "Go" (C12)
//   clear                    turn down a finished sequence (C15)
//   guess:<n>                the player's own count, before the app shows its count (changes no score)
//   next                     in the show: peg the next combination, or move on to the next hand
import { cardWords, standardDeck, valueOf } from '../../../engine/cards';
import type { CardId } from '../../../engine/cards';
import type { Applied, Engine, Move } from '../../../engine/engine';
import { rngFor } from '../../../engine/rng';
import { countShow, pegScores, pips } from './score';
import type { ShowCount } from './score';

export type Seat = 'player' | 'opponent';
export const SEATS: readonly Seat[] = ['player', 'opponent'];
export const other = (seat: Seat): Seat => (seat === 'player' ? 'opponent' : 'player');

export const TARGET = 121;

export type Phase = 'start' | 'deal' | 'discard' | 'starter' | 'play' | 'clear' | 'show' | 'over';

export interface Score {
  by: Seat;
  points: number;
  /** "fifteen 2", "pair", "run 3", "31 for 2", "go", "last card", "his heels", "fifteen", "nobs"... */
  what: string;
}

export interface BySeat<T> {
  player: T;
  opponent: T;
}

export interface CribbageState {
  /** For the shuffles. Never part of what a seat may see. */
  seed: number;
  phase: Phase;
  /** Null until the cut for deal has a winner. */
  dealer: Seat | null;
  handNo: number;
  cutNo: number;
  /** The last cut for deal, shown until the first deal. */
  cuts: BySeat<CardId> | null;
  /** The 40 cards not dealt. */
  deck: CardId[];
  /** Cards still to be played. */
  hands: BySeat<CardId[]>;
  /** The four each kept, for the show. */
  kept: BySeat<CardId[]>;
  discards: BySeat<CardId[]>;
  crib: CardId[];
  starter: CardId | null;
  /** Every card each has laid this hand, in order. */
  laid: BySeat<CardId[]>;
  /** The current sequence. */
  seq: { by: Seat; card: CardId }[];
  total: number;
  said: BySeat<boolean>;
  /** The lowest count at which each said "Go" this hand, or 0. It tells what they can't be holding. */
  lowGo: BySeat<number>;
  turn: Seat;
  score: BySeat<number>;
  /** Where the back peg stands: the score before the last points. */
  back: BySeat<number>;
  /** What the last move scored. */
  events: Score[];
  show: { index: number; step: number; guess: number | null } | null;
  /** The player's highest hand or crib (C28). */
  best: number;
  winner: Seat | null;
}

const rankSorted = (cards: readonly CardId[]): CardId[] => [...cards].sort((a, b) => valueOf(a) - valueOf(b) || a.localeCompare(b));
const fits = (card: CardId, total: number): boolean => total + pips(card) <= 31;

export const canPlay = (state: Pick<CribbageState, 'hands' | 'total'>, seat: Seat): boolean => state.hands[seat].some((c) => fits(c, state.total));

/** Which hand is being counted: non-dealer, dealer, then the crib (C19). */
export function showing(state: CribbageState): { owner: Seat; crib: boolean; cards: CardId[]; count: ShowCount } | null {
  if (!state.show || !state.dealer || !state.starter) return null;
  const crib = state.show.index === 2;
  const owner = state.show.index === 0 ? other(state.dealer) : state.dealer;
  const cards = crib ? state.crib : state.kept[owner];
  return { owner, crib, cards, count: countShow(cards, state.starter, crib) };
}

/** Skunk or double skunk, judged on the loser's score (C27). */
export function skunk(loserScore: number): 'none' | 'skunk' | 'double' {
  return loserScore <= 60 ? 'double' : loserScore <= 90 ? 'skunk' : 'none';
}

/** C26: add points; the game is over the moment anyone reaches 121. */
function peg(state: CribbageState, by: Seat, points: number): CribbageState {
  if (points <= 0) return state;
  const value = Math.min(TARGET, state.score[by] + points);
  const next = { ...state, score: { ...state.score, [by]: value }, back: { ...state.back, [by]: state.score[by] } };
  return value >= TARGET ? { ...next, winner: by, phase: 'over' } : next;
}

function deal(state: CribbageState): CribbageState {
  const dealer = state.dealer!;
  const handNo = state.handNo + 1;
  // C6: all 52 shuffled every time, six each, one at a time, non-dealer first.
  const deck = rngFor(state.seed, 'deal', handNo).shuffle(standardDeck());
  const first = other(dealer);
  const hands: BySeat<CardId[]> = { player: [], opponent: [] };
  for (let i = 0; i < 12; i++) hands[i % 2 === 0 ? first : dealer].push(deck[i]!);
  return {
    ...state,
    phase: 'discard',
    handNo,
    cuts: null,
    deck: deck.slice(12),
    hands: { player: rankSorted(hands.player), opponent: rankSorted(hands.opponent) },
    kept: { player: [], opponent: [] },
    discards: { player: [], opponent: [] },
    crib: [],
    starter: null,
    laid: { player: [], opponent: [] },
    seq: [],
    total: 0,
    said: { player: false, opponent: false },
    lowGo: { player: 0, opponent: 0 },
    turn: first,
    show: null,
  };
}

/** Start counting hand number `index`. */
function countNext(state: CribbageState, index: number): CribbageState {
  const next: CribbageState = { ...state, phase: 'show', show: { index, step: 0, guess: null } };
  const hand = showing(next)!;
  return hand.owner === 'player' ? { ...next, best: Math.max(next.best, hand.count.total) } : next;
}

const refuse = (reason: string): Applied<CribbageState> => ({ ok: false, reason });
const done = (state: CribbageState): Applied<CribbageState> => ({ ok: true, state });

function lay(state: CribbageState, by: Seat, card: CardId): Applied<CribbageState> {
  if (!state.hands[by].includes(card)) return refuse(`The ${cardWords(card)} isn’t in that hand.`);
  if (!fits(card, state.total)) return refuse(`That would make ${state.total + pips(card)}. The count can’t go past 31.`);
  const seq = [...state.seq, { by, card }];
  const total = state.total + pips(card);
  let next: CribbageState = {
    ...state,
    hands: { ...state.hands, [by]: state.hands[by].filter((c) => c !== card) },
    laid: { ...state.laid, [by]: [...state.laid[by], card] },
    seq,
    total,
  };
  const scored: Score[] = pegScores(seq.map((p) => valueOf(p.card))).map((s) => ({ by, points: s.points, what: s.what }));
  const them = other(by);
  // C14: the sequence is over at 31, or when neither can lay a card.
  const over = total === 31 || (!canPlay(next, by) && !canPlay(next, them));
  if (over && total !== 31) {
    const final = next.hands.player.length + next.hands.opponent.length === 0;
    scored.push({ by, points: 1, what: final ? 'last card' : 'go' });
  }
  next = peg({ ...next, events: scored }, by, scored.reduce((sum, s) => sum + s.points, 0));
  if (next.winner) return done(next);
  if (over) {
    // C15: the other player leads, if they have a card.
    return done({ ...next, phase: 'clear', turn: next.hands[them].length > 0 ? them : by });
  }
  // C12, C13: someone with no cards, or who has already said "Go", is passed over.
  return done({ ...next, turn: next.hands[them].length > 0 && !next.said[them] ? them : by });
}

export const cribbageEngine: Engine<CribbageState> = {
  id: 'cribbage',
  version: 1,

  create(seed) {
    return {
      seed,
      phase: 'start',
      dealer: null,
      handNo: 0,
      cutNo: 0,
      cuts: null,
      deck: [],
      hands: { player: [], opponent: [] },
      kept: { player: [], opponent: [] },
      discards: { player: [], opponent: [] },
      crib: [],
      starter: null,
      laid: { player: [], opponent: [] },
      seq: [],
      total: 0,
      said: { player: false, opponent: false },
      lowGo: { player: 0, opponent: 0 },
      turn: 'player',
      score: { player: 0, opponent: 0 },
      back: { player: 0, opponent: 0 },
      events: [],
      show: null,
      best: 0,
      winner: null,
    };
  },

  apply(current, move): Applied<CribbageState> {
    if (current.phase === 'over') return refuse('The game is over.');
    const state: CribbageState = { ...current, events: [] };

    if (move === 'cut') {
      if (state.phase !== 'start') return refuse('The first deal is already decided.');
      const cutNo = state.cutNo + 1;
      const [mine, theirs] = rngFor(state.seed, 'cut', cutNo).shuffle(standardDeck()) as [CardId, CardId];
      const next: CribbageState = { ...state, cutNo, cuts: { player: mine, opponent: theirs } };
      // C3, C4: the lower rank deals; equal ranks cut again.
      if (valueOf(mine) === valueOf(theirs)) return done(next);
      return done({ ...next, phase: 'deal', dealer: valueOf(mine) < valueOf(theirs) ? 'player' : 'opponent' });
    }

    if (move === 'deal:player' || move === 'deal:opponent') {
      if (state.phase !== 'start' || state.cutNo > 0) return refuse('The first deal is already decided.');
      return done(deal({ ...state, dealer: move === 'deal:player' ? 'player' : 'opponent' }));
    }

    if (move === 'deal') {
      if (state.phase !== 'deal') return refuse('It isn’t time to deal.');
      return done(deal(state));
    }

    const lift = /^lift:(\d+)$/.exec(move);
    if (lift) {
      if (state.phase !== 'starter') return refuse('It isn’t time to cut.');
      const n = Number(lift[1]);
      if (n < 4 || n > 36) return refuse('Cut a little nearer the middle of the pack.');
      const starter = state.deck[n]!;
      let next: CribbageState = { ...state, phase: 'play', starter, turn: other(state.dealer!) };
      // C9: his heels.
      if (valueOf(starter) === 11) {
        next = peg({ ...next, events: [{ by: state.dealer!, points: 2, what: 'his heels' }] }, state.dealer!, 2);
      }
      return done(next);
    }

    if (move === 'clear') {
      if (state.phase !== 'clear') return refuse('The count is still going.');
      const next: CribbageState = { ...state, seq: [], total: 0, said: { player: false, opponent: false } };
      if (next.hands.player.length + next.hands.opponent.length === 0) return done(countNext(next, 0));
      return done({ ...next, phase: 'play' });
    }

    const guess = /^guess:(\d+)$/.exec(move);
    if (guess) {
      const show = state.show;
      if (state.phase !== 'show' || !show || show.step !== 0 || show.guess !== null) return refuse('There’s nothing to count just now.');
      if (showing(state)!.owner !== 'player') return refuse('That hand isn’t yours to count.');
      return done({ ...state, show: { ...show, guess: Number(guess[1]) } });
    }

    if (move === 'next') {
      if (state.phase !== 'show') return refuse('There’s nothing to count just now.');
      const show = state.show!;
      const hand = showing(state)!;
      const item = hand.count.items[show.step];
      if (item) {
        const next: CribbageState = {
          ...state,
          show: { ...show, step: show.step + 1 },
          events: [{ by: hand.owner, points: item.points, what: item.kind }],
        };
        return done(peg(next, hand.owner, item.points));
      }
      if (show.index < 2) return done(countNext(state, show.index + 1));
      // C25: the deal passes to the other player.
      return done({ ...state, phase: 'deal', show: null, dealer: other(state.dealer!) });
    }

    const match = /^(player|opponent):(discard|play|go)(?::([A-Z0-9,]+))?$/.exec(move);
    if (!match) return refuse('That isn’t a move in cribbage.');
    const by = match[1] as Seat;
    const verb = match[2]!;
    const cards = match[3]?.split(',') ?? [];

    if (verb === 'discard') {
      if (state.phase !== 'discard') return refuse('It isn’t time to put cards in the crib.');
      if (state.discards[by].length > 0) return refuse('Your two cards are already in the crib.');
      const [a, b] = cards;
      if (cards.length !== 2 || a === b || !state.hands[by].includes(a!) || !state.hands[by].includes(b!)) {
        return refuse('Choose two cards from your hand.');
      }
      const left = state.hands[by].filter((c) => c !== a && c !== b);
      const next: CribbageState = {
        ...state,
        hands: { ...state.hands, [by]: left },
        kept: { ...state.kept, [by]: left },
        discards: { ...state.discards, [by]: rankSorted(cards) },
        crib: rankSorted([...state.crib, ...cards]),
      };
      return done(next.crib.length === 4 ? { ...next, phase: 'starter', turn: other(next.dealer!) } : next);
    }

    if (state.phase !== 'play') return refuse(state.phase === 'clear' ? 'Wait for the count to start again.' : 'It isn’t time to play a card.');
    if (by !== state.turn) return refuse('It isn’t your turn yet.');
    if (verb === 'play') return cards.length === 1 ? lay(state, by, cards[0]!) : refuse('Play one card at a time.');

    if (canPlay(state, by)) return refuse('You have a card that fits, so you must play one.');
    const low = state.lowGo[by];
    return done({
      ...state,
      said: { ...state.said, [by]: true },
      lowGo: { ...state.lowGo, [by]: low === 0 ? state.total : Math.min(low, state.total) },
      turn: other(by),
    });
  },

  /** `guess:` moves are left out: they score nothing and are only for the person's own practice. */
  legalMoves(state): Move[] {
    switch (state.phase) {
      case 'start':
        return state.cutNo > 0 ? ['cut'] : ['cut', 'deal:player', 'deal:opponent'];
      case 'deal':
        return ['deal'];
      case 'discard':
        return SEATS.filter((seat) => state.discards[seat].length === 0).flatMap((seat) => {
          const hand = state.hands[seat];
          return hand.flatMap((a, i) => hand.slice(i + 1).map((b) => `${seat}:discard:${a},${b}`));
        });
      case 'starter':
        return Array.from({ length: 33 }, (_v, i) => `lift:${i + 4}`);
      case 'play': {
        const moves = state.hands[state.turn].filter((c) => fits(c, state.total)).map((c) => `${state.turn}:play:${c}`);
        return moves.length > 0 ? moves : [`${state.turn}:go`];
      }
      case 'clear':
        return ['clear'];
      case 'show':
        return ['next'];
      case 'over':
        return [];
    }
  },

  outcome: (state) => (state.winner ? { won: state.winner === 'player' } : null),
};
