// Pieces settling into place one at a time (RW22): 350 ms apart, skipped by a tap, at once under
// reduced motion.
import type { Jigsaw } from '../jigsaw';

export const PIECE_GAP_MS = 350;

export interface Reveal {
  /** Put every piece in place now. */
  skip(): void;
  /** Stop without finishing, when the screen has gone. */
  stop(): void;
  done: Promise<void>;
}

export function reveal(picture: Jigsaw, to: number, still: boolean): Reveal {
  let timer = 0;
  let finish: () => void = () => {};
  const done = new Promise<void>((resolve) => {
    finish = () => {
      window.clearTimeout(timer);
      picture.element.setAttribute('data-reveal', 'done');
      resolve();
    };
  });
  const step = () => {
    picture.add(true);
    // The last one is left to land before anything else happens.
    timer = window.setTimeout(picture.count < to ? step : finish, picture.count < to ? PIECE_GAP_MS : 700);
  };
  const skip = () => {
    picture.showUpTo(to);
    finish();
  };
  picture.element.setAttribute('data-reveal', 'revealing');
  if (still || picture.count >= to) skip();
  else timer = window.setTimeout(step, PIECE_GAP_MS);
  return { skip, stop: () => window.clearTimeout(timer), done };
}
