// Hand-built Klondike positions, and G11's definition of a card never needed again.
import type { KlondikeState } from '../../src/games/klondike/engine/klondike';
import { SUITS, rankValue, red } from './helpers';

export function position(part: {
  draw?: number;
  stock?: string[];
  waste?: string[];
  home?: Record<string, number>;
  cols?: { down?: string[]; up?: string[] }[];
}): KlondikeState {
  const cols = part.cols ?? [];
  return {
    draw: (part.draw ?? 1) as 1 | 3,
    stock: part.stock ?? [],
    waste: part.waste ?? [],
    home: { S: 0, H: 0, D: 0, C: 0, ...part.home },
    columns: Array.from({ length: 7 }, (_, i) => ({ down: [...(cols[i]?.down ?? [])], up: [...(cols[i]?.up ?? [])] })),
  };
}

/** G11: a card nothing on the table could still need (Klondike and FreeCell). */
export const safe = (card: string, home: Record<string, number>): boolean =>
  rankValue(card) <= 2 || SUITS.filter((s) => red(`A${s}`) !== red(card)).every((s) => home[s]! >= rankValue(card) - 1);
