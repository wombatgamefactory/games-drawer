// The odds table (V10): on the screen the whole time, with what each hand pays for the coins now in play.
import { el } from '../../ui/dom';
import { HAND_NAMES, HANDS, MAX_BET, NOTHING, pays } from './engine/hands';
import type { HandRank } from './engine/hands';

export interface OddsShown {
  bet: number;
  /** The line the cards on the table make now. */
  lit: HandRank;
  /** The line a hint is going for. */
  aim: HandRank;
}

export function createOdds(): { element: HTMLElement; set(shown: OddsShown): void } {
  const column = el('th', { scope: 'col', class: 'videopoker-odds-bet' });
  const lines = HANDS.slice(0, NOTHING).map((kind, rank) => {
    const amount = el('td', {});
    const row = el('tr', { 'data-hand': kind }, el('th', { scope: 'row', text: HAND_NAMES[kind] }), amount);
    return { rank, row, amount };
  });
  const element = el(
    'section',
    { class: 'videopoker-odds', 'aria-label': 'What each hand pays' },
    el(
      'table',
      {},
      el('thead', {}, el('tr', {}, el('th', { scope: 'col', text: 'What pays' }), column)),
      el('tbody', {}, ...lines.map((line) => line.row)),
    ),
    el('p', { class: 'videopoker-odds-note', text: `A pair of Jacks, Queens, Kings or Aces is the least that pays. A royal flush pays extra with ${MAX_BET} coins.` }),
  );
  return {
    element,
    set({ bet, lit, aim }) {
      column.textContent = `With ${bet} ${bet === 1 ? 'coin' : 'coins'}`;
      for (const { rank, row, amount } of lines) {
        amount.textContent = pays(rank, bet).toLocaleString('en-GB');
        row.classList.toggle('is-lit', rank === lit);
        row.classList.toggle('is-aim', rank === aim && rank !== lit);
        if (rank === lit) row.setAttribute('aria-current', 'true');
        else row.removeAttribute('aria-current');
      }
    },
  };
}
