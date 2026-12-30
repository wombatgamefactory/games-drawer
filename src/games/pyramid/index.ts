import type { GameModule } from '../../contracts/game';
import type { Spot } from '../../engine/solitaire';
import { defineSolitaire } from '../../solitaire/define-solitaire';
import { pyramid } from '../../solitaire/layouts';
import type { PilePlace, TableLabel, TableLayout, TableSpace } from '../../table/layout';
import { PLACES, ROWS, canRedeal, cardsLeft, chosenWords, availableAt, isFree, pyramidEngine, redealsLeft } from './engine/pyramid';
import type { PyramidState } from './engine/pyramid';
import { manifest } from './manifest';
import './pyramid.css';

const PROMPT = 'Tap two cards that make 13.';

const redealWords = (s: PyramidState): string => {
  const left = redealsLeft(s);
  if (left === Infinity) return 'redeals: no limit';
  return left === 0 ? 'no redeals left' : `${left} ${left === 1 ? 'redeal' : 'redeals'} left`;
};

const cardsWords = (count: number): string => `${count} pyramid ${count === 1 ? 'card' : 'cards'}`;

/** A label, which the stylesheet turns into a few words or (with `button`) a button. */
const words = (id: string, text: string, x: number, y: number, button = false): TableLabel => ({ id, text, x, y, button });

/** The button under the spare cards, and how many extra trips are left. */
function controls(state: PyramidState, x: number, y: number, noteBelow: number): TableLabel[] {
  const [id, text] = state.stock.length > 0 ? ['turn', 'Turn a card'] : canRedeal(state) ? ['redeal', 'Go round again'] : ['spent', 'No turns left'];
  const left = redealsLeft(state);
  const note = left === Infinity ? 'No limit on redeals' : redealWords(state).replace(/^n/, 'N');
  return [words(id!, text!, x, y, true), words('left', note, x, y + noteBelow)];
}

export function pyramidLayout(space: TableSpace, state: PyramidState): TableLayout {
  const wide = space.orientation === 'landscape';
  const across = space.compact ? 1.05 : 1.08;
  const down = wide ? 0.52 : 0.6;
  // A phone's cards are small, but words and buttons stay their size: they need more room between.
  const roomy = space.compact ? 1 : 0;
  const width = ROWS * across;
  const height = 1 + (ROWS - 1) * down;
  const places = pyramid({ rows: ROWS, x: 0, y: 0, across, down, idOf: (r, i) => `p${r}-${i}` });
  const captions = (x: number, gap: number, y: number): TableLabel[] => [
    words('caption-stock', 'Stock', x, y),
    words('caption-waste', 'Second pile', x + gap, y),
    ...controls(state, x + (gap - 1.3) / 2, y + 1.3 + roomy * 0.28, 0.56 + roomy * 0.3),
  ];
  const spares = (x: number, gap: number, y: number): PilePlace[] => [
    { id: 'stock', label: 'Stock', x, y: y + 0.22 + roomy * 0.18, slot: 'outline' },
    { id: 'waste', label: 'Second pile', x: x + gap, y: y + 0.22 + roomy * 0.18, slot: 'outline' },
    // Taken cards fade on their way here.
    { id: 'gone', label: 'Taken away', x: x + gap, y: y + 1.25, hidden: true },
  ];
  if (wide) {
    const side = width + 0.45;
    const gap = 1.25;
    return {
      width: side + gap + 1.1,
      height: height + 0.1,
      align: 'middle',
      piles: [...places, ...spares(side, gap, 0.75)],
      labels: [...captions(side, gap, 0.75), words('prompt', PROMPT, side + gap / 2, 0.1)],
    };
  }
  const gap = 1.3 + roomy * 0.6;
  const x = width / 2 - (gap + 1) / 2;
  const top = height + 0.55 + roomy * 0.5;
  return {
    width: width + 0.02,
    height: top + 2.15 + roomy * 0.65,
    align: 'middle',
    piles: [...places, ...spares(x, gap, top)],
    labels: [words('prompt', PROMPT, width / 2 - 0.5, height + 0.12), ...captions(x, gap, top)],
  };
}

/** Say how it went, warmly, when there is nothing more to be done. */
export function stuckMessage(left: number): string {
  const cleared = PLACES.length - left;
  const onwards = 'You could undo a few moves and try another way, or deal again.';
  if (cleared === 0) return `A tricky deal: all 28 pyramid cards are still there. ${onwards}`;
  const praise = left <= 3 ? 'So close. ' : left <= 14 ? 'Well played. ' : 'A tricky deal. ';
  return `${praise}You cleared ${cleared} of the 28 pyramid cards, with ${left <= 3 ? 'just ' : ''}${left} left. ${onwards}`;
}

/** The line on the table: what to do, what is wanted, or that there is nothing more. */
function promptText(state: PyramidState, chosen: Spot | null): string {
  if (chosen) return chosenWords(availableAt(state, chosen.pile)!);
  const left = cardsLeft(state);
  return left > 0 && pyramidEngine.stuck(state) ? `No more pairs. ${cardsWords(left)} left.` : PROMPT;
}

const solitaire = defineSolitaire<PyramidState>({
  manifest,
  engine: pyramidEngine,
  layout: (space, state) => pyramidLayout(space, state),
  tap: 'choose',
  dealFrom: 'stock',
  status: redealWords,
  prompt: { label: 'prompt', text: promptText },
  // Shade the cards that can't be used yet.
  dress: (stage, state) => {
    stage.flag(
      'pyramid-covered',
      state.pyramid.filter((card, i): card is string => card !== null && !isFree(state, i)),
    );
  },
  stuckNotice: (state) => ({ title: 'No more pairs', message: stuckMessage(cardsLeft(state)) }),
  result: (state, moves) => {
    const left = cardsLeft(state);
    return {
      measures: { cardsLeft: left },
      highlights: { cardsLeft: left, draws: moves.filter((move) => move === 'turn').length },
      summary: [left === 0 ? 'Pyramid cleared' : `${cardsWords(left)} left`, `${moves.length} ${moves.length === 1 ? 'move' : 'moves'}`],
    };
  },
});

export const game: GameModule<PyramidState> = {
  ...solitaire,
  mount(context) {
    context.root.classList.add('pyramid-table');
    return solitaire.mount(context);
  },
};
