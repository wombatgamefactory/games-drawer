// Where Spider's cards go. Ten columns need all the width, so the stock and the finished suits sit
// down the side in landscape (the columns keep the full height) and across the top in portrait.
import { row, tableau } from '../../solitaire/layouts';
import type { PilePlace, TableLayout, TableSpace } from '../../table/layout';

const COLUMNS = Array.from({ length: 10 }, (_, i) => `c${i + 1}`);
const STOCK = Array.from({ length: 5 }, (_, i) => `st${i + 1}`);
const DONE = Array.from({ length: 8 }, (_, i) => `f${i + 1}`);

export function spiderLayout(space: TableSpace): TableLayout {
  const gap = space.compact ? 0.03 : 0.05;
  const step = 1 + gap;
  const columns = 10 * step - gap;
  const done = (place: (i: number) => { x: number; y: number }): PilePlace[] =>
    DONE.map((id, i) => ({ id, label: 'Finished suits', ...place(i), layer: i, slot: i === 0 ? 'outline' : 'none' }));
  // Each deal still to come shows as its own edge; the last pile lies on top and is dealt first.
  const stock = (place: (i: number) => Partial<PilePlace> & { x: number }): PilePlace[] =>
    STOCK.map((id, i) => ({ id, label: 'Stock', press: 'Stock: deal a card onto every column', ...place(i), layer: i, slot: i === 0 ? 'outline' : 'none' }));

  if (space.orientation === 'landscape') {
    const rail = columns + 0.14;
    return {
      width: rail + 1,
      height: 4.5,
      piles: [
        ...tableau(COLUMNS, { x: 0, y: 0, step, fan: { direction: 'down', up: 0.28, down: 0.11 } }),
        ...done((i) => ({ x: rail, y: i * 0.25 })),
        ...stock((i) => ({ x: rail, bottom: i * 0.09 })),
      ],
      pins: [
        { id: 'done-label', x: rail + 0.5, y: 2.98 },
        { id: 'stock-label', x: rail + 0.5, bottom: 1.62 },
      ],
    };
  }

  // A phone's cards are small beside the words, which then need more room between them.
  const phone = space.compact;
  return {
    width: columns,
    height: 5.4,
    piles: [
      ...row(
        DONE.map((id, i) => ({ id, label: 'Finished suits', slot: i === 0 ? ('outline' as const) : ('none' as const) })),
        { x: 0, y: 0, step: phone ? 0.45 : 0.62 },
      ).map((place, i) => ({ ...place, layer: i })),
      ...stock((i) => ({ x: columns - 1 - i * 0.2, y: 0 })),
      ...tableau(COLUMNS, { x: 0, y: 1.2, step, fan: { direction: 'down', up: 0.33, down: 0.13 } }),
    ],
    pins: [
      { id: 'done-label', x: phone ? 5.35 : 6.15, y: 0.5 },
      { id: 'stock-label', x: columns - (phone ? 2.85 : 2.55), y: 0.5 },
    ],
  };
}
