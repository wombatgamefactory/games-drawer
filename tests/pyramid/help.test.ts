// Automatic safe plays (G11), hints (G12) and the stuck notice (G13) in Pyramid.
import { describe, expect, test } from 'vitest';
import { valueOf } from '../../src/engine/cards';
import { createRng } from '../../src/engine/rng';
import { PLACES, coversOf, pyramidEngine as engine } from '../../src/games/pyramid/engine/pyramid';
import type { PyramidState } from '../../src/games/pyramid/engine/pyramid';

const list = (text = '') => text.split(' ').filter(Boolean);
function position(over: { cards?: Record<string, string>; stock?: string; waste?: string; redeals?: number } = {}): PyramidState {
  return {
    redeals: over.redeals ?? 2,
    redealsUsed: 0,
    pyramid: PLACES.map(({ id }) => over.cards?.[id] ?? null),
    stock: list(over.stock),
    waste: list(over.waste),
    gone: [],
  };
}
const play = (state: PyramidState, move: string): PyramidState => {
  const applied = engine.apply(state, move);
  if (!applied.ok) throw new Error(`${move}: ${applied.reason}`);
  return applied.state;
};

/**
 * Can the pyramid be cleared? A plain search of every move, with none of the short cuts the hint's own
 * solver takes (it always removes a free King first, which is what is being checked here).
 */
function winnable(start: PyramidState, budget: number): boolean | null {
  const value = start.pyramid.map((card) => (card ? valueOf(card) : 0));
  const spare = [...start.waste, ...[...start.stock].reverse()].map(valueOf);
  const covers = PLACES.map((_p, i) => coversOf(i).reduce((mask, c) => mask | (1 << c), 0));
  const seen = new Set<string>();
  let gaveUp = false;
  const go = (left: number, deck: number, mark: number, redeals: number): boolean => {
    if (left === 0) return true;
    const key = `${left},${deck},${mark},${redeals}`;
    if (seen.has(key)) return false;
    seen.add(key);
    if (seen.size > budget) {
      gaveUp = true;
      return false;
    }
    let stock = mark;
    while (stock < spare.length && !(deck & (1 << stock))) stock++;
    let waste = mark - 1;
    while (waste >= 0 && !(deck & (1 << waste))) waste--;
    const free: { value: number; left: number; deck: number }[] = [];
    for (let i = 27; i >= 0; i--) if (left & (1 << i) && !(covers[i]! & left)) free.push({ value: value[i]!, left: 1 << i, deck: 0 });
    if (waste >= 0) free.push({ value: spare[waste]!, left: 0, deck: 1 << waste });
    if (stock < spare.length) free.push({ value: spare[stock]!, left: 0, deck: 1 << stock });
    for (let a = 0; a < free.length; a++) {
      const one = free[a]!;
      if (one.value === 13 && go(left & ~one.left, deck & ~one.deck, mark, redeals)) return true;
      for (const two of free.slice(a + 1)) {
        if (one.value + two.value === 13 && go(left & ~(one.left | two.left), deck & ~(one.deck | two.deck), mark, redeals)) return true;
      }
    }
    if (stock < spare.length) return go(left, deck, stock + 1, redeals);
    return waste >= 0 && redeals !== 0 && go(left, deck, 0, redeals < 0 ? redeals : redeals - 1);
  };
  const all = value.reduce((mask, v, i) => (v ? mask | (1 << i) : mask), 0);
  const found = go(all, spare.length ? (1 << spare.length) - 1 : 0, start.waste.length, start.redeals < 0 ? -1 : start.redeals - start.redealsUsed);
  return found ? true : gaveUp ? null : false;
}

describe('automatic safe plays', () => {
  test('G11: an uncovered King in the pyramid; never one in the stock or second pile, nor a covered one', () => {
    expect(engine.safePlay!(position({ cards: { 'p7-1': 'KS' } }))).toBe('p7-1');
    expect(engine.safePlay!(position({ cards: { 'p7-1': '2S' }, stock: 'KH', waste: 'KD' }))).toBeNull();
    expect(engine.safePlay!(position({ cards: { 'p6-1': 'KS', 'p7-1': '2S' } }))).toBeNull();
  });
  test('G11: taking the King never loses a game that could be won, on 200 positions', () => {
    let proven = 0;
    let unproven = 0;
    for (let seed = 1; proven < 200 && seed < 20_000; seed++) {
      const random = createRng(seed * 31);
      let state = engine.create(seed, { redeals: ['0', '2', 'unlimited'][seed % 3]! });
      for (let i = 0; i < 60 && !engine.outcome(state) && !engine.stuck(state); i++) {
        const king = engine.safePlay!(state);
        if (king) {
          if (winnable(state, 400_000) === true) {
            if (winnable(play(state, king), 1_500_000) === true) proven++;
            else unproven++;
          }
          break;
        }
        const hint = engine.hint(state)?.move;
        state = play(state, hint && random.int(5) > 0 ? hint : random.pick(engine.legalMoves(state)));
      }
    }
    expect(unproven).toBe(0);
    expect(proven).toBeGreaterThanOrEqual(200);
  }, 600_000);
});

describe('hints', () => {
  test('G12: the best first with its reason, then every other removal and the next spare card', () => {
    const s = position({ cards: { 'p7-1': '4S', 'p7-2': '9H', 'p7-3': '6C', 'p7-4': '7D' }, stock: '5S 2C' });
    const hints = engine.hints!(s);
    expect(hints.flatMap((h) => [h.move!, ...(h.alike ?? [])]).sort()).toEqual(engine.legalMoves(s).sort());
    expect(hints[0]!.move).toBe(engine.hint(s)!.move);
    expect(hints.at(-1)!.move).toBe('turn');
  });
});

test('G13: no pair now or by any turn still allowed is stuck at once (P12)', () => {
  expect(engine.stuck(position({ cards: { 'p7-1': '2S', 'p7-2': '3H' }, stock: '4C 5C', redeals: 0 }))).toBe(true);
  expect(engine.stuck(position({ cards: { 'p7-1': '2S', 'p7-2': '3H' }, stock: 'JC 5C', redeals: 0 }))).toBe(false);
});
