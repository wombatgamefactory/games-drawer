import type { GameOptions, Move } from '../engine/engine';
import type { GameId } from './game';

/** One per ended game, written once and never changed. Store `results`, key `id`. */
export interface GameResult {
  schema: 1;
  /** The run id of the game. A second attempt to record the same id is ignored. */
  id: string;
  gameId: GameId;
  options: GameOptions;
  /** Records are kept per game and setting: "draw-1". */
  settingKey: string;
  seed: number;
  /** `klondike|draw-1|12345`: one deal earns pieces once, however often it is replayed. */
  dealKey: string;
  knownWinnable: boolean;
  /** `won`; `natural` = finished without a win (lost, or a solitaire left when stuck); `early` = left. */
  ending: 'won' | 'natural' | 'early';
  /** Milliseconds since 1970. */
  startedAt: number;
  endedAt: number;
  /** Minutes to add to UTC for the player's local time when the game ended. */
  utcOffsetMinutes: number;
  /** Time between the player's touches, each gap capped at 60 seconds, while on screen. For rewards. */
  activeSeconds: number;
  /** From the first move to the end, on screen, uncapped (rule G6). For fastest wins. */
  playSeconds: number;
  /** Moves in the final move list; undone moves are not in it. */
  moves: number;
  /** Values for the manifest's measures. Always has `moves` and `seconds`. */
  measures: Record<string, number>;
  /** Whatever the game wants history to be able to say. */
  highlights: Record<string, unknown>;
  appVersion: string;
  /** `pending` if the award could not be worked out at the time; rewards settles it at the next start. */
  award: 'recorded' | 'pending';
}

/** A game in progress. Store `saves`, key the game id. Deleted in the transaction that writes its result. */
export interface SavedGame {
  schema: 1;
  runId: string;
  gameId: GameId;
  seed: number;
  options: GameOptions;
  settingKey: string;
  knownWinnable: boolean;
  engineVersion: number;
  moves: Move[];
  state: unknown;
  extra?: unknown;
  startedAt: number;
  updatedAt: number;
  activeMs: number;
  playMs: number;
}
