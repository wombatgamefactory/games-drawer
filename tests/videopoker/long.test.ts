// The long calculations: every five-card hand counted, and the calculator's average return found exactly.
// Skipped unless asked for: GD_LONG=1 node scripts/run.mjs unit tests/videopoker/long
import { describe, expect, test } from 'vitest';
import { createRng } from '../../src/engine/rng';
import { holdValues } from '../../src/games/videopoker/engine/best';
import { evaluate, HANDS } from '../../src/games/videopoker/engine/hands';
import { createSolver, distinctHands, everyHand, idsOf } from './exact';

describe.skipIf(!process.env.GD_LONG)('over every deal', () => {
  test('the 2,598,960 five-card hands come out at the known frequencies', () => {
    const counts = new Array<number>(HANDS.length).fill(0);
    let all = 0;
    everyHand((hand) => {
      counts[evaluate(idsOf(hand))]!++;
      all++;
    });
    expect(all).toBe(2_598_960);
    expect(Object.fromEntries(HANDS.map((kind, i) => [kind, counts[i]]))).toEqual({
      royal: 4,
      straightFlush: 36,
      fourOfAKind: 624,
      fullHouse: 3744,
      flush: 5108,
      straight: 10200,
      threeOfAKind: 54912,
      twoPairs: 123552,
      jacksOrBetter: 337920,
      nothing: 2062860,
    });
  }, 600_000);

  test('with five coins the best holds return 99.54%, exactly', () => {
    const solver = createSolver();
    const hands = distinctHands();
    expect(hands).toHaveLength(134_459);
    let total = 0;
    let weight = 0;
    for (const hand of hands) {
      total += hand.weight * Math.max(...solver.values(hand.cards, 5));
      weight += hand.weight;
    }
    expect(weight).toBe(2_598_960);
    const back = total / weight / 5;
    console.log(`Average return with 5 coins: ${(back * 100).toFixed(4)}%`);
    expect((back * 100).toFixed(2)).toBe('99.54');

    // The calculator in the game agrees with this one, hold by hold.
    const rng = createRng(11);
    for (let i = 0; i < 100; i++) {
      const hand = hands[rng.int(hands.length)]!;
      const bet = 1 + (i % 5);
      const exact = solver.values(hand.cards, bet);
      for (const hold of holdValues(idsOf(hand.cards), bet)) {
        const mask = hold.held.reduce((m, place) => m | (1 << place), 0);
        expect(hold.value).toBeCloseTo(exact[mask]!, 7);
      }
    }
  }, 600_000);
});
