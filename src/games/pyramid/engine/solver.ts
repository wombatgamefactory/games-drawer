// A small Pyramid solver, used for hints. It looks for a way to clear the whole pyramid, depth first,
// and gives up after `budget` positions.
//
// The spare cards never change order, so they are one list (second pile first, bottom up, then the
// stock from its top) with a mark between them: the card before the mark tops the second pile, the
// card after it tops the stock.
import { valueOf } from '../../../engine/cards';
import type { Move } from '../../../engine/engine';
import { PLACES, coversOf } from './places';
import type { PyramidState } from './pyramid';

/** For each place, a bit for every place lying over it, however far down, and itself. */
const under: number[] = PLACES.map(() => 0);
for (let i = PLACES.length - 1; i >= 0; i--) {
  under[i] = coversOf(i).reduce((mask, c) => mask | under[c]!, 1 << i);
}

/** Moves that clear the pyramid from here, or null if none was found within the budget. */
export function solve(start: PyramidState, budget: number): Move[] | null {
  const pyramid = start.pyramid.map((card) => (card ? valueOf(card) : 0));
  const spare = [...start.waste, ...[...start.stock].reverse()].map(valueOf);
  const all = pyramid.reduce((mask, value, i) => (value ? mask | (1 << i) : mask), 0);
  const covers = PLACES.map((_p, i) => coversOf(i).reduce((mask, c) => mask | (1 << c), 0));
  // For each place, the pyramid places holding a card that could pair with it (never one above or below it).
  const partners = pyramid.map((value, i) =>
    pyramid.reduce((mask, other, j) => (value && other === 13 - value && !(under[i]! & (1 << j)) && !(under[j]! & (1 << i)) ? mask | (1 << j) : mask), 0),
  );
  const seen = new Set<string>();
  const line: Move[] = [];
  let looked = 0;

  /** Is there a pyramid card left that nothing can ever pair with? */
  const lost = (left: number, deck: number): boolean => {
    for (let i = 0; i < 28; i++) {
      const value = pyramid[i]!;
      if (!(left & (1 << i)) || value === 13 || partners[i]! & left) continue;
      let found = false;
      for (let j = 0; j < spare.length && !found; j++) found = (deck & (1 << j)) !== 0 && spare[j] === 13 - value;
      if (!found) return true;
    }
    return false;
  };

  /** `mark` is the place in `spare` where the stock starts. */
  const go = (left: number, deck: number, mark: number, redeals: number): boolean => {
    if (left === 0) return true;
    if (++looked > budget) return false;
    const key = `${left},${deck},${mark},${redeals}`;
    if (seen.has(key)) return false;
    seen.add(key);
    if (lost(left, deck)) return false;

    let stockAt = mark;
    while (stockAt < spare.length && !(deck & (1 << stockAt))) stockAt++;
    let wasteAt = mark - 1;
    while (wasteAt >= 0 && !(deck & (1 << wasteAt))) wasteAt--;

    const free: { name: string; value: number; bit: number; spare: number }[] = [];
    for (let i = 27; i >= 0; i--) {
      if (left & (1 << i) && !(covers[i]! & left)) free.push({ name: PLACES[i]!.id, value: pyramid[i]!, bit: 1 << i, spare: 0 });
    }
    if (wasteAt >= 0) free.push({ name: 'waste', value: spare[wasteAt]!, bit: 0, spare: 1 << wasteAt });
    if (stockAt < spare.length) free.push({ name: 'stock', value: spare[stockAt]!, bit: 0, spare: 1 << stockAt });

    const take = (move: Move, bits: number, cards: number): boolean => {
      line.push(move);
      if (go(left & ~bits, deck & ~cards, mark, redeals)) return true;
      line.pop();
      return false;
    };
    // Taking a free King is never a mistake, so nothing else need be tried.
    const king = free.find((c) => c.value === 13);
    if (king) return take(king.name, king.bit, king.spare);

    const pairs: [number, number][] = [];
    for (let a = 0; a < free.length; a++) {
      for (let b = a + 1; b < free.length; b++) if (free[a]!.value + free[b]!.value === 13) pairs.push([a, b]);
    }
    const useful = pairs.filter(([a, b]) => free[a]!.bit | free[b]!.bit);
    for (const [a, b] of useful) {
      if (take(`${free[a]!.name}+${free[b]!.name}`, free[a]!.bit | free[b]!.bit, free[a]!.spare | free[b]!.spare)) return true;
    }
    const turn = (move: Move, at: number, remaining: number): boolean => {
      line.push(move);
      if (go(left, deck, at, remaining)) return true;
      line.pop();
      return false;
    };
    if (stockAt < spare.length) {
      if (turn('turn', stockAt + 1, redeals)) return true;
    } else if (wasteAt >= 0 && redeals !== 0) {
      if (turn('redeal', 0, redeals < 0 ? redeals : redeals - 1)) return true;
    }
    // Last of all, two spare cards together: it helps only by uncovering what lies beneath them.
    for (const [a, b] of pairs) {
      if (!(free[a]!.bit | free[b]!.bit) && take(`${free[a]!.name}+${free[b]!.name}`, 0, free[a]!.spare | free[b]!.spare)) return true;
    }
    return false;
  };

  const deck = spare.length === 0 ? 0 : (1 << spare.length) - 1;
  const redeals = start.redeals < 0 ? -1 : start.redeals - start.redealsUsed;
  return go(all, deck, start.waste.length, redeals) ? line : null;
}
