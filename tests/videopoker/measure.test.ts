// How a game goes with sensible play: hands, minutes, games won and pieces a minute.
// Skipped unless asked for: GD_MEASURE=1 node scripts/run.mjs unit tests/videopoker/measure
import { describe, expect, test } from 'vitest';
import type { CardId } from '../../src/engine/cards';
import { standardDeck } from '../../src/engine/cards';
import { FULL_GAME_HANDS } from '../../src/games/videopoker/engine/videopoker';
import { AMOUNTS, SECONDS_PER_PIECE } from '../../src/rewards/engine/values';
import { createSolver, distinctHands, suitKey } from './exact';
import { playGame, sensible } from './players';
import type { Chooser } from './players';

const GAMES = 20_000;
const DECK = standardDeck();

/** The exact best hold for a number of coins, looked up. */
function perfect(bet: number, solver: ReturnType<typeof createSolver>, hands: ReturnType<typeof distinctHands>): Chooser {
  // For each kind of hand, the best hold as a set of cards of its example.
  const best = new Map<string, number[]>();
  for (const hand of hands) {
    const values = solver.values(hand.cards, bet);
    const mask = values.indexOf(Math.max(...values));
    best.set(hand.key, hand.cards.filter((_, i) => mask & (1 << i)));
  }
  const kinds = new Map(hands.map((h) => [h.key, h.cards]));
  return (cards: readonly CardId[]) => {
    const numbers = cards.map((card) => DECK.indexOf(card));
    const key = suitKey(numbers);
    const example = kinds.get(key)!;
    const held = best.get(key)!;
    // Which suit of the example is which suit here: match suits holding the same ranks.
    const ranksIn = (list: readonly number[], suit: number) => list.filter((c) => ((c / 13) | 0) === suit).reduce((m, c) => m | (1 << c % 13), 0);
    const map: number[] = [];
    const used = new Set<number>();
    for (let from = 0; from < 4; from++) {
      const to = [0, 1, 2, 3].find((s) => !used.has(s) && ranksIn(numbers, s) === ranksIn(example, from))!;
      used.add(to);
      map[from] = to;
    }
    const wanted = new Set(held.map((c) => map[(c / 13) | 0]! * 13 + (c % 13)));
    return [0, 1, 2, 3, 4].filter((i) => wanted.has(numbers[i]!));
  };
}

function measure(bet: number, choose: Chooser) {
  const games = Array.from({ length: GAMES }, (_, i) => playGame(i + 1, bet, choose).states.at(-1)!).map((s) => ({ hands: s.hands, won: s.won }));
  return (secondsEach: number) => {
    let hands = 0;
    let won = 0;
    let brief = 0;
    let pieces = 0;
    let seconds = 0;
    for (const game of games) {
      const time = game.hands * secondsEach;
      const short = game.hands < FULL_GAME_HANDS;
      hands += game.hands;
      seconds += time;
      won += game.won ? 1 : 0;
      brief += short ? 1 : 0;
      const amounts = AMOUNTS.videopoker;
      pieces += short ? Math.min(amounts.finish, Math.floor(time / SECONDS_PER_PIECE)) : amounts.finish + (game.won ? amounts.win : 0);
    }
    const lengths = games.map((game) => game.hands).sort((a, b) => a - b);
    return {
      'hands (mean)': (hands / GAMES).toFixed(1),
      'hands (middle)': lengths[GAMES >> 1]!,
      minutes: (seconds / GAMES / 60).toFixed(1),
      'won %': ((won / GAMES) * 100).toFixed(1),
      'under 10 hands %': ((brief / GAMES) * 100).toFixed(1),
      'pieces a minute': (pieces / (seconds / 60)).toFixed(2),
    };
  };
}

describe.skipIf(!process.env.GD_MEASURE)('measurements', () => {
  test('hands, minutes, wins and pieces at 1, 2, 3 and 5 coins', () => {
    const solver = createSolver();
    const hands = distinctHands();
    const table: Record<string, unknown> = {};
    for (const bet of [1, 2, 3, 5]) {
      const exact = perfect(bet, solver, hands);
      for (const [name, choose] of [['best play', exact], ['sensible play', sensible]] as const) {
        const at = measure(bet, choose);
        for (const each of [12, 20]) table[`${bet} coin${bet > 1 ? 's' : ''}, ${name}, ${each} s a hand`] = at(each);
      }
    }
    console.table(table);
    expect(Object.keys(table)).toHaveLength(16);
  }, 1_500_000);
});
