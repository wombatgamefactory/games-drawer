// The parts every screen of the shell shares, and moving between screens.
import type { Disposer, GameId } from '../contracts/game';
import type { AppServices, HistoryService, PhotosService, ReportService, RewardsService, ScreenName } from '../contracts/services';
import { StorageError } from '../contracts/storage';
import type { DealSource } from '../deals/source';
import type { GameOptions } from '../engine/engine';
import type { ReportScene } from '../contracts/services';
import { closeAllDialogs, hideToast, ui } from '../ui/components';
import type { ShellStore } from './settings-store';

export interface Shell extends AppServices {
  settings: ShellStore;
  deals: DealSource;
  rewards: RewardsService;
  photos: PhotosService;
  history: HistoryService;
  report: ReportService;
  openGame(gameId: GameId): void;
  /** Tells the player once, kindly, that saving has failed. */
  storageProblem(error: unknown): void;
  /** Freeze what is happening now and open the bug report. */
  openReport(): void;
}

/** What a screen gives back when it is shown. */
export interface Screen {
  dispose: Disposer;
  /** Resolves when it is safe to leave: everything is saved. */
  settle?(): Promise<void>;
  scene?(): ReportScene['game'];
}

export type Route =
  | { screen: ScreenName }
  | { screen: 'game'; gameId: GameId; seed?: number; options?: GameOptions };

const SCREENS: ScreenName[] = ['home', 'settings', 'album', 'history', 'how-pieces-work'];

/** `#/play/klondike?seed=12&draw=3` or `#/settings`. Anything unknown is the home screen. */
export function readRoute(hash: string, isGame: (id: string) => id is GameId): Route {
  const [path = '', query = ''] = hash.replace(/^#\/?/, '').split('?');
  const [first = '', second = ''] = path.split('/');
  if (first === 'play' && isGame(second)) {
    const { seed, ...options } = Object.fromEntries(new URLSearchParams(query));
    const wanted = seed !== undefined && /^\d{1,10}$/.test(seed) ? Number(seed) >>> 0 : undefined;
    return { screen: 'game', gameId: second, seed: wanted, options: wanted === undefined ? undefined : options };
  }
  return { screen: SCREENS.find((name) => name === first) ?? 'home' };
}

const addressOf = (route: Route): string => {
  if (route.screen === 'game') return `#/play/${route.gameId}`;
  return route.screen === 'home' ? '#/' : `#/${route.screen}`;
};

/**
 * Shows one screen at a time. From the Home Screen the address is replaced rather than added to, so
 * that a swipe from the edge of the iPad can't leave a game by accident; in a browser tab the back
 * button works as people expect.
 */
export class Navigator {
  private current: Screen | null = null;
  private shown: Route = { screen: 'home' };
  private turn = 0;

  constructor(
    private readonly root: HTMLElement,
    private readonly draw: (route: Route, element: HTMLElement) => Screen | Promise<Screen>,
    private readonly keepsHistory: boolean,
    private readonly beforeHome: () => boolean,
  ) {
    window.addEventListener('popstate', () => void this.render(readRoute(window.location.hash, isGameId)));
  }

  get route(): Route {
    return this.shown;
  }
  get screen(): Screen | null {
    return this.current;
  }

  async go(route: Route): Promise<void> {
    const address = addressOf(route);
    if (this.keepsHistory && address !== window.location.hash) window.history.pushState(null, '', address);
    else window.history.replaceState(null, '', address);
    await this.render(route);
  }

  async render(route: Route): Promise<void> {
    const turn = ++this.turn;
    await this.current?.settle?.();
    if (turn !== this.turn) return;
    // A safe moment to change to a new version: nothing is in play and everything is saved.
    if (route.screen === 'home' && this.beforeHome()) return;
    this.current?.dispose();
    this.current = null;
    closeAllDialogs();
    hideToast();
    const element = document.createElement('main');
    element.className = `screen screen-${route.screen}`;
    this.root.replaceChildren(element);
    this.shown = route;
    window.scrollTo(0, 0);
    const screen = await this.draw(route, element);
    if (turn !== this.turn) screen.dispose();
    else this.current = screen;
  }
}

let isGameId: (id: string) => id is GameId = (_id): _id is GameId => false;
export function setGameIds(ids: readonly GameId[]): void {
  isGameId = (id): id is GameId => (ids as readonly string[]).includes(id);
}
export const knownGame = (id: string): id is GameId => isGameId(id);

export function createStorageProblem(report: () => ReportService | undefined): (error: unknown) => void {
  let told = false;
  return (error) => {
    report()?.captureError(error, 'saving');
    if (told) return;
    told = true;
    ui.toast(
      error instanceof StorageError && error.kind === 'full'
        ? 'This device is full, so your game can’t be saved just now.'
        : 'Your game couldn’t be saved just now. You can carry on playing.',
    );
  };
}
