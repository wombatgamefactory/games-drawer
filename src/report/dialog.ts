// The "Something went wrong?" screen.
import type { GameManifest } from '../contracts/game';
import type { Platform } from '../contracts/platform';
import type { GameUi } from '../contracts/game';
import { button, openDialog } from '../ui/components';
import { el } from '../ui/dom';
import { ADDRESS, fileName, fit, fullText, TYPED_LIMIT } from './compose';
import type { Prepared } from './compose';
import type { Transport } from './transport';

export interface DialogParts {
  platform: Platform;
  ui: GameUi;
  games: readonly GameManifest[];
  transport: Transport;
}

/** Opens at once; the buttons wake when `ready` has the report. */
export function openReportDialog(parts: DialogParts, ready: Promise<Prepared>, onClose: () => void): Promise<void> {
  const { platform, ui, games, transport } = parts;
  let prepared: Prepared | null = null;
  const typed = el('textarea', { class: 'report-words', id: 'report-words', rows: '4', maxlength: String(TYPED_LIMIT) });
  const content = el('div', { class: 'report' });
  const close = () => {
    dialog.close();
    onClose();
  };
  const dialog = openDialog({
    title: 'Something went wrong?',
    body: content,
    className: 'report-dialog',
    // A tap outside would lose what has been typed, so only the button closes it.
    footer: el('div', { class: 'dialog-buttons' }, button({ label: 'Close', id: 'report-close', onPress: close })),
  });
  const waiting: HTMLButtonElement[] = [];
  const action = (options: Parameters<typeof button>[0]): HTMLButtonElement => {
    const b = button({ ...options, disabled: prepared === null });
    if (!prepared) waiting.push(b);
    return b;
  };

  const sendFile = () => {
    if (!prepared) return;
    const file = new File([fullText(prepared, games, typed.value)], fileName(prepared.codes[0]!.payload), { type: 'text/plain' });
    void platform.saveFile(file).then((outcome) => {
      if (outcome === 'saved') ui.toast(`File ready. Please email it to ${ADDRESS}.`, { tone: 'good' });
      else if (outcome === 'failed') ui.toast('The file couldn’t be made. Try “Copy the words” instead.', { tone: 'refuse' });
    });
  };
  const copy = () => {
    if (!prepared) return;
    void platform.copyText(fullText(prepared, games, typed.value)).then((done) => {
      if (done) ui.toast(`Copied. Paste it into an email to ${ADDRESS}.`, { tone: 'good' });
      else ui.toast('It couldn’t be copied. Try “Send as a file” instead.', { tone: 'refuse' });
    });
  };
  const others = () =>
    el(
      'div',
      { class: 'report-others' },
      action({ label: 'Send as a file', icon: 'share', id: 'report-file', onPress: sendFile }),
      action({ label: 'Copy the words', id: 'report-copy', onPress: copy }),
    );

  const write = () => {
    if (!prepared) return;
    const fitted = fit(prepared, games, typed.value);
    transport.send(fitted.email);
    showSent(fitted.whole);
  };

  function showSent(whole: boolean): void {
    content.replaceChildren(
      el('h3', { text: 'Nearly there: press Send' }),
      el('p', { class: 'dialog-message', text: `Your email to ${ADDRESS} should now be open. It isn’t sent until you press Send.` }),
      ...(whole
        ? []
        : [el('p', { class: 'report-warning', text: 'This game was too long to fit in the email. Please send us the file too.' })]),
      el('p', { text: whole ? 'No email appeared? Use one of these instead.' : 'The file holds everything.' }),
      others(),
      button({ label: 'Back to what I wrote', look: 'quiet', id: 'report-again', onPress: showForm }),
    );
    content.parentElement?.scrollTo(0, 0);
  }

  function showForm(): void {
    content.replaceChildren(
      el('p', { class: 'dialog-message', text: 'Sorry about that. We’ll write the email for you: you just press Send.' }),
      el('label', { for: 'report-words', text: 'What happened? You can leave this empty.' }),
      typed,
      action({ label: 'Write the email', icon: 'report', look: 'primary', id: 'report-email', onPress: write }),
      el('p', { class: 'report-or', text: 'No email on this device?' }),
      others(),
      el('p', { class: 'fine-print', text: 'It includes this game and a few facts about the device. No photos, and never your family code.' }),
    );
  }

  showForm();
  return ready.then(
    (result) => {
      prepared = result;
      for (const b of waiting) b.disabled = false;
      content.dataset.ready = 'true';
    },
    () => {
      // Even now there is a way to tell us.
      content.replaceChildren(
        el('p', { class: 'dialog-message', text: `The details couldn’t be gathered. Please email ${ADDRESS} and tell us what happened.` }),
        button({
          label: 'Write the email',
          look: 'primary',
          id: 'report-email',
          onPress: () => transport.send({ to: ADDRESS, subject: 'Games Drawer problem', body: `\r\nVersion ${platform.appVersion}` }),
        }),
      );
    },
  );
}
