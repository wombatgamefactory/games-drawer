// Video Poker, Jacks or Better (rules V1 to V10). The coins are for keeping score only.
//
// Moves:
//   coin        put one coin in (the fifth, or the last in the bank, deals by itself: V3)
//   back        take one coin back before the deal
//   deal        deal with the coins that are in
//   again       put in as many as last time and deal
//   draw:024    hold the cards at these places (0 to 4, in order) and swap the rest; draw:- holds none
//   keep        after the win: keep playing (V7)
//   finish      after the win, between hands: end the game
//
// Which cards are held is only a choice until the draw, so it is not part of the state.
import { standardDeck } from '../../../engine/cards';
import type { CardId } from '../../../engine/cards';
import type { Applied, Engine, Move } from '../../../engine/engine';
import { rngFor } from '../../../engine/rng';
import { evaluate, MAX_BET, NOTHING, pays } from './hands';
import type { HandRank } from './hands';

export const START_COINS = 20; // V1
export const WIN_COINS = 40; // V7
/** V10: a game over in fewer hands than this earns by time, not as a finished game. */
export const FULL_GAME_HANDS = 10;

export interface VideoPokerState {
  seed: number;
  /** `won` is the question asked when the bank first reaches the target. */
  phase: 'bet' | 'draw' | 'won' | 'over';
  /** The bank. */
  coins: number;
  /** Coins put in for the next hand, or riding on the one being played. */
  bet: number;
  lastBet: number;
  /** Hands dealt. */
  hands: number;
  /** The five on the table: dealt, or the final hand until a coin goes in. Empty before the first deal. */
  cards: CardId[];
  /** What the last hand paid; null until it has been drawn. */
  paid: number | null;
  won: boolean;
  /** The most coins the bank has held. */
  most: number;
  /** The best hand made so far (see HANDS). */
  best: HandRank;
}

/** The whole pack for one hand, shuffled afresh (V2). The first five are dealt, the rest replace in turn. */
export const deckFor = (seed: number, hand: number): CardId[] => rngFor(seed, 'hand', hand).shuffle(standardDeck());

export const drawMove = (held: readonly number[]): Move => `draw:${[...held].sort().join('') || '-'}`;

/** Every way of holding: 32 lists of places. */
export const HOLDS: readonly (readonly number[])[] = Array.from({ length: 32 }, (_, mask) => [0, 1, 2, 3, 4].filter((i) => mask & (1 << i)));

/** V7: between hands, once the game is won, the player may end it. */
export const canFinish = (state: VideoPokerState): boolean => state.won && (state.phase === 'bet' || state.phase === 'won');
export const canRepeat = (state: VideoPokerState): boolean => state.phase === 'bet' && state.bet === 0 && state.lastBet > 0 && state.coins >= state.lastBet;

const refuse = (reason: string): Applied<VideoPokerState> => ({ ok: false, reason });
const done = (state: VideoPokerState): Applied<VideoPokerState> => ({ ok: true, state });

function deal(state: VideoPokerState): VideoPokerState {
  const hands = state.hands + 1;
  return { ...state, phase: 'draw', hands, cards: deckFor(state.seed, hands).slice(0, 5), paid: null };
}

function draw(state: VideoPokerState, held: readonly number[]): VideoPokerState {
  const deck = deckFor(state.seed, state.hands);
  let next = 5;
  const cards = state.cards.map((card, i) => (held.includes(i) ? card : deck[next++]!));
  const rank = evaluate(cards);
  const paid = pays(rank, state.bet);
  const coins = state.coins + paid;
  const wins = !state.won && coins >= WIN_COINS;
  const won = state.won || wins;
  return {
    ...state,
    phase: wins ? 'won' : coins === 0 ? 'over' : 'bet',
    coins,
    bet: 0,
    lastBet: state.bet,
    cards,
    paid,
    won,
    most: Math.max(state.most, coins),
    best: Math.min(state.best, rank),
  };
}

export const videoPokerEngine: Engine<VideoPokerState> = {
  id: 'videopoker',
  version: 1,

  create: (seed) => ({
    seed,
    phase: 'bet',
    coins: START_COINS,
    bet: 0,
    lastBet: 0,
    hands: 0,
    cards: [],
    paid: null,
    won: false,
    most: START_COINS,
    best: NOTHING,
  }),

  apply(state, move) {
    if (state.phase === 'over') return refuse('This game is over.');
    const betting = state.phase === 'bet';

    if (move === 'coin') {
      if (!betting) return refuse('Coins go in before the deal.');
      if (state.coins === 0) return refuse('There are no more coins in the bank.');
      if (state.bet >= MAX_BET) return refuse('Five coins is the most.');
      // The first coin of a hand clears the last one off the table.
      const next = { ...state, coins: state.coins - 1, bet: state.bet + 1, cards: [], paid: null };
      return done(next.bet === MAX_BET || next.coins === 0 ? deal(next) : next);
    }
    if (move === 'back') {
      if (!betting || state.bet === 0) return refuse('There is no coin to take back.');
      return done({ ...state, coins: state.coins + 1, bet: state.bet - 1 });
    }
    if (move === 'deal') {
      if (!betting || state.bet === 0) return refuse('Put a coin in first.');
      return done(deal(state));
    }
    if (move === 'again') {
      if (!canRepeat(state)) return refuse('Put your coins in one at a time.');
      return done(deal({ ...state, coins: state.coins - state.lastBet, bet: state.lastBet }));
    }
    if (move.startsWith('draw:')) {
      if (state.phase !== 'draw') return refuse('Deal a hand first.');
      const held = HOLDS.find((places) => drawMove(places) === move);
      return held ? done(draw(state, held)) : refuse('Those cards can’t be held.');
    }
    if (move === 'keep') {
      if (state.phase !== 'won') return refuse('There is nothing to keep playing for yet.');
      return done({ ...state, phase: state.coins === 0 ? 'over' : 'bet' });
    }
    if (move === 'finish') {
      if (!canFinish(state)) return refuse('Finish after you have won, between hands.');
      // Coins not yet played go back to the bank.
      return done({ ...state, phase: 'over', coins: state.coins + state.bet, bet: 0 });
    }
    return refuse('That isn’t a move in Video Poker.');
  },

  legalMoves(state) {
    if (state.phase === 'over') return [];
    if (state.phase === 'draw') return HOLDS.map(drawMove);
    if (state.phase === 'won') return ['keep', 'finish'];
    return [
      ...(state.bet < MAX_BET && state.coins > 0 ? ['coin'] : []),
      ...(state.bet > 0 ? ['back', 'deal'] : []),
      ...(canRepeat(state) ? ['again'] : []),
      ...(canFinish(state) ? ['finish'] : []),
    ];
  },

  outcome: (state) => (state.phase === 'over' ? { won: state.won } : null),
};
