// The album (RW24): the picture in progress, then finished ones, newest first. A tap shows one full
// screen; finished pictures can be swiped through.
import type { Disposer } from '../../contracts/game';
import type { LoadedPhoto } from '../../contracts/services';
import { button } from '../../ui/components';
import { el } from '../../ui/dom';
import type { AlbumEntry } from '../engine/state';
import { finishedOn, stillToFinish, WORDS } from '../engine/words';
import { jigsaw } from '../jigsaw';
import type { RewardsApp, RewardsCore } from '../service';
import { openOverlay } from './overlay';
import { borrow, missingText } from './photo';

const SWIPE = 50;

export function mountAlbum(app: RewardsApp, core: RewardsCore, element: HTMLElement): Disposer {
  const releases: (() => void)[] = [];
  let gone = false;
  let closeViewer = () => {};
  const keep = (photo: LoadedPhoto | null): LoadedPhoto | null => {
    if (!photo) return null;
    if (gone) {
      photo.release();
      return null;
    }
    releases.push(photo.release);
    return photo;
  };

  const state = core.state;
  const finished = [...state.album].sort((a, b) => b.firstSeq - a.firstSeq);
  const grid = el('div', { class: 'rewards-album' });
  element.append(grid);

  // Pictures are fetched only as they come into view: an album can hold hundreds.
  const fillers = new Map<Element, () => void>();
  const watcher = new IntersectionObserver(
    (seen) => {
      for (const { target, isIntersecting } of seen) {
        if (!isIntersecting) continue;
        watcher.unobserve(target);
        fillers.get(target)?.();
      }
    },
    { rootMargin: '400px' },
  );

  const current = state.current;
  if (current) {
    const frame = el('div', { class: 'rewards-album-frame' });
    const open = el('button', { type: 'button', class: 'rewards-album-item is-current', disabled: true }, frame, el('span', { class: 'rewards-album-line', text: stillToFinish(current.count) }));
    grid.append(open);
    void borrow(app.photos, current.photoId).then((found) => {
      const photo = keep(found);
      if (gone) return;
      const draw = () => jigsaw({ ...current, src: photo?.src ?? null, label: stillToFinish(current.count) }).element;
      frame.append(draw());
      open.disabled = false;
      open.addEventListener('click', () => {
        const overlay = openOverlay(stillToFinish(current.count), 'rewards-viewer', () => {}, () => overlay.close());
        closeViewer = overlay.close;
        overlay.box.append(
          el('div', { class: 'rewards-viewer-stage' }, draw()),
          el('div', { class: 'rewards-viewer-words' }, el('p', { class: 'rewards-caption', text: stillToFinish(current.count) })),
          el('div', { class: 'rewards-viewer-buttons' }, button({ label: 'Close', icon: 'close', id: 'close', onPress: () => overlay.close() })),
        );
      });
    });
  }

  for (const [index, entry] of finished.entries()) {
    const frame = el('div', { class: 'rewards-album-frame' });
    const item = el(
      'button',
      { type: 'button', class: 'rewards-album-item', 'data-photo': entry.photoId, on: { click: () => view(index) } },
      frame,
      el('span', { class: 'rewards-album-line', text: finishedOn(entry.firstDoneDate) }),
    );
    fillers.set(item, () => {
      void borrow(app.photos, entry.photoId).then((found) => {
        const photo = keep(found);
        if (gone) return;
        // With a caption underneath, the picture needs no words of its own.
        frame.replaceChildren(photo ? el('img', { src: photo.src, alt: photo.caption ? '' : 'A finished picture' }) : el('span', { class: 'rewards-missing', text: missingText(app, entry.photoId) }));
        if (photo?.caption) frame.after(el('span', { class: 'rewards-album-caption', text: photo.caption }));
      });
    });
    grid.append(item);
    watcher.observe(item);
  }
  if (finished.length === 0) element.append(el('p', { class: 'empty-note', text: WORDS.noneFinished }));

  function view(start: number): void {
    let index = start;
    let turn = 0;
    let release = () => {};
    let open = true;
    const stage = el('div', { class: 'rewards-viewer-stage' });
    const words = el('div', { class: 'rewards-viewer-words', 'aria-live': 'polite' });
    const previous = button({ label: 'Newer', icon: 'back', id: 'previous', onPress: () => move(-1) });
    const next = button({ label: 'Older', id: 'next', onPress: () => move(1) });
    const overlay = openOverlay(
      WORDS.albumTitle,
      'rewards-viewer',
      () => {
        open = false;
        release();
        window.removeEventListener('keydown', keys);
      },
      () => overlay.close(),
    );
    closeViewer = overlay.close;
    const keys = (event: KeyboardEvent) => {
      if (event.key === 'ArrowLeft') move(-1);
      if (event.key === 'ArrowRight') move(1);
    };
    window.addEventListener('keydown', keys);

    async function draw(entry: AlbumEntry): Promise<void> {
      const mine = ++turn;
      const photo = await borrow(app.photos, entry.photoId);
      if (!open || mine !== turn) return photo?.release();
      release();
      release = photo?.release ?? (() => {});
      stage.replaceChildren(photo ? el('img', { src: photo.src, alt: photo.caption ?? 'A finished picture', draggable: 'false' }) : el('p', { class: 'rewards-missing', text: missingText(app, entry.photoId) }));
      words.replaceChildren(
        ...(photo?.caption ? [el('p', { class: 'rewards-caption', text: photo.caption })] : []),
        el('p', { class: 'rewards-date', text: finishedOn(entry.firstDoneDate) }),
        ...(photo?.credit ? [el('p', { class: 'rewards-credit', text: photo.credit })] : []),
      );
      stage.setAttribute('data-photo', entry.photoId);
    }
    function move(by: number): void {
      const wanted = index + by;
      if (wanted < 0 || wanted >= finished.length) return;
      index = wanted;
      show();
    }
    function show(): void {
      previous.disabled = index === 0;
      next.disabled = index === finished.length - 1;
      void draw(finished[index]!);
    }

    let from: { x: number; y: number } | null = null;
    stage.addEventListener('pointerdown', (event) => {
      from = { x: event.clientX, y: event.clientY };
      stage.setPointerCapture?.(event.pointerId);
    });
    stage.addEventListener('pointerup', (event) => {
      if (!from) return;
      const dx = event.clientX - from.x;
      const dy = event.clientY - from.y;
      from = null;
      // Pulled to the left brings the next one, as in the iPad's own Photos.
      if (Math.abs(dx) > SWIPE && Math.abs(dx) > Math.abs(dy)) move(dx < 0 ? 1 : -1);
    });

    overlay.box.append(
      stage,
      words,
      el('div', { class: 'rewards-viewer-buttons' }, previous, button({ label: 'Close', icon: 'close', id: 'close', look: 'primary', onPress: () => overlay.close() }), next),
    );
    show();
  }

  return () => {
    gone = true;
    closeViewer();
    watcher.disconnect();
    for (const release of releases.splice(0)) release();
  };
}
