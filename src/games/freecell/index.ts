import { suitWord } from '../../engine/cards';
import type { GameModule } from '../../contracts/game';
import { defineSolitaire } from '../../solitaire/define-solitaire';
import { SUIT_PILES, row, tableau } from '../../solitaire/layouts';
import type { TableLabel, TableLayout, TableSpace } from '../../table/layout';
import { CELLS, COLUMNS, freecellEngine } from './engine/freecell';
import type { FreeCellState } from './engine/freecell';
import { manifest } from './manifest';
import './freecell.css';

const CELL_PLACES = CELLS.map((id) => ({ id, label: 'Free cell', slot: { text: 'Free' } }));
const HOME_PLACES = SUIT_PILES.map((suit) => ({ id: `f${suit}`, label: `${suitWord(suit)} home pile`, slot: { suit } }));

/** A name over a group of places, which the stylesheet makes just words. */
const caption = (id: string, text: string, x: number): TableLabel => ({ id, text, x, y: 0 });

/**
 * Landscape: free cells down the left, home piles down the right, so that the columns get the full
 * height. Portrait: both across the top with a clear gap between them.
 */
export function freecellLayout(space: TableSpace): TableLayout {
  const step = space.compact ? 1.04 : 1.1;
  const under = space.compact ? 0.36 : 0.23; // room for the captions
  if (space.orientation === 'landscape') {
    const rail = 1.34;
    const width = rail * 2 + 8 * step - (step - 1);
    return {
      width,
      height: 4.24 + under,
      align: 'middle',
      piles: [
        ...row(CELL_PLACES, { x: 0, y: under, step: 1.08, down: true }),
        ...tableau(COLUMNS, { x: rail, y: under, step }),
        ...row(HOME_PLACES, { x: width - 1, y: under, step: 1.08, down: true }),
      ],
      labels: [caption('caption-cells', 'Free cells', 0), caption('caption-home', 'Home piles', width - 1)],
    };
  }
  const width = 8 * step - (step - 1);
  const cellStep = space.compact ? 1.01 : 1.05;
  const home = width - 1 - 3 * cellStep;
  return {
    width,
    height: 4 + under,
    labels: [caption('caption-cells', 'Free cells', 1.5 * cellStep), caption('caption-home', 'Home piles', home + 1.5 * cellStep)],
    piles: [
      ...row(CELL_PLACES, { x: 0, y: under, step: cellStep }),
      ...row(HOME_PLACES, { x: home, y: under, step: cellStep }),
      ...tableau(COLUMNS, { x: 0, y: under + 1.2, step }),
    ],
  };
}

const solitaire = defineSolitaire<FreeCellState>({
  manifest,
  engine: freecellEngine,
  layout: freecellLayout,
  dealFrom: `f${SUIT_PILES[0]}`,
});

export const game: GameModule<FreeCellState> = {
  ...solitaire,
  mount(context) {
    context.root.classList.add('freecell-table');
    return solitaire.mount(context);
  },
};
