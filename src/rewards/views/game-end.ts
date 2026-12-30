// The reward part of the end-of-game panel (RW30): the lines, the total and the pieces arriving.
import type { GameAward, GameEndView } from '../../contracts/services';
import { el } from '../../ui/dom';
import type { Award, Segment } from '../engine/state';
import { PIECES } from '../engine/values';
import { awardLines, countText, totalText, WORDS } from '../engine/words';
import { jigsaw } from '../jigsaw';
import type { RewardsApp, RewardsCore } from '../service';
import type { createFinisher } from './finished';
import { borrow, missingText } from './photo';
import { reveal } from './reveal';
import type { Reveal } from './reveal';

export function mountGameEnd(app: RewardsApp, core: RewardsCore, finisher: ReturnType<typeof createFinisher>, element: HTMLElement, given: GameAward): GameEndView {
  const award = given.detail as Award;
  if (award.replay) {
    element.append(el('p', { class: 'rewards-replayed', text: WORDS.replayed }));
    return { dispose: () => undefined, complete: async () => undefined };
  }

  const stage = el('div', { class: 'rewards-end-stage' });
  const under = el('p', { class: 'rewards-end-count' });
  const panel = el(
    'div',
    { class: 'rewards-end' },
    el(
      'div',
      { class: 'rewards-tally' },
      el(
        'ul',
        { class: 'rewards-lines' },
        ...awardLines(award).map((line) =>
          el('li', { 'aria-label': line.text }, el('span', { text: `${line.label}:` }), ' ', el('span', { class: 'rewards-amount', text: line.amount })),
        ),
      ),
      el('p', { class: 'rewards-total', text: totalText(award.pieces) }),
    ),
    award.segments.length > 0 ? el('div', { class: 'rewards-end-picture' }, stage, under) : null,
  );
  element.append(panel);

  const releases: (() => void)[] = [];
  let gone = false;
  let skipped = false;
  let showing: Reveal | null = null;

  async function draw(segment: Segment, from: number) {
    const photo = await borrow(app.photos, segment.photoId);
    if (gone) {
      photo?.release();
      return null;
    }
    if (photo) releases.push(photo.release);
    const picture = jigsaw({ ...segment, src: photo?.src ?? null, count: from, label: countText(segment.to) });
    stage.style.setProperty('--ratio', String(segment.width / segment.height));
    stage.replaceChildren(picture.element);
    under.textContent = photo ? countText(segment.to) : `${countText(segment.to)}. ${missingText(app, segment.photoId)}`;
    return picture;
  }

  const tap = () => showing?.skip();
  const first = award.segments[0];
  const revealed = (async () => {
    if (!first) return;
    const picture = await draw(first, first.from);
    if (!picture) return;
    showing = reveal(picture, first.to, skipped || app.platform.reducedMotion());
    // A tap anywhere on the panel skips.
    element.closest('.dialog')?.addEventListener('pointerdown', tap);
    await showing.done;
  })().catch(() => undefined);

  /** Once the picture is full, the finished screen; then the panel moves on to the next picture. */
  let moment: Promise<'album' | 'done'> | null = null;
  const finish = () => {
    moment ??= (async () => {
      const outcome = await finisher.run();
      const last = award.segments.at(-1);
      if (outcome === 'done' && !gone && last && last !== first) await draw(last, last.to);
      return outcome;
    })();
    return moment;
  };
  const completes = award.segments.some((segment) => segment.to === PIECES);
  if (completes) {
    void revealed.then(async () => {
      await new Promise((resolve) => window.setTimeout(resolve, skipped ? 0 : 500));
      if (!gone) await finish();
    });
  }

  return {
    dispose: () => {
      gone = true;
      showing?.stop();
      element.closest('.dialog')?.removeEventListener('pointerdown', tap);
      for (const release of releases.splice(0)) release();
    },
    async complete() {
      skipped = true;
      showing?.skip();
      await revealed;
      if (!completes && core.state.unseenCompletions.length === 0) return;
      // Choosing the album has moved to another screen: the shell must not then start a game.
      if ((await finish()) === 'album') await new Promise<never>(() => {});
    },
  };
}
