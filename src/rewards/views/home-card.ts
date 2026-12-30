// The picture card on the home screen (RW29): the picture so far, the count, the buttons and, where
// there is room, the last few finished pictures.
import type { Disposer } from '../../contracts/game';
import { button } from '../../ui/components';
import { el } from '../../ui/dom';
import { pieceOrder } from '../engine/picture';
import { PIECES } from '../engine/values';
import { countText, WORDS } from '../engine/words';
import { jigsaw } from '../jigsaw';
import type { RewardsApp, RewardsCore } from '../service';
import { borrow, missingText } from './photo';

const SHELF = 3;

export function mountHomeCard(app: RewardsApp, core: RewardsCore, element: HTMLElement): Disposer {
  const stage = el('div', { class: 'rewards-stage' });
  const count = el('p', { class: 'rewards-count' });
  const note = el('p', { class: 'rewards-note', role: 'status' });
  const shelf = el('div', { class: 'rewards-shelf' });
  const card = el(
    'div',
    { class: 'rewards-card' },
    el('h2', { text: WORDS.cardTitle }),
    stage,
    el('div', { class: 'rewards-words' }, count, note),
    shelf,
    el(
      'div',
      { class: 'rewards-buttons' },
      button({ label: WORDS.albumButton, id: 'album', onPress: () => app.go('album') }),
      button({ label: WORDS.howButton, id: 'how-pieces-work', onPress: () => app.go('how-pieces-work') }),
    ),
  );
  element.append(card);

  let gone = false;
  let turn = 0;
  let drawn = '';
  let releasePicture = () => {};
  let releaseShelf: (() => void)[] = [];
  // The once-only lines stay for as long as this card does.
  const once = { repeat: false, added: false };

  async function render(): Promise<void> {
    const state = core.state;
    const { current } = state;
    const fresh = { repeat: state.repeatNotice, added: state.newNotice };
    once.repeat ||= fresh.repeat;
    once.added ||= fresh.added;
    if (fresh.repeat || fresh.added) void core.noticesShown(fresh);
    // The latest finished, but never the one being uncovered again: the shelf would give it away.
    const newest = state.album
      .filter((entry) => entry.photoId !== current?.photoId)
      .sort((a, b) => b.lastSeq - a.lastSeq)
      .slice(0, SHELF);
    const signature = JSON.stringify([current?.photoId, current?.round, current?.count, state.owed, once, newest.map((e) => e.photoId), state.album.length]);
    if (signature === drawn) return;
    drawn = signature;
    const mine = ++turn;

    const photo = current ? await borrow(app.photos, current.photoId) : null;
    const thumbs = await Promise.all(newest.map((entry) => borrow(app.photos, entry.photoId)));
    if (gone || mine !== turn) {
      photo?.release();
      for (const thumb of thumbs) thumb?.release();
      return;
    }
    // With no picture to be had at all, an empty jigsaw keeps the pieces' place.
    const shown = current ?? { photoId: 'waiting', round: 1, order: pieceOrder('waiting', 1, 4, 3), width: 4, height: 3, count: Math.min(state.owed, PIECES) };
    const picture = jigsaw({ ...shown, src: photo?.src ?? null, label: `Your picture, ${countText(shown.count)} uncovered` });
    releasePicture();
    releasePicture = photo?.release ?? (() => {});
    card.style.setProperty('--ratio', String(shown.width / shown.height));
    stage.replaceChildren(picture.element);
    count.textContent = countText(shown.count);
    const line = !photo ? missingText(app, shown.photoId) : once.repeat ? WORDS.repeat : once.added ? WORDS.newPictures : shown.count === 0 ? WORDS.waiting : '';
    note.textContent = line;
    note.hidden = line === '';

    for (const release of releaseShelf) release();
    releaseShelf = thumbs.flatMap((thumb) => (thumb ? [thumb.release] : []));
    const small = thumbs.flatMap((thumb) =>
      thumb
        ? [el('button', { type: 'button', class: 'rewards-thumb', 'aria-label': `${WORDS.albumButton}: ${thumb.caption ?? 'a finished picture'}`, on: { click: () => app.go('album') } }, el('img', { src: thumb.src, alt: '' }))]
        : [],
    );
    shelf.replaceChildren(...(state.album.length === 0 ? [el('p', { class: 'rewards-shelf-empty', text: WORDS.noneFinished })] : small));
    card.setAttribute('data-ready', 'true');
  }

  const redraw = () => void render().catch(() => undefined);
  const unsubscribe = core.subscribe(redraw);
  // A picture that wouldn't load is tried again when the list changes or the connection returns.
  const retry = () => {
    drawn = '';
    redraw();
  };
  const stopPhotos = app.photos.onChange(retry);
  const stopOnline = app.platform.onOnlineChange((online) => online && retry());
  redraw();

  return () => {
    gone = true;
    unsubscribe();
    stopPhotos();
    stopOnline();
    releasePicture();
    for (const release of releaseShelf) release();
  };
}
