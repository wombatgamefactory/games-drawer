import type { GameManifest } from '../contracts/game';
import type { SavedGame } from '../contracts/result';
import { manifestOf } from '../games/registry';
import { button, openDialog } from '../ui/components';
import { el } from '../ui/dom';
import { icon } from '../ui/icons';
import type { Screen, Shell } from './app';
import { showHomeScreenGuide } from './home-screen-guide';
import { loadSaves } from './keeper';
import { reportLink } from './report-link';

export async function mountHome(shell: Shell, element: HTMLElement): Promise<Screen> {
  const { platform, settings, rewards } = shell;
  let saves: SavedGame[] = [];
  try {
    saves = await loadSaves(platform.storage);
  } catch (error) {
    shell.storageProblem(error);
  }
  const ready = saves.filter((save) => manifestOf(save.gameId).status === 'ready');
  const latest = ready[0];
  const status = rewards.statusLine();
  const picture = el('section', { class: 'home-picture', 'aria-label': 'Your picture' });

  const tile = (game: GameManifest): HTMLElement => {
    const soon = game.status !== 'ready';
    const inPlay = ready.some((save) => save.gameId === game.id);
    const lines = soon ? ['Coming soon'] : rewards.tileLines(game.id);
    const b = el(
      'button',
      { type: 'button', class: `tile${soon ? ' is-soon' : ''}`, 'data-game': game.id, on: { click: () => shell.openGame(game.id) } },
      el('span', { class: 'tile-art', html: game.tileArt }),
      el(
        'span',
        { class: 'tile-text' },
        el('span', { class: 'tile-name', text: game.name }),
        ...(lines.length > 0 ? lines : [game.tagline]).slice(0, 2).map((text) => el('span', { class: 'tile-line', text })),
        inPlay ? el('span', { class: 'tile-flag', text: 'In progress' }) : null,
      ),
    );
    b.disabled = soon;
    return b;
  };

  element.append(
    el(
      'header',
      { class: 'home-head' },
      el(
        'div',
        { class: 'home-brand' },
        // The same picture as the app's button on the Home Screen. The name beside it says what it is.
        el('img', { class: 'home-logo', src: `${import.meta.env.BASE_URL}icons/icon-192.png`, alt: '', width: '192', height: '192', draggable: 'false' }),
        el('div', { class: 'home-title' }, el('h1', { text: 'The Games Drawer' }), status ? el('p', { class: 'home-status', text: status }) : null),
      ),
      el('div', { class: 'home-head-buttons' }, reportLink(shell), button({ label: 'Settings', icon: 'settings', id: 'settings', onPress: () => shell.go('settings') })),
    ),
    platform.storage.mode === 'memory'
      ? el('p', { class: 'banner', text: 'This browser isn’t letting the app save anything. You can still play, but games will be forgotten when you close it.' })
      : '',
    el(
      'div',
      { class: 'home-body' },
      picture,
      el(
        'div',
        { class: 'home-games' },
        el(
          'nav',
          // Four across on a wide screen: "Your games" takes whatever is left of the last row.
          { class: 'tiles', 'aria-label': 'Games', style: { '--history-span': String(4 - ((shell.games.length + (latest ? 1 : 0)) % 4)) } },
          latest ? continueCard(shell, latest) : null,
          ...shell.games.map(tile),
          el(
            'button',
            { type: 'button', class: 'tile tile-history', 'data-id': 'history', on: { click: () => shell.go('history') } },
            el('span', { class: 'tile-art', html: `<span class="tile-round">${icon('history')}</span>` }),
            el('span', { class: 'tile-text' }, el('span', { class: 'tile-name', text: 'Your games' }), el('span', { class: 'tile-line', text: 'Wins and best scores' })),
          ),
        ),
      ),
    ),
  );
  const stopPicture = rewards.mountHomeCard(picture);
  // Left showing overnight, the screen still speaks of yesterday: draw it again when it is next looked at.
  const day = rewards.today();
  const stopDay = platform.onVisibilityChange((visible) => {
    if (visible && rewards.today() !== day && !document.querySelector('.shade')) shell.go('home');
  });

  let gone = false;
  // One thing at a time, in order of importance.
  void (async () => {
    if (!settings.flag('home-screen-guide-seen') && platform.install.state === 'ios-safari') {
      await showHomeScreenGuide(platform.install.device);
      settings.setFlag('home-screen-guide-seen');
    }
    if (gone) return;
    if (!settings.flag('welcome-seen')) await showWelcome(shell);
    if (!gone) await rewards.showWaiting();
  })().catch((error: unknown) => shell.report.captureError(error, 'home screen'));

  return {
    dispose: () => {
      gone = true;
      stopDay();
      stopPicture();
    },
  };
}

/** The game's own words for how far it has got, or the number of moves. */
export function soFarWords(game: GameManifest, save: Pick<SavedGame, 'moves' | 'state'>): string {
  const moves = save.moves.length;
  let words = moves === 0 ? '' : `${moves} ${moves === 1 ? 'move' : 'moves'} in`;
  if (game.soFar) {
    try {
      words = game.soFar(save);
    } catch {
      words = ''; // A save this version can't read says nothing about itself.
    }
  }
  return words ? `${words}, just as you left it` : 'Just as you left it';
}

function continueCard(shell: Shell, save: SavedGame): HTMLElement {
  const game = manifestOf(save.gameId);
  return el(
    'button',
    { type: 'button', class: 'continue', 'data-id': 'continue', on: { click: () => shell.openGame(game.id) } },
    el('span', { class: 'continue-icon', html: icon('play') }),
    el(
      'span',
      { class: 'continue-text' },
      el('strong', { text: `Carry on with ${game.name}` }),
      el('span', { text: soFarWords(game, save) }),
    ),
  );
}

/** Only shown if the photos part has something to ask. A first visit otherwise goes straight to the games. */
async function showWelcome(shell: Shell): Promise<void> {
  const panel = el('div');
  const stop = shell.photos.mountWelcome(panel);
  shell.settings.setFlag('welcome-seen');
  if (!stop) return;
  await new Promise<void>((resolve) => {
    const done = () => {
      stop();
      dialog.close();
      resolve();
    };
    const dialog = openDialog({
      title: 'Welcome to The Games Drawer',
      className: 'dialog-welcome',
      body: panel,
      onDismiss: done,
      footer: el('div', { class: 'dialog-buttons' }, button({ label: 'Start playing', look: 'primary', id: 'start-playing', onPress: done })),
    });
  });
}
