// The rewards state (RW28) and everything that changes it: results in, pieces out. Plain data and pure
// functions. Nothing here ever takes a piece away.
import { pieceOrder } from './picture';
import type { Subject } from './picture';
import { dayKey, dayNumber } from './day';
import * as V from './values';
import type { RewardGame } from './values';

/** What a finished game tells us: the parts of a GameResult that matter here. */
export interface Ended {
  gameId: RewardGame;
  settingKey: string;
  dealKey: string;
  ending: 'won' | 'natural' | 'early';
  endedAt: number;
  utcOffsetMinutes: number;
  activeSeconds: number;
  moves: number;
  measures: Record<string, number>;
  /**
   * `brief: true` from a game means it was over too quickly to earn as a finished game (RW3a): it earns by
   * its time instead, as an early end does, with nothing extra for a win.
   */
  highlights?: Record<string, unknown>;
}

/** What each game's manifest says that rewards need. */
export interface GameRule {
  /** A game against the computer: left unfinished, it earns nothing (RW4). */
  opponent: boolean;
  /** The measure the manifest marks `personalBest`. */
  best?: { key: string; better: 'lower' | 'higher' };
}
export type Rules = (game: RewardGame) => GameRule;

export interface Picture {
  id: string;
  width: number;
  height: number;
  subject?: Subject;
}

/** The pictures that can be used now. */
export interface Stock {
  /** Those that loaded, in the order to uncover them. */
  pictures: Picture[];
  /** Ids that would not load. */
  broken: string[];
  /** Every id in the list, or null if the list could not be had. */
  listed: string[] | null;
}

export const NO_STOCK: Stock = { pictures: [], broken: [], listed: null };

export interface Current {
  photoId: string;
  round: number;
  order: number[];
  count: number;
  width: number;
  height: number;
}

export interface AlbumEntry {
  photoId: string;
  firstDoneDate: string;
  /** The highest round finished. */
  round: number;
  /** Counts completions, so that "longest ago" and "newest" don't depend on the clock. */
  firstSeq: number;
  lastSeq: number;
}

export interface Day {
  key: string;
  counted: number;
  types: string[];
  varietyPaid: boolean;
  bestPaid: boolean;
}

export interface State {
  version: 1;
  current: Current | null;
  album: AlbumEntry[];
  paidDeals: string[];
  seenGames: string[];
  wins: Record<string, { count: number; best: number | null }>;
  day: Day;
  /** Other days already used, so that a clock or time zone moved back and forth pays no day twice. */
  earlierDays: Day[];
  welcomePaid: boolean;
  lastOpenDate: string;
  unseenCompletions: { photoId: string; round: number }[];
  repeatNoticeShown: boolean;
  /** The once-only lines of RW31 still to be shown. */
  repeatNotice: boolean;
  newNotice: boolean;
  knownPhotoIds: string[];
  /** Pieces earned while no picture could be had. They go on the next one. */
  owed: number;
  seq: number;
}

const freshDay = (key: string): Day => ({ key, counted: 0, types: [], varietyPaid: false, bestPaid: false });

export function fresh(): State {
  return {
    version: 1,
    current: null,
    album: [],
    paidDeals: [],
    seenGames: [],
    wins: {},
    day: freshDay(''),
    earlierDays: [],
    welcomePaid: false,
    lastOpenDate: '',
    unseenCompletions: [],
    repeatNoticeShown: false,
    repeatNotice: false,
    newNotice: false,
    knownPhotoIds: [],
    owed: 0,
    seq: 0,
  };
}

/** A stored value as a whole state; anything missing takes its starting value. */
export function upgrade(saved: unknown): State | null {
  if (!saved || typeof saved !== 'object') return null;
  const value = saved as Partial<State>;
  return { ...fresh(), ...value, version: 1, day: { ...freshDay(''), ...value.day } };
}

/** A copy that may be changed freely. Arrays whose items are replaced, never altered, are copied shallowly. */
function copy(state: State): State {
  return {
    ...state,
    current: state.current && { ...state.current },
    album: state.album.map((entry) => ({ ...entry })),
    paidDeals: state.paidDeals.slice(),
    seenGames: state.seenGames.slice(),
    wins: { ...state.wins },
    day: { ...state.day, types: state.day.types.slice() },
    earlierDays: state.earlierDays.slice(),
    unseenCompletions: state.unseenCompletions.slice(),
    knownPhotoIds: state.knownPhotoIds.slice(),
  };
}

/** RW12: once, on the first ever launch. */
export function welcome(state: State): State {
  if (state.welcomePaid) return state;
  return { ...state, welcomePaid: true, owed: state.owed + V.WELCOME_BONUS };
}

/** The record for a date, without changing anything. */
export function dayOf(state: State, key: string): Day {
  if (state.day.key === key) return state.day;
  return state.earlierDays.find((day) => day.key === key) ?? freshDay(key);
}

/** Make `key` the current day, bringing its record back if the date has been used before. */
function turnTo(state: State, key: string): void {
  if (state.day.key === key) return;
  const next = dayOf(state, key);
  const kept = state.earlierDays.filter((day) => day.key !== key);
  if (state.day.key !== '') kept.push(state.day);
  state.earlierDays = kept.slice(-400);
  state.day = { ...next, types: next.types.slice() };
}

/** RW25. `away` is true when the last open was 14 or more days ago. */
export function openApp(state: State, today: string): { state: State; away: boolean } {
  const away = state.lastOpenDate !== '' && dayNumber(today) - dayNumber(state.lastOpenDate) >= V.AWAY_DAYS;
  return { state: { ...state, lastOpenDate: today }, away };
}

/** Notes pictures added since we last looked (the RW31 line). */
export function noteList(state: State, listed: string[] | null): State {
  if (!listed || listed.length === 0) return state;
  const known = new Set(state.knownPhotoIds);
  const added = listed.filter((id) => !known.has(id));
  if (added.length === 0) return state;
  return { ...state, knownPhotoIds: [...state.knownPhotoIds, ...added], newNotice: state.newNotice || known.size > 0 };
}

/**
 * Pictures in the order they should be tried: those not yet finished in list order, then finished
 * ones, the longest ago first (RW20, RW27).
 */
export function queueOrder<T extends { id: string }>(state: State, list: T[]): T[] {
  const done = new Map(state.album.map((entry) => [entry.photoId, entry.lastSeq]));
  const unfinished = list.filter((picture) => !done.has(picture.id));
  const finished = list.filter((picture) => done.has(picture.id)).sort((a, b) => done.get(a.id)! - done.get(b.id)!);
  return [...unfinished, ...finished];
}

function begin(state: State, picture: Picture): Current {
  const entry = state.album.find((e) => e.photoId === picture.id);
  const round = entry ? entry.round + 1 : 1;
  const { id: photoId, width, height, subject } = picture;
  return { photoId, round, order: pieceOrder(photoId, round, width, height, subject), count: 0, width, height };
}

/** Pieces put on one picture, for showing them arrive. */
export interface Segment {
  photoId: string;
  round: number;
  order: number[];
  width: number;
  height: number;
  from: number;
  to: number;
}

function complete(state: State, current: Current, today: string): void {
  state.seq += 1;
  const entry = state.album.find((e) => e.photoId === current.photoId);
  if (entry) {
    entry.round = current.round;
    entry.lastSeq = state.seq;
  } else {
    state.album.push({ photoId: current.photoId, firstDoneDate: today, round: current.round, firstSeq: state.seq, lastSeq: state.seq });
  }
  state.unseenCompletions.push({ photoId: current.photoId, round: current.round });
}

/** Put owed pieces on pictures, starting new ones as needed (RW20, RW21, RW27). Changes `state`. */
function fill(state: State, stock: Stock, today: string): Segment[] {
  const segments: Segment[] = [];
  const next = (): Picture | undefined => queueOrder(state, stock.pictures)[0];
  for (;;) {
    if (state.current && state.current.count === 0 && stock.broken.includes(state.current.photoId)) {
      const other = next();
      if (other) state.current = begin(state, other);
    }
    if (!state.current) {
      const picture = next();
      if (!picture) break;
      const exhausted = stock.listed !== null && stock.listed.every((id) => state.album.some((e) => e.photoId === id));
      if (exhausted && !state.repeatNoticeShown) state.repeatNotice = true;
      state.current = begin(state, picture);
    }
    const current = state.current;
    const take = Math.min(V.PIECES - current.count, state.owed);
    if (take > 0) {
      segments.push({ photoId: current.photoId, round: current.round, order: current.order, width: current.width, height: current.height, from: current.count, to: current.count + take });
      current.count += take;
      state.owed -= take;
    }
    if (current.count < V.PIECES) break;
    complete(state, current, today);
    state.current = null;
  }
  return segments;
}

export function place(state: State, stock: Stock, today: string): { state: State; segments: Segment[] } {
  const next = copy(noteList(state, stock.listed));
  return { state: next, segments: fill(next, stock, today) };
}

export type LineId = 'finish' | 'time' | 'win' | 'first' | 'new' | 'variety' | 'best';

export interface Award {
  pieces: number;
  lines: { id: LineId; n: number }[];
  /** A deal that has already paid (RW13). */
  replay: boolean;
  segments: Segment[];
}

/** RW3a */
const isBrief = (ended: Pick<Ended, 'highlights'>): boolean => ended.highlights?.brief === true;

/** The finishing value: RW3, RW4, RW5 and RW7. */
export function finishingPieces(ended: Pick<Ended, 'gameId' | 'ending' | 'activeSeconds' | 'moves' | 'highlights'>, gameNumber: number, opponent: boolean): number {
  const amounts = V.AMOUNTS[ended.gameId];
  const value = gameNumber <= V.FULL_GAMES_A_DAY ? amounts.finish : amounts.later;
  const byTime = Math.min(value, Math.floor(Math.max(0, ended.activeSeconds) / V.SECONDS_PER_PIECE));
  if (ended.ending === 'early') return opponent ? 0 : byTime;
  if (isBrief(ended)) return byTime;
  if (ended.ending === 'natural' && !opponent && ended.moves < V.MIN_DEAD_END_MOVES) return 0;
  return value;
}

/** Work out one game's award and put the pieces on the picture. */
export function settle(before: State, ended: Ended, rules: Rules, stock: Stock): { state: State; award: Award } {
  const state = copy(noteList(before, stock.listed));
  const today = dayKey(ended.endedAt, ended.utcOffsetMinutes);
  const rule = rules(ended.gameId);
  const gameNumber = dayOf(state, today).counted + 1;
  const base = finishingPieces(ended, gameNumber, rule.opponent);
  const nothing = (replay: boolean) => ({ state, award: { pieces: 0, lines: [], replay, segments: [] } });
  if (base === 0) return nothing(false);
  if (state.paidDeals.includes(ended.dealKey)) return nothing(true);

  turnTo(state, today);
  const day = state.day;
  day.counted = gameNumber;
  state.paidDeals.push(ended.dealKey);
  if (state.paidDeals.length > V.PAID_DEALS_KEPT) state.paidDeals.splice(0, state.paidDeals.length - V.PAID_DEALS_KEPT);

  const lines: Award['lines'] = [{ id: ended.ending === 'early' || isBrief(ended) ? 'time' : 'finish', n: base }];
  if (ended.ending === 'won' && !isBrief(ended) && gameNumber <= V.FULL_GAMES_A_DAY) lines.push({ id: 'win', n: V.AMOUNTS[ended.gameId].win });
  if (gameNumber === 1) lines.push({ id: 'first', n: V.FIRST_GAME_BONUS });
  if (!state.seenGames.includes(ended.gameId)) {
    state.seenGames.push(ended.gameId);
    lines.push({ id: 'new', n: V.NEW_GAME_BONUS });
  }
  if (!day.types.includes(ended.gameId)) day.types.push(ended.gameId);
  if (!day.varietyPaid && day.types.length >= 2) {
    day.varietyPaid = true;
    lines.push({ id: 'variety', n: V.VARIETY_BONUS });
  }
  if (ended.ending === 'won') {
    const key = `${ended.gameId}|${ended.settingKey}`;
    const record = state.wins[key] ?? { count: 0, best: null };
    const count = record.count + 1;
    let best = record.best;
    const value = rule.best ? ended.measures[rule.best.key] : undefined;
    if (rule.best && typeof value === 'number' && Number.isFinite(value)) {
      const better = best === null || (rule.best.better === 'lower' ? value < best : value > best);
      if (better && best !== null && count >= V.WINS_BEFORE_BEST && !day.bestPaid && V.AMOUNTS[ended.gameId].best !== false) {
        day.bestPaid = true;
        lines.push({ id: 'best', n: V.BEST_BONUS });
      }
      if (better) best = value;
    }
    state.wins[key] = { count, best };
  }

  const pieces = lines.reduce((sum, line) => sum + line.n, 0);
  state.owed += pieces;
  const segments = fill(state, stock, today);
  return { state, award: { pieces, lines, replay: false, segments } };
}
