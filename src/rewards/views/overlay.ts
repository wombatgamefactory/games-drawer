// A screen-filling layer over whatever is showing. It has the shell's `shade` class, so that moving to
// another screen takes it away like any dialog.
import { el } from '../../ui/dom';

export interface Overlay {
  box: HTMLElement;
  close(): void;
}

/** `onGone` is called once, however the layer goes. */
export function openOverlay(label: string, className: string, onGone: () => void, onEscape?: () => void): Overlay {
  const before = document.activeElement as HTMLElement | null;
  const box = el('div', { class: 'rewards-box', role: 'dialog', 'aria-modal': 'true', 'aria-label': label, tabindex: '-1' });
  const layer = el('div', { class: `shade rewards-overlay ${className}` }, box);
  let open = true;
  const gone = () => {
    if (!open || layer.isConnected) return;
    open = false;
    watcher.disconnect();
    onGone();
  };
  const watcher = new MutationObserver(gone);
  layer.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') onEscape?.();
    if (event.key !== 'Tab') return;
    const stops = [...box.querySelectorAll<HTMLElement>('button:not(:disabled)')];
    if (stops.length === 0) return;
    event.preventDefault();
    const index = stops.indexOf(document.activeElement as HTMLElement);
    stops[(index + (event.shiftKey ? stops.length - 1 : 1)) % stops.length]!.focus();
  });
  document.body.append(layer);
  watcher.observe(document.body, { childList: true });
  box.focus({ preventScroll: true });
  return {
    box,
    close() {
      layer.remove();
      gone();
      if (before?.isConnected) before.focus({ preventScroll: true });
    },
  };
}
