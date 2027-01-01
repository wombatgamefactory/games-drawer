// Building blocks for solitaire layouts. Combine them in a game's `layout` function; everything is in
// card units (see src/table/layout.ts). dev/table.html#spider, #freecell and #pyramid show each in use.
import type { Suit } from '../engine/cards';
import type { Fan, PilePlace } from '../table/layout';

/**
 * The order the four suit piles are shown in. Not SUITS: that is the order of the pack before it is
 * shuffled, so changing it would change every deal.
 */
export const SUIT_PILES: readonly Suit[] = ['H', 'D', 'C', 'S'];

/** The usual downward fan: enough of each face-up card shows to read its rank and suit. */
export const COLUMN_FAN: Fan = { direction: 'down', up: 0.28, down: 0.13 };

/** A row of columns: `tableau(['c1', 'c2'...], { x: 0, y: 1.2, step: 1.1 })`. */
export function tableau(ids: readonly string[], options: { x: number; y: number; step: number; fan?: Fan }): PilePlace[] {
  return ids.map((id, i) => ({
    id,
    label: `Column ${i + 1}`,
    x: options.x + i * options.step,
    y: options.y,
    slot: 'outline',
    fan: options.fan ?? COLUMN_FAN,
  }));
}

/** Single places side by side: cells, foundations. */
export function row(places: readonly Pick<PilePlace, 'id' | 'label' | 'slot'>[], options: { x: number; y: number; step: number; down?: boolean }): PilePlace[] {
  return places.map((place, i) => ({
    slot: 'outline',
    ...place,
    x: options.x + (options.down ? 0 : i * options.step),
    y: options.y + (options.down ? i * options.step : 0),
  }));
}

/**
 * A pyramid of one-card piles, each lower row lying over the one above. `idOf(row, i)` counts from 1.
 * It is `rows * across` card widths wide and `1 + (rows - 1) * down` card heights tall.
 */
export function pyramid(options: { rows: number; x: number; y: number; across?: number; down?: number; idOf(row: number, i: number): string }): PilePlace[] {
  const across = options.across ?? 1.08;
  const down = options.down ?? 0.48;
  const middle = options.x + (options.rows * across) / 2;
  return Array.from({ length: options.rows }, (_, r) =>
    Array.from({ length: r + 1 }, (_card, i) => ({
      id: options.idOf(r + 1, i + 1),
      label: `Row ${r + 1}, card ${i + 1}`,
      x: middle + (i - (r + 1) / 2) * across + (across - 1) / 2,
      y: options.y + r * down,
      layer: r,
    })),
  ).flat();
}
