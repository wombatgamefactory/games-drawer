// The count, one combination at a time, in words. Optionally the player counts their own hand first.
import { button } from '../../ui/components';
import { el } from '../../ui/dom';
import { showing } from './engine/cribbage';
import type { CribbageState } from './engine/cribbage';
import { calls } from './engine/words';

export interface ShowPanelHandlers {
  next(): void;
  guess(count: number): void;
  /** "Just show me". */
  skip(): void;
  /** "Just the total": the rest of this hand's count at once. */
  total(): void;
}

const titleOf = (mine: boolean, crib: boolean): string => `${mine ? 'Your' : 'The computer’s'} ${crib ? 'crib' : 'hand'}`;

/**
 * `ask` is true when the player wants to count their own hand and hasn't yet for this one.
 * `onlyTotal` when they asked for this hand's total without the count.
 */
export function drawShowPanel(panel: HTMLElement, state: CribbageState, ask: boolean, onlyTotal: boolean, handlers: ShowPanelHandlers): void {
  const hand = showing(state)!;
  const { items, total } = hand.count;
  const { step, guess, index } = state.show!;
  const mine = hand.owner === 'player';
  const heading = el('h2', { class: 'cribbage-show-title', text: titleOf(mine, hand.crib) });

  if (ask) {
    panel.replaceChildren(
      heading,
      el('p', { class: 'cribbage-show-lead', text: 'Count it first. What do you make it?' }),
      el(
        'div',
        { class: 'cribbage-numbers' },
        ...Array.from({ length: 30 }, (_v, n) =>
          el('button', { type: 'button', class: 'cribbage-number', 'data-guess': n, text: String(n), on: { click: () => handlers.guess(n) } }),
        ),
      ),
      button({ label: 'Just show me', look: 'plain', id: 'skip-guess', onPress: () => handlers.skip() }),
    );
    return;
  }

  const spoken = calls(items);
  const running = items.slice(0, step).reduce((sum, item) => sum + item.points, 0);
  const finished = step >= items.length;
  const over = state.phase === 'over';

  let verdict: string | null = null;
  if (guess !== null) {
    verdict = guess === total ? `You made it ${guess}. Spot on.` : `You made it ${guess}. It comes to ${total} – here’s how.`;
  }

  let call: string;
  if (onlyTotal) call = finished ? `${total} ${total === 1 ? 'point' : 'points'}` : '';
  else if (step > 0) call = spoken[step - 1]!;
  else if (items.length === 0) call = 'Nothing in this one';
  else call = 'Tap “Count” to go through it';

  let label = step === 0 ? 'Count' : 'Next';
  if (finished) {
    const after = [showing({ ...state, show: { index: 1, step: 0, guess: null } }), showing({ ...state, show: { index: 2, step: 0, guess: null } })][index];
    label = after ? `On to ${titleOf(after.owner === 'player', after.crib).replace(/^Y/, 'y').replace(/^T/, 't')}` : 'Finish counting';
  }

  const list = el(
    'ol',
    { class: 'cribbage-calls' },
    ...spoken.slice(0, step).map((text, i) =>
      el('li', { class: i === step - 1 ? 'is-current' : '' }, el('span', { text }), el('span', { class: 'cribbage-plus', text: `+${items[i]!.points}` })),
    ),
  );
  // Nothing to press while the points are being pegged.
  const pegging = onlyTotal && !finished && !over;
  panel.replaceChildren(
    el('div', { class: 'cribbage-show-head' }, heading, el('span', { class: 'cribbage-show-with', text: 'with the cut card' })),
    verdict ? el('p', { class: 'cribbage-verdict', text: verdict }) : '',
    el('p', { class: 'cribbage-call', 'aria-live': 'polite', text: call }),
    onlyTotal ? '' : list,
    el(
      'div',
      { class: 'cribbage-show-foot' },
      onlyTotal ? '' : el('div', { class: 'cribbage-total' }, el('span', { text: finished ? 'Total' : 'So far' }), el('strong', { text: String(running) })),
      !onlyTotal && !finished && !over ? button({ label: 'Just the total', look: 'plain', id: 'just-total', onPress: () => handlers.total() }) : '',
      over
        ? el('p', { class: 'cribbage-show-lead', text: `${mine ? 'You reach' : 'The computer reaches'} 121.` })
        : pegging
          ? ''
          : button({ label, look: 'primary', id: 'next', onPress: () => handlers.next() }),
    ),
  );
  // Keep the latest call in sight when the list is longer than the panel.
  list.scrollTop = list.scrollHeight;
}
