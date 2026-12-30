import type { Disposer } from '../contracts/game';
import { button, choices, openDialog } from '../ui/components';
import { el } from '../ui/dom';
import type { Shell } from './app';
import { homeScreenSteps } from './home-screen-guide';

const section = (title: string, ...content: (HTMLElement | null)[]): HTMLElement =>
  el('section', { class: 'settings-section' }, el('h3', { text: title }), ...content);

export function mountSettings(shell: Shell, element: HTMLElement): Disposer {
  const { settings, platform } = shell;
  const photos = el('div');
  const history = el('div');
  const update = el('div');

  element.append(
    el(
      'div',
      { class: 'settings' },
      section(
        'Playing',
        choices({
          label: 'Speed',
          help: 'How quickly cards move and the other players take their turns.',
          value: settings.get('speed'),
          choices: [
            { value: 'relaxed', label: 'Relaxed' },
            { value: 'normal', label: 'Normal' },
            { value: 'quick', label: 'Quick' },
          ],
          onChange: (value) => settings.set('speed', value),
        }),
        choices({
          label: 'Tapping a card in solitaire',
          help: 'You can always drag cards too.',
          value: settings.get('tap'),
          choices: [
            { value: 'play', label: 'Plays it', detail: 'It goes to the best place' },
            { value: 'choose', label: 'Picks it up', detail: 'Then tap where it should go' },
          ],
          onChange: (value) => settings.set('tap', value),
        }),
        choices({
          label: 'Play safe cards for me',
          help: 'In solitaire, cards you are sure not to need again go up by themselves.',
          value: settings.get('safeCards') ? 'on' : 'off',
          choices: [
            { value: 'on', label: 'On' },
            { value: 'off', label: 'Off' },
          ],
          onChange: (value) => settings.set('safeCards', value === 'on'),
        }),
        choices({
          label: 'Suit colours',
          value: settings.get('suitColours'),
          choices: [
            { value: 'two', label: 'Red and black' },
            { value: 'four', label: 'Four colours', detail: 'Each suit has its own' },
          ],
          onChange: (value) => settings.set('suitColours', value),
        }),
        // Only offered once there are banks of proven deals: until then it would promise too much.
        shell.deals.hasAnyBank()
          ? choices({
              label: 'Solitaire deals',
              value: settings.get('winnableDeals') ? 'winnable' : 'any',
              choices: [
                { value: 'winnable', label: 'Can be won', detail: 'Every deal has a way to win' },
                { value: 'any', label: 'Any deal', detail: 'Some can’t be won' },
              ],
              onChange: (value) => settings.set('winnableDeals', value === 'winnable'),
            })
          : null,
      ),
      photos,
      history,
      platform.install.state === 'ios-safari' ? section('Add to the Home Screen', homeScreenSteps(platform.install.device)) : null,
      section(
        'About',
        platform.storage.mode === 'memory'
          ? el('p', { text: 'This browser isn’t letting the app save anything, so games and pictures last only until it is closed. Private browsing often causes this.' })
          : el('p', { text: 'Everything you do is kept on this device and sent nowhere.' }),
        update,
        el('p', { class: 'fine-print', text: `The Games Drawer, version ${platform.appVersion}. © 2026 Dean Morris. All rights reserved. Made by Wombat Game Factory.` }),
        button({ label: 'Something went wrong?', icon: 'report', id: 'report', onPress: () => shell.openReport() }),
      ),
    ),
  );

  const showUpdate = () => {
    if (!platform.updates.ready) return;
    update.replaceChildren(
      el('p', { text: 'A new version is ready. It will start by itself the next time you are on the home screen.' }),
      button({ label: 'Update now', look: 'primary', id: 'update', onPress: () => platform.updates.apply() }),
    );
  };
  showUpdate();
  const stops = [platform.updates.onReady(showUpdate), shell.photos.mountSettings(photos), shell.history.mountSettings(history)];
  return () => {
    for (const stop of stops) stop();
  };
}

/** Settings over the top of a game, so that opening them doesn't leave it. */
export function openSettingsDialog(shell: Shell): void {
  const body = el('div');
  const stop = mountSettings(shell, body);
  const dialog = openDialog({
    title: 'Settings',
    body,
    size: 'page',
    onDismiss: () => {
      stop();
      dialog.close();
    },
  });
}
