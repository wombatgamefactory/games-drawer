// The "Keep a copy" part of Settings: saving everything to one file, and bringing it back.
import type { Disposer } from '../contracts/game';
import type { AppServices } from '../contracts/services';
import { button, openDialog } from '../ui/components';
import { el } from '../ui/dom';
import { backupFileName, contentsOf, makeBackup, MAX_BYTES, readBackup, restoreBackup } from './backup';
import type { Backup } from './backup';
import { dateText } from './screen';

export const FAMILY_NOTE = 'The copy never holds your family photos or family code. On a new iPad you’ll need to enter the family code again.';

/** Family pictures in a copy, by the form of their ids: only then is there anything to say about a code. */
const hasFamily = (text: string): boolean => /"f-[0-9a-f]{16}"/.test(text);

const many = (count: number, one: string, more = `${one}s`): string => `${count} ${count === 1 ? one : more}`;

export function madeText(backup: Backup): string {
  const d = new Date(backup.madeAt + backup.utcOffsetMinutes * 60000);
  return `${dateText(backup.madeAt, backup.utcOffsetMinutes)} at ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
}

/** What a copy holds, a line at a time. */
export function holds(app: AppServices, backup: Backup): string[] {
  const contents = contentsOf(backup);
  const playing = contents.inProgress.map((id) => app.games.find((game) => game.id === id)?.name ?? id);
  const pictures = [
    contents.pictures > 0 ? many(contents.pictures, 'picture uncovered', 'pictures uncovered') : '',
    contents.pieces > 0 ? `${many(contents.pieces, 'piece')} of ${contents.pictures > 0 ? 'the next one' : 'a picture'}` : '',
  ].filter(Boolean);
  return [
    contents.finished === 0 ? 'No finished games' : many(contents.finished, 'finished game'),
    playing.length === 0 ? 'No game in progress' : `In progress: ${playing.join(', ')}`,
    pictures.length === 0 ? 'No pictures uncovered yet' : pictures.join(' and '),
    'Your settings',
  ];
}

/** A small dialog of our own, for more than a sentence. Resolves true if the main button was pressed. */
function tell(title: string, body: HTMLElement, yes: { label: string; id: string; onPress?: () => void; primary: boolean }, no: string): Promise<boolean> {
  return new Promise((resolve) => {
    const done = (answer: boolean) => {
      dialog.close();
      resolve(answer);
    };
    const dialog = openDialog({
      title,
      body,
      className: 'history-dialog',
      onDismiss: () => done(false),
      footer: el(
        'div',
        { class: 'dialog-buttons' },
        button({
          label: yes.label,
          id: yes.id,
          look: yes.primary ? 'primary' : 'plain',
          onPress: () => {
            // Sharing has to start inside the tap itself.
            yes.onPress?.();
            done(true);
          },
        }),
        button({ label: no, id: 'no', look: yes.primary ? 'plain' : 'primary', onPress: () => done(false) }),
      ),
    });
  });
}

export function mountBackup(app: AppServices, element: HTMLElement): Disposer {
  const { platform, ui } = app;
  let gone = false;

  const save = async () => {
    let backup: Backup;
    try {
      const now = platform.now();
      backup = await makeBackup(platform.storage, { appVersion: platform.appVersion, now, utcOffsetMinutes: platform.utcOffsetMinutes(now) });
    } catch (error) {
      console.warn('history: could not make a copy', error);
      ui.toast('A copy couldn’t be made just now. Please try again.', { tone: 'refuse' });
      return;
    }
    if (gone) return;
    const file = new File([JSON.stringify(backup)], backupFileName(backup), { type: 'application/json' });
    const body = el(
      'div',
      {},
      el('p', { class: 'dialog-message', text: 'It holds:' }),
      el('ul', {}, ...holds(app, backup).map((text) => el('li', { text }))),
      el('p', { text: 'Next, choose somewhere safe for it, such as “Save to Files” or an email to yourself.' }),
      hasFamily(JSON.stringify(backup)) ? el('p', { class: 'fine-print', text: FAMILY_NOTE }) : null,
    );
    void tell(
      'Your copy is ready',
      body,
      {
        label: 'Keep the copy',
        id: 'keep-copy',
        primary: true,
        onPress: () =>
          void platform.saveFile(file).then((outcome) => {
            if (outcome === 'saved') ui.toast('Your copy has been saved.', { tone: 'good' });
            else if (outcome === 'failed') ui.toast('The copy couldn’t be saved. Please try again.', { tone: 'refuse' });
          }),
      },
      'Not now',
    );
  };

  const refuse = (reason: string) =>
    void ui.ask({
      title: 'That copy can’t be used',
      message: `${reason} Nothing on this device has been changed.`,
      buttons: [{ id: 'ok', label: 'All right', primary: true }],
    });

  const restore = async () => {
    // A game still running behind Settings would write itself over the copy as the app restarted.
    if (document.querySelector('.screen-game .game-root')) {
      void ui.ask({
        title: 'Go to the home screen first',
        message: 'To bring back a copy, leave this game with the Home button, then open Settings from there.',
        buttons: [{ id: 'ok', label: 'All right', primary: true }],
      });
      return;
    }
    const file = await platform.pickFile('.json,application/json');
    if (!file || gone) return;
    let text = '';
    try {
      if (file.size > MAX_BYTES) return refuse('That file is far too big to be a copy made by The Games Drawer.');
      text = await file.text();
    } catch {
      return refuse('That file couldn’t be read.');
    }
    const reading = readBackup(text);
    if (!reading.ok) return refuse(reading.reason);
    if (platform.storage.mode === 'memory') return refuse('This browser isn’t letting the app save anything, so a copy can’t be brought back here.');
    if (gone) return;
    const { backup } = reading;
    const body = el(
      'div',
      { class: 'history-restore' },
      el('p', { class: 'dialog-message', text: `This copy was made on ${madeText(backup)}. It holds:` }),
      el('ul', {}, ...holds(app, backup).map((line) => el('li', { text: line }))),
      el('p', { class: 'history-warning', text: 'It will replace everything that is on this device now: games, results, settings and picture progress.' }),
      hasFamily(text) ? el('p', { class: 'fine-print', text: FAMILY_NOTE }) : null,
    );
    const yes = await tell('Bring back this copy?', body, { label: 'Replace with this copy', id: 'replace', primary: false }, 'Keep what’s here');
    if (!yes) return;
    try {
      await restoreBackup(platform.storage, backup);
    } catch (error) {
      console.warn('history: could not restore', error);
      return refuse('This device couldn’t save the copy. It may be short of room.');
    }
    platform.restart();
  };

  element.append(
    el(
      'section',
      { class: 'settings-section history-backup' },
      el('h3', { text: 'Keep a copy' }),
      el('p', { text: 'One file holds your games, results, settings and picture progress. Keep one somewhere safe, or use it to move to a new iPad.' }),
      el(
        'div',
        { class: 'history-backup-buttons' },
        button({ label: 'Save a copy of everything', icon: 'save', id: 'save-copy', onPress: () => void save() }),
        button({ label: 'Bring back a copy', icon: 'restart', id: 'restore-copy', onPress: () => void restore() }),
      ),
    ),
  );
  return () => {
    gone = true;
  };
}
