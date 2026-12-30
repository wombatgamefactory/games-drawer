// The parts of a table that aren't cards: who is sitting where, what they say, the score, and the line
// that tells the player what to do. Put them on the table with CardStage.pin.
import { el } from '../ui/dom';

export interface Seat {
  element: HTMLElement;
  /** Whose turn it is. */
  setActive(active: boolean): void;
  /** Small labels: Dealer, Trumps. */
  setBadges(badges: string[]): void;
  /** A line under the name: "2 tricks". */
  setNote(text: string): void;
  /** A speech bubble. Stays until the next `say`, or for `ms` if given. An empty text closes it. */
  say(text: string, ms?: number): void;
}

/** `bubble` is the side the speech bubble opens on: away from the edge of the screen. */
export function createSeat(options: { name: string; bubble: 'above' | 'below' | 'left' | 'right' }): Seat {
  const note = el('span', { class: 'seat-note' });
  const badges = el('span', { class: 'seat-badges' });
  const bubble = el('div', { class: `bubble bubble-${options.bubble}`, role: 'status', 'aria-live': 'polite' });
  const element = el(
    'div',
    { class: 'seat' },
    el('div', { class: 'seat-plate' }, el('span', { class: 'seat-name', text: options.name }), badges, note),
    bubble,
  );
  let timer = 0;
  return {
    element,
    setActive: (active) => element.classList.toggle('is-active', active),
    setBadges: (labels) => badges.replaceChildren(...labels.map((text) => el('span', { class: 'badge', text }))),
    setNote: (text) => {
      note.textContent = text;
    },
    say: (text, ms) => {
      window.clearTimeout(timer);
      bubble.textContent = text;
      bubble.classList.toggle('is-shown', text !== '');
      if (text && ms) timer = window.setTimeout(() => bubble.classList.remove('is-shown'), ms);
    },
  };
}

export interface Scoreboard {
  element: HTMLElement;
  set(id: string, score: number): void;
}

/** Scores side by side, large enough to read at arm's length. */
export function createScoreboard(sides: { id: string; label: string }[], target?: string): Scoreboard {
  const values = new Map<string, HTMLElement>();
  const element = el(
    'div',
    { class: 'scoreboard' },
    ...sides.map((side) => {
      const value = el('span', { class: 'score-value', text: '0' });
      values.set(side.id, value);
      return el('div', { class: 'score-side' }, el('span', { class: 'score-label', text: side.label }), value);
    }),
    target ? el('div', { class: 'score-target', text: target }) : null,
  );
  return {
    element,
    set(id, score) {
      const value = values.get(id);
      if (!value || value.textContent === String(score)) return;
      value.textContent = String(score);
      value.classList.remove('is-changed');
      void value.offsetWidth;
      value.classList.add('is-changed');
    },
  };
}

/** The line that says what to do now. Announced to screen readers. */
export function createPrompt(): { element: HTMLElement; set(text: string): void } {
  const element = el('div', { class: 'prompt', role: 'status', 'aria-live': 'polite' });
  return {
    element,
    set: (text) => {
      if (element.textContent !== text) element.textContent = text;
      element.classList.toggle('is-empty', text === '');
    },
  };
}
