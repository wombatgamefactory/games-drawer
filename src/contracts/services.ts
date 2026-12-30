// The four services later work fills in. Each folder exports one `create...` function with the
// signature below; src/main.ts calls it once. Every mount function draws into an empty element the
// shell provides and returns a function that cleans up.
import type { GameOptions, Move } from '../engine/engine';
import type { Disposer, GameId, GameManifest, GameUi } from './game';
import type { Platform } from './platform';
import type { GameResult } from './result';
import type { SettingsStore } from './settings';
import type { StorageTx } from './storage';

/** What every service is given. */
export interface AppServices {
  platform: Platform;
  settings: SettingsStore;
  /** Every game in this build (up to ten), in home-screen order. */
  games: readonly GameManifest[];
  ui: GameUi;
  /** Move between screens. */
  go(screen: ScreenName): void;
}

export type ScreenName = 'home' | 'settings' | 'album' | 'history' | 'how-pieces-work';

// ---------- src/rewards ----------

export type CreateRewards = (app: AppServices & { photos: PhotosService }) => RewardsService;

export interface RewardsService {
  /** Once, at start-up, before the home screen: load state, settle results whose `award` is `pending`. */
  start(): Promise<void>;
  /** Home: the current picture, its count and the album buttons. */
  mountHomeCard(element: HTMLElement): Disposer;
  /** The day it is for rewards, which starts at 4 am. A screen drawn on an earlier one is out of date. */
  today(): string;
  /** Home: today's one-line message, or null for none. */
  statusLine(): string | null;
  /** Home: up to two short lines for a game's tile. Empty for none. */
  tileLines(gameId: GameId): string[];
  /** Home, just shown: a finished picture the player hasn't seen yet, for instance after a restart. */
  showWaiting(): Promise<void>;
  /** Anything slow (loading the picture list) that must happen before the transaction. Never rejects. */
  prepareGameEnd(result: GameResult): Promise<unknown>;
  /**
   * Inside the transaction that writes `result` and deletes the save. Use `tx` on the `rewards` store
   * (and read `results`) and await nothing else. Change in-memory state only once `committed` is
   * called: the transaction may still fail. If this throws, the shell records the result with
   * `award: 'pending'` instead.
   */
  recordGameEnd(tx: StorageTx, result: GameResult, prepared: unknown): Promise<GameAward>;
  /** Fill the reward part of the end panel. Not called when the award's `show` is false. */
  mountGameEnd(element: HTMLElement, award: GameAward): GameEndView;
  mountAlbum(element: HTMLElement): Disposer;
  mountHowPiecesWork(element: HTMLElement): Disposer;
}

export interface GameAward {
  /** False for an award of nothing, which is passed over in silence. */
  show: boolean;
  pieces: number;
  /** Private to the rewards folder. */
  detail?: unknown;
  /** Called by the shell as soon as the transaction has gone through. */
  committed?(): void;
}

export interface GameEndView {
  dispose: Disposer;
  /** The player pressed a button: finish any animation at once, show a completed picture, then resolve. */
  complete(): Promise<void>;
}

// ---------- src/photos ----------

export type CreatePhotos = (app: AppServices) => PhotosService;

export interface PhotosService {
  /** Once, at start-up. Must not wait for the network. */
  start(): Promise<void>;
  /**
   * Called with the part of the address after "#" before the shell reads it. Return true if it was a
   * family code; the shell then removes it from the address at once.
   */
  takeFromAddress(fragment: string): boolean;
  /** `starter` until the family code has been entered. */
  readonly source: 'starter' | 'family';
  /** Every picture in the order to uncover them. */
  list(): Promise<PhotoEntry[]>;
  /** Null if it can't be shown right now. Works for any id ever listed, starter ones included. */
  load(id: string): Promise<LoadedPhoto | null>;
  /** The list has changed: a code was entered or new pictures arrived. */
  onChange(listener: () => void): Disposer;
  /** The "Family photos" section of Settings. */
  mountSettings(element: HTMLElement): Disposer;
  /** A panel for the first-run welcome, or null when there is nothing to ask. */
  mountWelcome(element: HTMLElement): Disposer | null;
}

export interface PhotoEntry {
  id: string;
  width: number;
  height: number;
  /** Where the people are, as fractions of the picture. */
  subject?: { x: number; y: number; w: number; h: number };
  caption?: string;
  /** Shown in the album where a licence asks for it. */
  credit?: string;
}

export interface LoadedPhoto extends PhotoEntry {
  /** Usable as an image source until `release` is called. */
  src: string;
  release(): void;
}

// ---------- src/history ----------

export type CreateHistory = (app: AppServices) => HistoryService;

export interface HistoryService {
  start(): Promise<void>;
  mountScreen(element: HTMLElement): Disposer;
  /** The panel shown before a game starts: wins and bests at a glance. Leave it empty for a new game. */
  mountGameSummary(element: HTMLElement, gameId: GameId, settingKey: string): Disposer;
  /** After a game: short facts such as "Your fewest moves yet". `result` is already stored. */
  gameEndLines(result: GameResult): Promise<string[]>;
  /** The "Keep a copy" (backup and restore) section of Settings. */
  mountSettings(element: HTMLElement): Disposer;
}

// ---------- src/report ----------

export type CreateReport = (app: AppServices) => ReportService;

export interface ReportService {
  start(): Promise<void>;
  /** An error nobody handled, or one that was handled but is worth knowing about. Must never throw. */
  captureError(error: unknown, where: string): void;
  /** A small event worth having in a report: "opened klondike". Must never throw. */
  note(event: string): void;
  /** Open the report. `scene` is already frozen: a copy taken as the button was pressed. */
  open(scene: ReportScene): Promise<void>;
}

export interface ReportScene {
  screen: string;
  game: {
    gameId: GameId;
    runId: string;
    engineVersion: number;
    seed: number;
    options: GameOptions;
    moves: Move[];
    state: unknown;
  } | null;
}
