// Seeded random numbers. The shuffles these give are fixed for ever: banks of winnable deals and
// players' saved games depend on them. Never change the arithmetic here.

export interface Rng {
  /** A fraction from 0 up to, but not including, 1. */
  next(): number;
  /** A whole number from 0 up to, but not including, `limit`. */
  int(limit: number): number;
  pick<T>(items: readonly T[]): T;
  /** A shuffled copy (Fisher-Yates, from the end). */
  shuffle<T>(items: readonly T[]): T[];
}

/** mulberry32 */
export function createRng(seed: number): Rng {
  let a = seed >>> 0;
  const next = (): number => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (limit: number): number => Math.floor(next() * limit);
  return {
    next,
    int,
    pick: (items) => {
      if (items.length === 0) throw new Error('pick: nothing to choose from');
      return items[int(items.length)]!;
    },
    shuffle: <T>(items: readonly T[]): T[] => {
      const out = [...items];
      for (let i = out.length - 1; i > 0; i--) {
        const j = int(i + 1);
        const held = out[i]!;
        out[i] = out[j]!;
        out[j] = held;
      }
      return out;
    },
  };
}

/** 32-bit FNV-1a. */
export function hashText(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * A separate generator for one purpose within a game, so that games with many shuffles need not keep
 * generator state: `rngFor(seed, 'hand', 4)` is always the shuffle of the fourth hand.
 */
export function rngFor(seed: number, ...purpose: (string | number)[]): Rng {
  return createRng(hashText([seed >>> 0, ...purpose].join('/')));
}
