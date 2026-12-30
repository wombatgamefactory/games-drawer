// What the player sees: the code box, "Family photos" in Settings and the first-run welcome.
import type { Disposer } from '../contracts/game';
import type { AppServices } from '../contracts/services';
import { button } from '../ui/components';
import { el } from '../ui/dom';
import { checkCode, formatCode, LENGTH, normaliseCode } from './code';
import type { Vault, VaultStatus } from './vault';

export type Entered = { ok: true; kept: boolean } | { ok: false; message: string; group?: number | null };
export type Enter = (typed: string) => Promise<Entered>;

export const TURNED_ON = 'Family photos are on. Your present picture is finished first, then the family ones follow.';
const NOT_KEPT = 'This browser isn’t letting the app save them, so the code will be needed again next time.';

interface CodeForm {
  element: HTMLElement;
  /** A whole code that has been typed but not yet tried, or null. */
  untried(): string | null;
}

function codeForm(enter: Enter, done: (kept: boolean) => void, failed: (message: string) => void = () => undefined, look: 'primary' | 'plain' = 'primary'): CodeForm {
  const input = el('input', {
    class: 'photos-code',
    type: 'text',
    'data-id': 'family-code',
    autocomplete: 'off',
    autocorrect: 'off',
    autocapitalize: 'characters',
    spellcheck: 'false',
    enterkeyhint: 'go',
    'aria-label': 'Family code',
    'aria-describedby': 'photos-count photos-message',
    placeholder: 'XXXX-XXXX-XXXX-XXXX-XXXX',
  });
  const count = el('p', { class: 'photos-count', id: 'photos-count', text: `The code is ${LENGTH} letters. Capitals, spaces and dashes don’t matter.` });
  const message = el('p', { class: 'photos-message', id: 'photos-message', role: 'alert' });
  let busy = false;

  const tidy = () => {
    // Only while typing at the end, so that putting a slip right in the middle stays easy.
    if (input.selectionStart === input.value.length) input.value = formatCode(normaliseCode(input.value));
    const typed = normaliseCode(input.value).length;
    count.textContent = typed === 0 ? `The code is ${LENGTH} letters. Capitals, spaces and dashes don’t matter.` : `${typed} of ${LENGTH} letters`;
  };

  async function submit(): Promise<void> {
    if (busy) return;
    busy = true;
    submitButton.disabled = true;
    input.removeAttribute('aria-invalid');
    message.classList.remove('is-problem');
    message.textContent = 'Checking the code…';
    const result = await enter(input.value);
    busy = false;
    submitButton.disabled = false;
    if (result.ok) {
      input.value = '';
      input.blur();
      message.textContent = '';
      done(result.kept);
      return;
    }
    failed(result.message);
    message.classList.add('is-problem');
    message.textContent = result.message;
    input.setAttribute('aria-invalid', 'true');
    if (result.group) {
      // Pick out the four letters to look at first.
      input.value = formatCode(normaliseCode(input.value));
      input.focus();
      const start = (result.group - 1) * 5;
      input.setSelectionRange(start, start + 4);
    }
  }

  const submitButton = button({ label: 'Show our photos', look, id: 'family-code-go', onPress: () => void submit() });
  input.addEventListener('input', (event) => {
    if (!(event as InputEvent).isComposing) tidy();
  });
  input.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    void submit();
  });
  return {
    element: el('div', { class: 'photos-form' }, input, count, message, submitButton),
    untried: () => (!busy && checkCode(input.value).ok ? input.value : null),
  };
}

function savedLine(status: VaultStatus): string {
  const { total, saved, fetching } = status;
  if (total === 0) return 'There are no photos in the family set just now.';
  if (saved >= total) return `All ${total} are saved here, so they work without the internet.`;
  if (fetching) return `Saving them here: ${saved} of ${total}.`;
  return `${saved} of ${total} are saved here. The rest will be fetched when there’s a connection.`;
}

function deviceName(app: AppServices): string {
  return { ipad: 'iPad', iphone: 'iPhone', other: 'device' }[app.platform.install.device];
}

export function mountPanel(app: AppServices, vault: Vault, enter: Enter, element: HTMLElement): Disposer {
  const body = el('div', { class: 'photos-panel' });
  const section = el('section', { class: 'settings-section photos-section' }, el('h3', { text: 'Family photos' }), body);
  element.append(section);
  const device = deviceName(app);
  let shown = '';
  let note = '';
  const progress = el('p', { class: 'photos-progress' });

  async function turnOff(): Promise<void> {
    const answer = await app.ui.ask({
      title: 'Turn off family photos?',
      message: `They will be removed from this ${device}. The family code turns them on again.`,
      buttons: [
        { id: 'off', label: 'Turn them off' },
        { id: 'keep', label: 'Keep them', primary: true },
      ],
    });
    if (answer !== 'off') return;
    note = '';
    await vault.turnOff();
  }

  // Redrawn only when it changes what is on offer, so that typing is never interrupted.
  function render(): void {
    const status = vault.status();
    const state = status.codeChanged ? 'changed' : status.on ? 'on' : 'off';
    progress.textContent = savedLine(status);
    if (state === shown) return;
    shown = state;
    const form = () =>
      codeForm(enter, (kept) => {
        note = kept ? TURNED_ON : `${TURNED_ON} ${NOT_KEPT}`;
        shown = '';
        render();
      }).element;
    const offButton = () => button({ label: `Turn them off on this ${device}`, id: 'family-photos-off', onPress: () => void turnOff() });
    if (state === 'on') {
      body.replaceChildren(
        el('p', { class: 'photos-on', role: 'status', text: note || 'Family photos are on.' }),
        progress,
        offButton(),
      );
    } else if (state === 'changed') {
      body.replaceChildren(
        el('p', { text: 'The family code has been changed. Type the new one to carry on getting new photos.' }),
        form(),
        ...(status.on ? [offButton()] : []),
      );
    } else {
      note = '';
      body.replaceChildren(
        el('p', { text: 'Have you been given a family code? Type it here, and the pictures you uncover will be family photos.' }),
        ...(app.platform.install.state === 'ios-safari'
          ? [el('p', { class: 'photos-hint', text: 'If you play from the Home Screen, type it there instead: it doesn’t carry over from Safari.' })]
          : []),
        form(),
      );
    }
  }

  render();
  const stop = vault.onStatus(render);
  void vault.sync();
  return () => {
    stop();
    element.replaceChildren();
  };
}

/** `report` is for news that arrives after the welcome has been closed. */
export function mountWelcomePanel(enter: Enter, element: HTMLElement, report: (message: string, good: boolean) => void): Disposer {
  let closed = false;
  const panel = el('div', { class: 'photos-panel photos-welcome' });
  const turnedOn = (kept: boolean) => (kept ? TURNED_ON : `${TURNED_ON} ${NOT_KEPT}`);
  const form = codeForm(
    enter,
    (kept) => {
      if (closed) return report(turnedOn(kept), true);
      panel.replaceChildren(el('p', { class: 'photos-on', role: 'status', text: turnedOn(kept) }));
    },
    (message) => {
      if (closed) report(message, false);
    },
    // “Start playing” below is the one strong button on this screen.
    'plain',
  );
  panel.append(
    el('p', { text: 'Have you been given a family code? Type it here, and the pictures you uncover will be family photos.' }),
    form.element,
    el('p', { class: 'photos-hint', text: 'No code? Just press Start playing. You can add it later in Settings.' }),
  );
  element.append(panel);
  return () => {
    closed = true;
    // Typed, then straight to Start playing: take the code all the same.
    const typed = panel.contains(form.element) ? form.untried() : null;
    if (typed) void enter(typed).then((result) => report(result.ok ? turnedOn(result.kept) : result.message, result.ok));
    panel.remove();
  };
}
