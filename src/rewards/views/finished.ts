// The finished-picture moment (RW23), and the overflow onto the next picture (RW21). A completion stays
// in the state until its screen has been closed, so it survives the app being killed.
import { button } from '../../ui/components';
import { el } from '../../ui/dom';
import { overflowText, WORDS } from '../engine/words';
import { jigsaw } from '../jigsaw';
import type { RewardsApp, RewardsCore } from '../service';
import { PIECES } from '../engine/values';
import { openOverlay } from './overlay';
import { borrow } from './photo';
import { reveal } from './reveal';

type Choice = 'album' | 'carry' | 'gone';
export type Outcome = 'album' | 'done';

export function createFinisher(app: RewardsApp, core: RewardsCore) {
  let running: Promise<Outcome> | null = null;

  async function moments(): Promise<Outcome> {
    let shown = 0;
    for (const { photoId, round } of [...core.state.unseenCompletions]) {
      const photo = await borrow(app.photos, photoId);
      // Kept for another day if it can't be shown.
      if (!photo) continue;
      const choice = await new Promise<Choice>((resolve) => {
        const overlay = openOverlay(WORDS.complete, 'rewards-finished', () => {
          photo.release();
          resolve('gone');
        });
        const answer = (value: Choice) => {
          resolve(value);
          overlay.close();
        };
        const picture = jigsaw({
          photoId,
          round,
          order: Array.from({ length: PIECES }, (_, i) => i),
          width: photo.width,
          height: photo.height,
          src: photo.src,
          count: PIECES,
          label: photo.caption ?? 'Your finished picture',
        });
        const still = app.platform.reducedMotion();
        picture.element.classList.toggle('is-whole', still);
        overlay.box.append(
          el('div', { class: 'rewards-finished-stage' }, picture.element),
          el(
            'div',
            { class: 'rewards-finished-words' },
            photo.caption ? el('p', { class: 'rewards-caption', text: photo.caption }) : null,
            el('p', { class: 'rewards-complete', text: WORDS.complete }),
            el(
              'div',
              { class: 'rewards-finished-buttons' },
              button({ label: WORDS.seeAlbum, id: 'see-album', onPress: () => answer('album') }),
              button({ label: WORDS.carryOn, id: 'carry-on', look: 'primary', onPress: () => answer('carry') }),
            ),
          ),
        );
        // The outlines fade once the picture has been drawn.
        if (!still) window.requestAnimationFrame(() => window.requestAnimationFrame(() => picture.element.classList.add('is-whole')));
      });
      if (choice === 'gone') return 'done';
      await core.seen(photoId, round);
      shown += 1;
      if (choice === 'album') {
        app.go('album');
        return 'album';
      }
    }
    if (shown > 0) await nextPicture();
    return 'done';
  }

  async function nextPicture(): Promise<void> {
    const current = core.state.current;
    if (!current || current.count === 0) return;
    const photo = await borrow(app.photos, current.photoId);
    // The first time an old favourite comes round, say so here, where it is first seen (RW27).
    const repeat = core.state.repeatNotice;
    if (repeat) void core.noticesShown({ repeat: true, added: false });
    await new Promise<void>((resolve) => {
      const line = overflowText(current.count);
      const picture = jigsaw({ ...current, src: photo?.src ?? null, count: 0, label: line });
      let stop = () => {};
      const overlay = openOverlay(line, 'rewards-next', () => {
        stop();
        photo?.release();
        resolve();
      });
      overlay.box.append(
        el(
          'div',
          { class: 'rewards-next-card' },
          el('div', { class: 'rewards-next-stage' }, picture.element),
          repeat ? el('p', { class: 'rewards-repeat', text: WORDS.repeat }) : null,
          el('p', { class: 'rewards-complete', text: line }),
          button({ label: WORDS.carryOn, id: 'carry-on', look: 'primary', onPress: () => overlay.close() }),
        ),
      );
      const revealing = reveal(picture, current.count, app.platform.reducedMotion());
      overlay.box.addEventListener('pointerdown', revealing.skip);
      stop = revealing.stop;
    });
  }

  return {
    /** Show every finished picture not yet seen. Asking again while they show waits for the same ones. */
    run(): Promise<Outcome> {
      running ??= moments().finally(() => {
        running = null;
      });
      return running;
    },
  };
}
