// Ways of playing, shared by the unit tests, the measurements and the browser tests.
import type { CardId } from '../../src/engine/cards';
import type { Move } from '../../src/engine/engine';
import { evaluate, isHigh, payingCards, rankIndex, ROYAL_BITS, STRAIGHT_BITS, suitIndex } from '../../src/games/videopoker/engine/hands';
import { drawMove, videoPokerEngine } from '../../src/games/videopoker/engine/videopoker';
import type { VideoPokerState } from '../../src/games/videopoker/engine/videopoker';

export type Chooser = (cards: readonly CardId[], bet: number) => number[];

/** What a card player who has never looked up the odds would do: the obvious holds, in the usual order. */
export const sensible: Chooser = (cards) => {
  const all = [0, 1, 2, 3, 4];
  const rank = evaluate(cards);
  const places = (wanted: (card: CardId, i: number) => boolean) => all.filter((i) => wanted(cards[i]!, i));
  if (rank <= 5 && rank !== 2) return all;
  const paying = payingCards(cards);
  // Four of a kind, three of a kind, two pairs.
  if (rank === 2 || rank === 6 || rank === 7) return places((card) => paying.includes(card));

  const fourOf = (fits: (held: number[]) => boolean): number[] | null => {
    for (const drop of all) {
      const held = all.filter((i) => i !== drop);
      if (fits(held)) return held;
    }
    return null;
  };
  const bitsOf = (held: number[]) => held.reduce((bits, i) => bits | (1 << rankIndex(cards[i]!)), 0);
  const count = (held: number[]) => new Set(held.map((i) => rankIndex(cards[i]!))).size;
  const suited = (held: number[]) => new Set(held.map((i) => suitIndex(cards[i]!))).size === 1;

  const royal = fourOf((held) => suited(held) && (bitsOf(held) & ~ROYAL_BITS) === 0);
  if (royal) return royal;
  if (rank === 8) return places((card) => paying.includes(card));
  const flush = fourOf(suited);
  if (flush) return flush;
  const pair = places((card, i) => all.some((j) => j !== i && rankIndex(cards[j]!) === rankIndex(card)));
  if (pair.length === 2) return pair;
  // Four in a row, open at both ends.
  const open = fourOf((held) => count(held) === 4 && STRAIGHT_BITS.filter((run) => (bitsOf(held) & ~run) === 0).length === 2);
  if (open) return open;
  const high = places((card) => isHigh(rankIndex(card)));
  if (high.length > 2) return (high.filter((i) => rankIndex(cards[i]!) !== 0).length >= 2 ? high.filter((i) => rankIndex(cards[i]!) !== 0) : high).slice(0, 2);
  return high;
};

/** The next move of a player who always puts in `bet` coins, or all that is left, and finishes on winning. */
export function nextMove(state: VideoPokerState, bet: number, choose: Chooser, keep = false): Move {
  if (state.phase === 'draw') return drawMove(choose(state.cards, state.bet));
  if (state.phase === 'won') return keep ? 'keep' : 'finish';
  if (state.bet === 0 && state.lastBet === bet && state.coins >= bet) return 'again';
  return state.bet < bet && state.coins > 0 ? 'coin' : 'deal';
}

export interface Played {
  seed: number;
  moves: Move[];
  states: VideoPokerState[];
}

export function playGame(seed: number, bet: number, choose: Chooser, keep = false): Played {
  let state = videoPokerEngine.create(seed, {});
  const moves: Move[] = [];
  const states = [state];
  while (state.phase !== 'over') {
    const move = nextMove(state, bet, choose, keep);
    const applied = videoPokerEngine.apply(state, move);
    if (!applied.ok) throw new Error(`${move}: ${applied.reason}`);
    state = applied.state;
    moves.push(move);
    states.push(state);
    if (moves.length > 100_000) throw new Error('A game that never ends');
  }
  return { seed, moves, states };
}

/** The first seed whose game fits. */
export function findGame(bet: number, fits: (game: Played, last: VideoPokerState) => boolean, keep = false): Played {
  for (let seed = 1; seed < 20_000; seed++) {
    const game = playGame(seed, bet, sensible, keep);
    if (fits(game, game.states.at(-1)!)) return game;
  }
  throw new Error('No such game found');
}
