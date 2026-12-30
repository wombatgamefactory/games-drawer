import './styles/tokens.css';
import './styles/base.css';
import './styles/components.css';
import './styles/shell.css';
import './styles/table.css';
import type { GameId } from './contracts/game';
import type { AppServices, ScreenName } from './contracts/services';
import { prepareCardArt } from './cards/face';
import { createDealSource } from './deals/source';
import { GAMES } from './games/registry';
import { createHistory } from './history/index';
import { createPhotos } from './photos/index';
import { createWebPlatform } from './platform/web/web-platform';
import { createReport } from './report/index';
import { createRewards } from './rewards/index';
import { createStorageProblem, knownGame, Navigator, readRoute, setGameIds } from './shell/app';
import type { Route, Screen, Shell } from './shell/app';
import { mountGame } from './shell/game-host';
import { mountHome } from './shell/home';
import { reportLink } from './shell/report-link';
import { createShellStore } from './shell/settings-store';
import { mountSettings } from './shell/settings-screen';
import { button, ui } from './ui/components';
import { el } from './ui/dom';

const TITLES: Record<Exclude<ScreenName, 'home'>, string> = {
  settings: 'Settings',
  album: 'My album',
  history: 'Your games',
  'how-pieces-work': 'How pieces work',
};

async function start(): Promise<void> {
  const root = document.getElementById('app')!;
  setGameIds(GAMES.map((game) => game.id));
  const platform = await createWebPlatform();
  let shell: Shell | undefined;
  const storageProblem = createStorageProblem(() => shell?.report);
  const settings = await createShellStore(platform.storage, storageProblem);

  const services: AppServices = { platform, settings, games: GAMES, ui, go: (screen) => void navigator.go({ screen }) };
  const report = createReport(services);
  window.addEventListener('error', (event) => report.captureError(event.error ?? event.message, 'window'));
  window.addEventListener('unhandledrejection', (event) => report.captureError(event.reason, 'promise'));
  const photos = createPhotos(services);
  const history = createHistory(services);
  const rewards = createRewards({ ...services, photos });

  const app: Shell = {
    ...services,
    settings,
    report,
    photos,
    history,
    rewards,
    deals: createDealSource(platform),
    storageProblem,
    openGame: (gameId: GameId) => void navigator.go({ screen: 'game', gameId }),
    openReport: () => {
      const { route, screen } = navigator;
      let game: ReturnType<NonNullable<Screen['scene']>> | null = null;
      try {
        game = screen?.scene?.() ?? null;
      } catch (error) {
        // A report without the game is better than no report.
        report.captureError(error, 'bug report');
      }
      void report.open({ screen: route.screen, game }).catch((error: unknown) => report.captureError(error, 'bug report'));
    },
  };
  shell = app;

  const applyColours = () => {
    document.documentElement.dataset.suits = settings.get('suitColours');
  };
  applyColours();
  settings.onChange(applyColours);

  void prepareCardArt();

  // A family code can arrive in the address. It is taken, and the address cleaned, before anything else.
  const fragment = window.location.hash.slice(1);
  if (fragment && !fragment.startsWith('/') && photos.takeFromAddress(fragment)) {
    window.history.replaceState(null, '', window.location.pathname);
  }

  const draw = async (route: Route, element: HTMLElement): Promise<Screen> => {
    if (route.screen === 'home') return mountHome(app, element);
    if (route.screen === 'game') {
      return mountGame(app, element, route.gameId, route.seed === undefined ? undefined : { seed: route.seed, options: route.options ?? {} });
    }
    const body = el('div', { class: 'page-body' });
    element.append(
      el(
        'header',
        { class: 'page-head' },
        button({ label: 'Home', icon: 'home', id: 'home', onPress: () => app.go('home') }),
        el('h1', { text: TITLES[route.screen] }),
        // Settings has its own, at the foot of "About".
        route.screen === 'settings' ? '' : reportLink(app),
      ),
      body,
    );
    const dispose = {
      settings: () => mountSettings(app, body),
      album: () => rewards.mountAlbum(body),
      history: () => history.mountScreen(body),
      'how-pieces-work': () => rewards.mountHowPiecesWork(body),
    }[route.screen]();
    return { dispose };
  };

  let touched = false;
  window.addEventListener('pointerdown', () => (touched = true), { capture: true, once: true });
  const { updates } = platform;
  const navigator = new Navigator(root, draw, platform.install.state !== 'installed', () => {
    if (!updates.ready) return false;
    updates.apply();
    return true;
  });
  const atRest = () => navigator.route.screen === 'home' && !document.querySelector('.shade');
  updates.onReady(() => {
    if (atRest() && !touched) updates.apply();
  });
  platform.onVisibilityChange((visible) => {
    if (!visible && updates.ready && atRest()) updates.apply();
  });

  for (const [name, service] of Object.entries({ report, photos, history, rewards })) {
    try {
      await service.start();
    } catch (error) {
      report.captureError(error, `starting ${name}`);
    }
  }
  updates.start();
  await navigator.render(readRoute(window.location.hash, knownGame));
  document.documentElement.classList.add('is-ready');
}

start().catch((error: unknown) => {
  console.error(error);
  document.getElementById('app')?.replaceChildren(
    el(
      'main',
      { class: 'screen start-failed' },
      el('h1', { text: 'The Games Drawer couldn’t open' }),
      el('p', { text: 'Please close it and open it again. Your games are safe.' }),
      button({ label: 'Try again', look: 'primary', onPress: () => window.location.reload() }),
    ),
  );
});
