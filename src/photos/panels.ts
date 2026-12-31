// What the player sees: "Family photos" in Settings, with the code box. Nobody is asked for a code at any
// other time, and there is no sign of it at all until family photos have been published.
import type { Disposer } from '../contracts/game';
import type { AppServices } from '../contracts/services';
import { button } from '../ui/components';
import { el } from '../ui/dom';
import { formatCode, LENGTH, normaliseCode } from './code';
import type { Vault, VaultStatus } from './vault';

export type Entered = { ok: true; kept: boolean } | { ok: false; message: string; group?: number | null };
export type Enter = (typed: string) => Promise<Entered>;

export const TURNED_ON = 'Family photos are on. Your present picture is finished first, then the family ones follow.';
const NOT_KEPT = 'This browser isn’t letting the app save them, so the code will be needed again next time.';

function codeForm(enter: Enter, done: (kept: boolean) => void): HTMLElement {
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

  const submitButton = button({ label: 'Show our photos', look: 'primary', id: 'family-code-go', onPress: () => void submit() });
  input.addEventListener('input', (event) => {
    if (!(event as InputEvent).isComposing) tidy();
  });
  input.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    void submit();
  });
  return el('div', { class: 'photos-form' }, input, count, message, submitButton);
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
  const device = deviceName(app);
  let shown = '';
  let note = '';
  let gone = false;
  let published = false;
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
    // Once only: putting it in again would take the keyboard away from someone typing.
    if (!section.parentNode && (state !== 'off' || published)) element.append(section);
    if (state === shown) return;
    shown = state;
    const form = () =>
      codeForm(enter, (kept) => {
        note = kept ? TURNED_ON : `${TURNED_ON} ${NOT_KEPT}`;
        shown = '';
        render();
      });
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

  const look = async () => {
    if (published || !(await vault.published()) || gone) return;
    published = true;
    render();
  };

  render();
  void look();
  const stops = [vault.onStatus(render), app.platform.onOnlineChange((online) => online && void look())];
  void vault.sync();
  return () => {
    gone = true;
    for (const stop of stops) stop();
    element.replaceChildren();
  };
}
