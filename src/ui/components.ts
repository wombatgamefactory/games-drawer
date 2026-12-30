// Buttons, choices, dialogs, toasts and the instructions screen. Use these rather than making your own,
// so that the games look and behave alike. Their styles are in src/styles/components.css.
import type { AskOptions, GameUi, HowToPlay } from '../contracts/game';
import { el } from './dom';
import { icon } from './icons';
import type { IconName } from './icons';

export interface ButtonOptions {
  label: string;
  icon?: IconName;
  /** `primary` for the one thing most people want; `plain` for the rest; `quiet` for a text-only link. */
  look?: 'primary' | 'plain' | 'quiet';
  id?: string;
  disabled?: boolean;
  onPress(): void;
}

export function button(options: ButtonOptions): HTMLButtonElement {
  const b = el(
    'button',
    {
      type: 'button',
      class: `btn btn-${options.look ?? 'plain'}`,
      'data-id': options.id,
      on: { click: () => options.onPress() },
    },
    options.icon ? el('span', { class: 'btn-icon', html: icon(options.icon) }) : null,
    el('span', { class: 'btn-label', text: options.label }),
  );
  b.disabled = options.disabled ?? false;
  return b;
}

/** A row of choices, one of which is always chosen. */
export function choices<V extends string>(options: {
  label: string;
  help?: string;
  value: V;
  choices: { value: V; label: string; detail?: string }[];
  onChange(value: V): void;
}): HTMLFieldSetElement {
  const buttons = options.choices.map((choice) => {
    const b = el(
      'button',
      { type: 'button', class: 'choice', role: 'radio', 'data-value': choice.value, 'aria-checked': String(choice.value === options.value) },
      el('span', { class: 'choice-label', text: choice.label }),
      choice.detail ? el('span', { class: 'choice-detail', text: choice.detail }) : null,
    );
    b.addEventListener('click', () => {
      for (const other of buttons) other.setAttribute('aria-checked', String(other === b));
      options.onChange(choice.value);
    });
    return b;
  });
  return el(
    'fieldset',
    { class: 'choices' },
    el('legend', { text: options.label }),
    options.help ? el('p', { class: 'choices-help', text: options.help }) : null,
    el('div', { class: 'choices-row', role: 'radiogroup', 'aria-label': options.label }, ...buttons),
  );
}

// ---------- dialogs ----------

const FOCUSABLE = 'button:not(:disabled), input, textarea, select, a[href], [tabindex="0"]';

export interface OpenDialog {
  element: HTMLElement;
  close(): void;
}

/**
 * The frame every dialog uses. It keeps the focus inside, closes on Escape or a tap outside (when
 * `onDismiss` is given) and gives the focus back afterwards. `size: 'page'` nearly fills the screen.
 */
export function openDialog(options: {
  title: string;
  body: HTMLElement;
  footer?: HTMLElement;
  size?: 'small' | 'page';
  onDismiss?: () => void;
  className?: string;
}): OpenDialog {
  hideToast();
  const before = document.activeElement as HTMLElement | null;
  const titleId = `dialog-${Math.floor(performance.now() * 1000)}`;
  const box = el(
    'div',
    { class: `dialog dialog-${options.size ?? 'small'} ${options.className ?? ''}`, role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId, tabindex: '-1' },
    el(
      'header',
      { class: 'dialog-head' },
      el('h2', { id: titleId, text: options.title }),
      options.onDismiss && options.size === 'page' ? button({ label: 'Close', icon: 'close', id: 'close', onPress: () => options.onDismiss?.() }) : null,
    ),
    el('div', { class: 'dialog-body' }, options.body),
    options.footer ? el('footer', { class: 'dialog-foot' }, options.footer) : null,
  );
  const shade = el('div', { class: 'shade' }, box);
  let pressedShade = false;
  shade.addEventListener('pointerdown', (event) => {
    pressedShade = event.target === shade;
  });
  shade.addEventListener('click', (event) => {
    if (event.target === shade && pressedShade) options.onDismiss?.();
  });
  shade.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      options.onDismiss?.();
      return;
    }
    if (event.key !== 'Tab') return;
    const stops = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)];
    const first = stops[0];
    const last = stops[stops.length - 1];
    if (!first || !last) return;
    if (event.shiftKey && (document.activeElement === first || document.activeElement === box)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });
  document.body.append(shade);
  box.focus({ preventScroll: true });
  return {
    element: box,
    close() {
      shade.remove();
      if (before?.isConnected) before.focus({ preventScroll: true });
    },
  };
}

/** Used when the screen changes underneath. Questions left open are simply never answered. */
export function closeAllDialogs(): void {
  for (const shade of document.querySelectorAll('.shade')) shade.remove();
}

function ask<T extends string>(options: AskOptions<T>): Promise<T | null> {
  return new Promise((resolve) => {
    const done = (answer: T | null) => {
      dialog.close();
      resolve(answer);
    };
    const body = el('div', {}, options.message ? el('p', { class: 'dialog-message', text: options.message }) : null, options.body ?? null);
    const footer = el(
      'div',
      { class: 'dialog-buttons' },
      ...options.buttons.map((b) => button({ label: b.label, icon: b.icon, look: b.primary ? 'primary' : 'plain', id: b.id, onPress: () => done(b.id) })),
    );
    const dialog = openDialog({ title: options.title, body, footer, onDismiss: options.dismissible === false ? undefined : () => done(null) });
  });
}

// ---------- toasts ----------

let toastTimer = 0;

function toast(message: string, options: { tone?: 'info' | 'refuse' | 'good' } = {}): void {
  if (!message) return;
  let element = document.querySelector<HTMLElement>('.toast');
  if (!element) {
    element = el('div', { class: 'toast', role: 'status', 'aria-live': 'polite' });
    document.body.append(element);
  }
  element.className = `toast toast-${options.tone ?? 'info'}`;
  element.textContent = message;
  // Restart the entrance even if a message is already showing.
  void element.offsetWidth;
  element.classList.add('is-shown');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => element.classList.remove('is-shown'), Math.max(2600, message.length * 75));
}

export function hideToast(): void {
  document.querySelector('.toast')?.classList.remove('is-shown');
}

export const ui: GameUi = { toast, ask };

// ---------- instructions ----------

export function howToPlayBody(guide: HowToPlay): HTMLElement {
  return el(
    'div',
    { class: 'how-to' },
    ...guide.sections.map((section) =>
      el(
        'section',
        {},
        el('h3', { text: section.heading }),
        ...section.body.map((part) => {
          if (typeof part === 'string') return el('p', { text: part });
          if ('list' in part) return el('ul', {}, ...part.list.map((line) => el('li', { text: line })));
          return el('figure', { role: 'img', 'aria-label': part.alt, html: part.figure });
        }),
      ),
    ),
  );
}

export function showHowToPlay(name: string, guide: HowToPlay): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      dialog.close();
      resolve();
    };
    const dialog = openDialog({
      title: `How to play ${name}`,
      body: howToPlayBody(guide),
      size: 'page',
      className: 'dialog-how-to',
      onDismiss: done,
    });
  });
}
