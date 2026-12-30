// Development only. Still pictures of the layouts the other solitaires need, with a long column in each,
// to judge legibility. Copy a `layout` from here as a starting point.
import { standardDeck } from '../engine/cards';
import { createRng } from '../engine/rng';
import type { Pile } from '../engine/solitaire';
import { pyramid, row, tableau } from '../solitaire/layouts';
import type { TableLayout, TableSpace } from '../table/layout';

const ids = (prefix: string, count: number) => Array.from({ length: count }, (_, i) => `${prefix}${i + 1}`);
const up = (cards: string[]) => cards.map((id) => ({ id, faceUp: true }));
const down = (cards: string[]) => cards.map((id) => ({ id, faceUp: false }));
const SUIT_SLOTS = (['S', 'H', 'D', 'C'] as const).map((suit) => ({ id: `f${suit}`, label: `${suit} pile`, slot: { suit } }));

interface Example {
  layout(space: TableSpace): TableLayout;
  piles: Pile[];
}

function spider(): Example {
  const deck = createRng(3).shuffle([...standardDeck(), ...standardDeck().map((card) => `${card}-2`)]);
  const take = (count: number) => deck.splice(0, count);
  const run = ['KS-3', 'QS-3', 'JS-3', 'TS-3', '9S-3', '8S-3', '7S-3', '6S-3', '5S-3', '4S-3'];
  const columns = ids('c', 10).map((id, i) => ({ id, cards: i === 6 ? [...down(take(5)), ...up([...take(5), ...run])] : [...down(take(4)), ...up(take(2))] }));
  return {
    layout: (space) => {
      const gap = space.compact ? 0.03 : 0.07;
      const width = 10 * (1 + gap) - gap;
      // The stock and the finished suits go below in portrait, where there is height to spare.
      const tall = space.orientation === 'portrait';
      return {
        width,
        height: tall ? 7 : 4,
        piles: [
          ...tableau(ids('c', 10), { x: 0, y: 0, step: 1 + gap, fan: { direction: 'down', up: 0.28, down: 0.1, room: tall ? undefined : 4.2 } }),
          { id: 'done', label: 'Finished suits', x: 0, bottom: 0, fan: { direction: 'right', up: 0.3, down: 0.3 } },
          { id: 'stock', label: 'Stock', x: width - 1, bottom: 0, slot: 'outline', layer: 1 },
        ],
      };
    },
    piles: [...columns, { id: 'done', cards: up(['KS-9', 'KH-9']) }, { id: 'stock', cards: down(take(20)) }],
  };
}

function freecell(): Example {
  const deck = createRng(5).shuffle(standardDeck());
  const cells = up(deck.splice(0, 2));
  return {
    layout: (space) => {
      const step = space.compact ? 1.05 : 1.1;
      const columns = tableau(ids('c', 8), { x: 0, y: 0, step });
      const slots = ids('cell', 4).map((id) => ({ id, label: 'Free cell', slot: { text: 'Free' } }));
      if (space.orientation === 'landscape') {
        // Cells down the left, home piles down the right, as in Klondike.
        const rail = 1.24;
        const width = rail * 2 + 8 * step - (step - 1);
        return {
          width,
          height: 4.24,
          align: 'middle',
          piles: [...row(slots, { x: 0, y: 0, step: 1.08, down: true }), ...columns.map((c) => ({ ...c, x: c.x + rail })), ...row(SUIT_SLOTS, { x: width - 1, y: 0, step: 1.08, down: true })],
        };
      }
      return {
        width: 8 * step - (step - 1),
        height: 4,
        piles: [...row(slots, { x: 0, y: 0, step }), ...row(SUIT_SLOTS, { x: 4 * step, y: 0, step }), ...columns.map((c) => ({ ...c, y: 1.18 }))],
      };
    },
    piles: [
      ...ids('cell', 4).map((id, i) => ({ id, cards: cells.slice(i, i + 1) })),
      ...SUIT_SLOTS.map(({ id }) => ({ id, cards: [] })),
      ...ids('c', 8).map((id, i) => ({ id, cards: up(deck.splice(0, i === 3 ? 12 : 5)) })),
    ],
  };
}

function pyramidExample(): Example {
  const deck = createRng(8).shuffle(standardDeck());
  const places = pyramid({ rows: 7, x: 0, y: 0, idOf: (r, i) => `p${r}-${i}` });
  return {
    layout: (space) => {
      const wide = space.orientation === 'landscape';
      const across = 7 * 1.08;
      return {
        width: across + (wide ? 1.3 : 0),
        height: wide ? 3.9 : 5.4,
        align: 'middle',
        piles: [
          ...places,
          { id: 'stock', label: 'Stock', x: wide ? across + 0.3 : across / 2 - 1.1, y: wide ? 0 : 4.3, slot: 'again' },
          { id: 'waste', label: 'Second pile', x: wide ? across + 0.3 : across / 2 + 0.1, y: wide ? 1.15 : 4.3, slot: 'outline' },
          { id: 'gone', label: 'Taken away', x: 0, y: 0, hidden: true },
        ],
      };
    },
    piles: [...places.map(({ id }) => ({ id, cards: up(deck.splice(0, 1)) })), { id: 'stock', cards: up(deck.splice(0, 10)) }, { id: 'waste', cards: up(deck.splice(0, 3)) }, { id: 'gone', cards: up(deck) }],
  };
}

export const EXAMPLES: Record<string, () => Example> = { spider, freecell, pyramid: pyramidExample };
