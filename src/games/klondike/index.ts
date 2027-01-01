import { suitWord } from '../../engine/cards';
import { defineSolitaire } from '../../solitaire/define-solitaire';
import { SUIT_PILES, row, tableau } from '../../solitaire/layouts';
import type { TableLayout, TableSpace } from '../../table/layout';
import { klondikeEngine } from './engine/klondike';
import type { KlondikeState } from './engine/klondike';
import { manifest } from './manifest';

const FOUNDATIONS = SUIT_PILES.map((suit) => ({ id: `f${suit}`, label: `${suitWord(suit)} pile`, slot: { suit } }));
const COLUMNS = ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7'];
const TURN = 'Stock: turn over cards';

/**
 * Landscape: spare cards down the left, foundations down the right, so that the columns get the full
 * height. Portrait: the familiar row across the top.
 */
export function klondikeLayout(space: TableSpace): TableLayout {
  const gap = space.compact ? 0.05 : 0.1;
  const step = 1 + gap;
  if (space.orientation === 'landscape') {
    const rail = 0.24;
    const first = 1 + rail;
    const right = first + 7 * step - gap + rail;
    return {
      width: right + 1,
      height: 4.24,
      align: 'middle',
      piles: [
        { id: 'stock', label: 'Stock', press: TURN, x: 0, y: 0, slot: 'again' },
        { id: 'waste', label: 'Turned cards', x: 0, y: 1.1, slot: 'outline', fan: { direction: 'down', up: 0.28, down: 0.28, last: 3 } },
        ...row(FOUNDATIONS, { x: right, y: 0, step: 1.08, down: true }),
        ...tableau(COLUMNS, { x: first, y: 0, step }),
      ],
    };
  }
  return {
    width: 7 * step - gap,
    height: 3.4,
    piles: [
      { id: 'stock', label: 'Stock', press: TURN, x: 0, y: 0, slot: 'again' },
      {
        id: 'waste',
        label: 'Turned cards',
        x: step,
        y: 0,
        slot: 'outline',
        fan: { direction: 'right', up: 0.52, down: 0.52, last: 3, room: 2 * step - gap },
      },
      ...row(FOUNDATIONS, { x: 3 * step, y: 0, step }),
      ...tableau(COLUMNS, { x: 0, y: 1.18, step }),
    ],
  };
}

export const game = defineSolitaire<KlondikeState>({
  manifest,
  engine: klondikeEngine,
  layout: (space, state) => {
    const layout = klondikeLayout(space);
    // K10: with Draw 1 the turned cards lie squared up; with Draw 3 the top three are fanned.
    if (state.draw === 1) for (const pile of layout.piles) if (pile.id === 'waste') delete pile.fan;
    return layout;
  },
  dealFrom: 'stock',
});
