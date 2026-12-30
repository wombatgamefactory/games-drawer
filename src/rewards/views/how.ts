// "How pieces work" (RW32).
import type { Disposer } from '../../contracts/game';
import { el } from '../../ui/dom';
import { HOW_PIECES_WORK } from '../engine/words';

/** One jigsaw piece, as a mark beside each paragraph. */
const PIECE =
  '<svg viewBox="-8 -8 56 56" aria-hidden="true"><path d="M0 0H14C16 1 17 0 16 -3C13 -9 27 -9 24 -3C23 0 24 1 26 0H40V14C39 16 40 17 43 16C49 13 49 27 43 24C40 23 39 24 40 26V40H0V26C1 24 0 23 -3 24C-9 27 -9 13 -3 16C0 17 1 16 0 14Z"/></svg>';

export function mountHowPiecesWork(element: HTMLElement): Disposer {
  element.append(
    el(
      'div',
      { class: 'rewards-how' },
      ...HOW_PIECES_WORK.map((text) => el('div', { class: 'rewards-how-part' }, el('span', { class: 'rewards-how-mark', html: PIECE }), el('p', { text }))),
    ),
  );
  return () => undefined;
}
