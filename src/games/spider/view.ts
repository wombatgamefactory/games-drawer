// What Spider adds to the shared solitaire screen: the two counts on the table, the moment in which a
// completed suit is seen whole, and its small celebration.
import { suitOf, suitWord, valueOf } from '../../engine/cards';
import type { Pile } from '../../engine/solitaire';
import type { CardStage, ShowOptions } from '../../table/stage';
import { el, wait } from '../../ui/dom';
import { spiderEngine } from './engine/spider';
import type { SpiderState } from './engine/spider';

/** How long a completed suit stays on the table. */
export const HOLD_MS = 950;

/** The cards of every run from King down to Ace still lying in a column: only seen in passing (S8). */
export function completedRuns(piles: readonly Pile[]): string[] {
  return piles.flatMap((pile) => {
    if (!pile.id.startsWith('c') || pile.cards.length < 13) return [];
    const run = pile.cards.slice(-13);
    const whole = run.every((card, i) => card.faceUp && valueOf(card.id) === 13 - i && suitOf(card.id) === suitOf(run[0]!.id));
    return whole ? run.map((card) => card.id) : [];
  });
}

export function countsText(piles: readonly Pile[]): { stock: string; done: string } {
  const filled = (prefix: string): number => piles.filter((p) => p.id.startsWith(prefix) && p.cards.length > 0).length;
  const deals = filled('st');
  return {
    stock: deals === 0 ? 'No deals left' : `${deals} ${deals === 1 ? 'deal' : 'deals'} left`,
    done: `${filled('f')} of 8 suits`,
  };
}

/** The hooks of the shared solitaire screen that Spider fills in. */
export function tableWords() {
  const stock = el('div', { class: 'spider-label', 'data-label': 'stock' });
  const done = el('div', { class: 'spider-label', 'data-label': 'done' });
  return {
    setUp(stage: CardStage): void {
      stage.element.classList.add('spider-stage');
      stage.pin('stock-label', stock);
      stage.pin('done-label', done);
    },
    /** Every redraw keeps the counts right. */
    dress(stage: CardStage, state: SpiderState): void {
      const text = countsText(spiderEngine.piles(state));
      stock.textContent = text.stock;
      done.textContent = text.done;
      stage.flag('spider-complete');
    },
    /** A finished suit is held where it lies, then leaves card by card. */
    async passing(stage: CardStage, state: SpiderState): Promise<ShowOptions | void> {
      const complete = completedRuns(spiderEngine.piles(state));
      if (complete.length === 0 || !stage.element.isConnected) return;
      stage.flag('spider-complete', complete);
      await wait(HOLD_MS);
      return { stagger: 35 };
    },
  };
}

/** One soft swell of the newly finished pile. */
export function celebrateSuit(stage: CardStage, pile: string, still: boolean): void {
  const card = stage.element.querySelector(`.card[data-pile="${pile}"][data-top] .card-in`);
  if (!card || still) return;
  const glow = (spread: number): string => `0 0 0 ${spread}px var(--gold), 0 0 ${spread * 6}px ${spread * 2}px rgb(242 193 78 / 0.6)`;
  card.animate(
    [
      { transform: 'scale(1)', boxShadow: glow(0) },
      { transform: 'scale(1.14)', boxShadow: glow(4), offset: 0.35 },
      { transform: 'scale(1)', boxShadow: glow(0) },
    ],
    { duration: 1100, easing: 'ease-in-out' },
  );
}

export const clearedText = (card: string, done: number): string => `The ${suitWord(suitOf(card))} are complete. ${done} of 8 suits done.`;
