// The dice both dice games share: large flat dice drawn here, in white and four colours, and a throw that
// tumbles briefly and settles. Each colour has its own small mark as well, so that no die or row is told
// apart by colour alone. Nothing here knows the rules of any game.
import './dice.css';
import { el } from '../ui/dom';
import { COLOUR_NAMES, dieSvg } from './face';
import type { DieColour } from './face';

export * from './face';

export interface Die {
  element: HTMLElement;
  readonly value: number;
  set(value: number): void;
  setKept(kept: boolean): void;
}

/** With `onPress` the die is a button that can be kept; without, it is only there to be read. */
export function createDie(options: { colour?: DieColour; onPress?: () => void } = {}): Die {
  const colour = options.colour ?? 'white';
  const face = el('span', { class: 'die-holder' });
  const tag = el('span', { class: 'die-tag', text: 'Kept', 'aria-hidden': 'true' });
  const element = options.onPress
    ? el('button', { type: 'button', class: 'die', on: { click: options.onPress } }, face, tag)
    : el('div', { class: 'die', role: 'img' }, face);
  element.dataset.colour = colour;
  let value = -1;
  let kept = false;
  const describe = () => {
    const what = `${COLOUR_NAMES[colour]} die${value > 0 ? ` showing ${value}` : ', not thrown'}`;
    element.setAttribute('aria-label', kept ? `${what}, kept` : what);
  };
  const die: Die = {
    element,
    get value() {
      return value;
    },
    set(next) {
      if (next === value) return;
      value = next;
      face.innerHTML = dieSvg(next, colour);
      element.dataset.value = String(next);
      describe();
    },
    setKept(next) {
      kept = next;
      element.classList.toggle('is-kept', next);
      if (options.onPress) element.setAttribute('aria-pressed', String(next));
      describe();
    },
  };
  die.set(0);
  die.setKept(false);
  return die;
}

export interface Throw {
  /** Resolves when every die has settled on its value. */
  done: Promise<void>;
  /** A tap: settle at once. */
  hurry(): void;
}

/** How long a tumble lasts. Nothing under reduced motion, nor at the quick speed. */
export function tumbleMs(speed: string, reducedMotion: boolean): number {
  return reducedMotion || speed === 'quick' ? 0 : speed === 'relaxed' ? 850 : 600;
}

const FRAME_MS = 90;

/** Tumble these dice and settle them on their values. */
export function throwDice(dice: { die: Die; value: number }[], ms: number): Throw {
  let finish = (): void => undefined;
  const done = new Promise<void>((resolve) => {
    let timer = 0;
    let frame = 0;
    finish = () => {
      window.clearInterval(timer);
      finish = () => undefined;
      for (const { die, value } of dice) {
        die.element.classList.remove('is-tumbling');
        die.set(value);
      }
      resolve();
    };
    if (ms <= 0 || dice.length === 0) return finish();
    for (const { die } of dice) die.element.classList.add('is-tumbling');
    const started = performance.now();
    timer = window.setInterval(() => {
      frame += 1;
      if (performance.now() - started >= ms) return finish();
      // Faces that look jumbled without needing chance: each die steps round at its own pace.
      for (const [i, { die }] of dice.entries()) die.set(((frame * (i % 2 ? 5 : 1) + i * 2) % 6) + 1);
    }, FRAME_MS);
  });
  return { done, hurry: () => finish() };
}
