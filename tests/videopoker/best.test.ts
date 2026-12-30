// The best-hold calculator behind Hint (V9).
import { expect, test } from 'vitest';
import { standardDeck } from '../../src/engine/cards';
import { createRng } from '../../src/engine/rng';
import { bestHold, holdValues } from '../../src/games/videopoker/engine/best';
import { HANDS } from '../../src/games/videopoker/engine/hands';

const hand = (text: string) => text.split(' ');
const advise = (text: string, bet = 5) => bestHold(hand(text), bet);
const kept = (text: string, bet = 5) => advise(text, bet).held.map((i) => hand(text)[i]).join(' ');

test('the values are exact: a single card short of a royal flush', () => {
  const four = holdValues(hand('AS KS QS JS 2D'), 5).find((h) => h.held.join('') === '0123')!;
  // 47 cards: the Ten of Spades, 8 other spades, 3 other Tens, and 9 Aces, Kings, Queens and Jacks to pair.
  expect(four.chances[HANDS.indexOf('royal')]).toBe(1);
  expect(four.chances[HANDS.indexOf('flush')]).toBe(8);
  expect(four.chances[HANDS.indexOf('straight')]).toBe(3);
  expect(four.chances[HANDS.indexOf('jacksOrBetter')]).toBe(12);
  expect(four.value).toBeCloseTo((4000 + 8 * 30 + 3 * 20 + 12 * 5) / 47, 9);
});

test('every hold counts every draw', () => {
  const draws = [1, 47, 1081, 16215, 178365, 1533939];
  for (const hold of holdValues(hand('2S 7H 9D JC KS'), 1)) expect(hold.chances.reduce((a, b) => a + b, 0)).toBe(draws[5 - hold.held.length]);
});

test('well known choices', () => {
  expect(kept('AS KS QS JS TS')).toBe('AS KS QS JS TS');
  expect(kept('AS KS QS JS 4S')).toBe('AS KS QS JS'); // break a flush for a royal
  expect(kept('JS JH 4D 7C 9S')).toBe('JS JH');
  expect(kept('4S 4H JD 7C 9S')).toBe('4S 4H');
  expect(kept('QS QH QD 7C 9S')).toBe('QS QH QD');
  expect(kept('QS QH QD QC 9S')).toContain('QS QH QD QC');
  expect(kept('4S 4H 9D 9C KS')).toBe('4S 4H 9D 9C');
  expect(kept('2H 7H 9H QH 3S')).toBe('2H 7H 9H QH');
  expect(kept('JS JH 4H 7H 9H')).toBe('JS JH'); // a paying pair over four to a flush
  expect(kept('2S 4H 6D 8C TS')).toBe('');
});

test('the words say what and why', () => {
  expect(advise('JS JH 4D 7C 9S').text).toBe('Hold the pair of Jacks: it already pays.');
  expect(advise('6S 6H 4D 7C 9S').text).toBe('Hold the pair of Sixes: it could become three of a kind.');
  expect(advise('AS KS QS JS 4S').text).toBe('Hold these four: one card short of a royal flush, worth more than the flush you have.');
  expect(advise('2H 7H 9H QH 3S').text).toBe('Hold four of one suit: one more makes a flush.');
  expect(advise('2S 4H 6D 8C TS').text).toBe('Hold nothing: five new cards give you the best chance.');
  expect(advise('AS AH AD 7C 7S').text).toBe('Keep all five: you have a full house.');
});

test('each hint is quick, and always says something', () => {
  const rng = createRng(5);
  let slowest = 0;
  let total = 0;
  for (let i = 0; i < 30; i++) {
    const cards = rng.shuffle(standardDeck()).slice(0, 5);
    const started = performance.now();
    const advice = bestHold(cards, 1 + (i % 5));
    const took = performance.now() - started;
    slowest = Math.max(slowest, took);
    total += took;
    expect(advice.text).toMatch(/^(Hold|Keep)/);
  }
  console.log(`A hint takes ${(total / 30).toFixed(0)} ms on average here, ${slowest.toFixed(0)} ms at most.`);
  // The aim is 100 ms; the bound here allows for a busy machine.
  expect(total / 30).toBeLessThan(500);
});
