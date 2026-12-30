// The GameModule contract: everything the shell needs to know about a game, and everything a
// game may ask of the shell. A game never imports from src/shell; it is handed a GameContext.
import type { Engine, GameOptions, Move } from '../engine/engine';
import type { Platform } from './platform';
import type { GameResult } from './result';
import type { SettingsReader } from './settings';

export const GAME_IDS = ['klondike', 'spider', 'freecell', 'pyramid', 'cribbage', 'euchre', 'sudoku', 'videopoker', 'yacht', 'fourrows'] as const;
export type GameId = (typeof GAME_IDS)[number];

/** Removes whatever a mount function added, including its listeners and timers. */
export type Disposer = () => void;

// ---------- what a game says about itself (src/games/<id>/manifest.ts, loaded at start-up) ----------

export interface GameManifest {
  id: GameId;
  name: string;
  /** One short line under the name on the home screen. */
  tagline: string;
  /** `coming-soon` shows a quiet tile that can't be opened. */
  status: 'ready' | 'coming-soon';
  /**
   * `solitaire` and `puzzle` may be left for a new deal at any time. `opponent` asks first, because a
   * two-sided game left unfinished earns nothing.
   */
  kind: 'solitaire' | 'opponent' | 'puzzle';
  /** Inline SVG, viewBox 0 0 160 120, for the home tile. Decorative: no text in it. */
  tileArt: string;
  options: OptionSpec[];
  /**
   * The key that separates records, winnable deals and rewards: "draw-1", "suits-2". Use "standard"
   * for a game without variants. Lower-case letters, digits and hyphens only.
   */
  settingKey(options: GameOptions): string;
  /** Words for a setting key, for history: "Draw 1". Must accept any key it has ever produced. */
  settingLabel(settingKey: string): string;
  /** What is worth remembering about a game. `moves` and `seconds` are the usual two. */
  measures: MeasureSpec[];
  /** True if the game can use a bank of deals known to be winnable (see src/deals). */
  winnableDeals: boolean;
  howToPlay: HowToPlay;
  /**
   * How far a game in progress has got, for "Carry on": "Hand 3", "Turn 5". Empty to say nothing. Left out,
   * it is the number of moves, which suits a solitaire. Must cope with any saved game, however old.
   */
  soFar?(game: { moves: readonly Move[]; state: unknown }): string;
  /** The few words beside a finished game in "Recent games". Left out: the two scores, or the number of moves. */
  recentWords?(result: GameResult): string;
}

export interface OptionSpec {
  key: string;
  label: string;
  help?: string;
  choices: { value: string; label: string; detail?: string }[];
  default: string;
  /**
   * `new-game`: chosen before a deal and fixed for that game.
   * `any-time`: can change mid-game (Menu, Game options) and must never affect the engine.
   */
  applies: 'new-game' | 'any-time';
}

export interface MeasureSpec {
  /** Key in GameResult.measures. */
  key: string;
  /** "Fewest moves", "Best score". Used as a history heading. */
  label: string;
  better: 'lower' | 'higher';
  format: 'count' | 'duration' | 'points';
  /** Only compare games that were won. */
  winsOnly: boolean;
  /** Exactly one measure per game is the one that earns the "best yet" pieces. */
  personalBest?: boolean;
}

export interface HowToPlay {
  sections: HowToSection[];
}
export interface HowToSection {
  heading: string;
  /** A string is a paragraph; `list` is bullet points; `figure` is an inline SVG picture. */
  body: (string | { list: string[] } | { figure: string; alt: string })[];
}

// ---------- the game itself (src/games/<id>/index.ts, loaded when first opened) ----------

export interface GameModule<S = unknown> {
  manifest: GameManifest;
  engine: Engine<S>;
  /** Draw the game into `context.root` and start or resume it. */
  mount(context: GameContext<S>): MountedGame<S>;
}

export interface MountedGame<S = unknown> {
  /** Stop timers and AI turns, remove listeners. The shell empties the root itself. */
  unmount(): void;
  /** The position right now. Called when a bug report opens and when a game is left. */
  snapshot(): GameProgress<S>;
  /**
   * The player has asked for a new game. Return the report for the game being left, or null if there
   * is nothing worth recording (no move made). A solitaire that is stuck returns ending `natural`.
   */
  leave(): EndReport | null;
  /** An `any-time` option changed. */
  optionsChanged?(options: GameOptions): void;
}

export interface GameProgress<S = unknown> {
  moves: Move[];
  state: S;
  /** Anything the view wants back on resume (never needed to rebuild the position). */
  extra?: unknown;
}

export interface GameContext<S = unknown> {
  root: HTMLElement;
  game: GameStart<S>;
  chrome: GameChrome;
  ui: GameUi;
  settings: SettingsReader;
  platform: Platform;
  /** Call after every move. Never throws; storage trouble is reported by the shell. */
  save(progress: GameProgress<S>): void;
  /**
   * Call once when the game reaches its own end. It is recorded at once; the end panel appears when
   * `flourish` (an animation, say) has finished.
   */
  finish(report: EndReport, flourish?: Promise<unknown>): void;
  /** Open the "new game" dialog, exactly as the New game button does. */
  askForNewGame(): void;
  /** Start another deal with the same options, without asking (from a stuck notice). */
  dealAgain(): void;
  /**
   * Go to the home screen from a game's own notice. With nothing passed, the game stays saved to carry on
   * later. For a game that is lost (G13) pass what `leave` returns: a report ends it, and the end panel
   * shows first if it earned anything; null (no move was made) just throws the deal away.
   */
  goHome?(lost?: EndReport | null): void;
  /** "Restart this deal": puts the record-keeping clock and nothing else back to zero. */
  restarted(): void;
}

export interface GameStart<S = unknown> {
  /** Unique to this game, kept across resumes. */
  runId: string;
  seed: number;
  options: GameOptions;
  settingKey: string;
  /** True if the deal came from the bank of winnable deals. */
  knownWinnable: boolean;
  /**
   * The last game of this kind that reached its own end, or null. For rules such as "the loser deals
   * first". The engine can't see it, so turn whatever you learn into the first move ("dealer:1").
   */
  previous: GameResult | null;
  /** Present when resuming. */
  resume: GameProgress<S> | null;
}

export interface EndReport {
  /** `won`; `natural` for a finished game that wasn't won; `early` for one that was left. */
  ending: 'won' | 'natural' | 'early';
  moves: number;
  /**
   * Values for the manifest's measures. The shell adds `moves` and `seconds` (play time as rule G6
   * defines it) if you leave them out.
   */
  measures?: Record<string, number>;
  /** Free for each game: final score, margin, skunk, best hand... JSON only. */
  highlights?: Record<string, unknown>;
  /** Up to three short facts for the end panel: "124 moves". The shell adds the time for a solitaire. */
  summary?: string[];
}

/** The bars around the table. The shell draws Home, New game and Menu; the game fills in the rest. */
export interface GameChrome {
  /** Small facts beside the title: "23 moves". */
  setStatus(text: string): void;
  /** The game's own buttons (Undo, Hint...), in order. Call again to change them. */
  setActions(actions: ChromeAction[]): void;
  /** Extra lines in the Menu (Restart this deal...). */
  setMenuItems(items: ChromeAction[]): void;
}

export interface ChromeAction {
  id: string;
  label: string;
  icon: import('../ui/icons').IconName;
  onPress(): void;
  disabled?: boolean;
  /** Draws attention: use for one action at a time, such as Finish. */
  primary?: boolean;
}

export interface GameUi {
  /** A short plain sentence that fades by itself. */
  toast(message: string, options?: { tone?: 'info' | 'refuse' | 'good' }): void;
  /** Resolves with the id of the button pressed, or null if dismissed. */
  ask<T extends string>(dialog: AskOptions<T>): Promise<T | null>;
}

export interface AskOptions<T extends string> {
  title: string;
  message?: string;
  body?: HTMLElement;
  buttons: { id: T; label: string; primary?: boolean; icon?: import('../ui/icons').IconName }[];
  /** Default true: a tap outside or Escape gives null. */
  dismissible?: boolean;
}
