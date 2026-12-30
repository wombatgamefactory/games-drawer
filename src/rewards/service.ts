// Keeps the rewards state: loads it, settles finished games inside the shell's transaction and looks
// after the pictures, which may arrive late, fail to load or be added to. No screen code here.
import type { GameManifest } from '../contracts/game';
import type { GameResult } from '../contracts/result';
import type { AppServices, GameAward, PhotoEntry, PhotosService } from '../contracts/services';
import type { StorageTx } from '../contracts/storage';
import { dayKey } from './engine/day';
import { dayOf, fresh, NO_STOCK, openApp, place, queueOrder, settle, upgrade, welcome } from './engine/state';
import type { Award, Rules, State, Stock } from './engine/state';
import { PIECES } from './engine/values';
import * as words from './engine/words';

export type RewardsApp = AppServices & { photos: PhotosService };

export interface ServiceParts {
  /** True if the picture at `src` can really be shown. */
  probe(src: string): Promise<boolean>;
  /** Longest to wait for the picture list and each picture, and at start-up before going on. */
  patienceMs?: number;
  startPatienceMs?: number;
}

export function rulesFrom(games: readonly GameManifest[]): Rules {
  return (id) => {
    const manifest = games.find((game) => game.id === id);
    const best = manifest?.measures.find((measure) => measure.personalBest);
    return { opponent: manifest?.kind === 'opponent', best: best && { key: best.key, better: best.better } };
  };
}

const within = <T>(ms: number, work: Promise<T>, otherwise: T): Promise<T> =>
  new Promise((resolve) => {
    const timer = globalThis.setTimeout(() => resolve(otherwise), ms);
    const done = (value: T) => {
      globalThis.clearTimeout(timer);
      resolve(value);
    };
    work.then(done, () => done(otherwise));
  });

export function createRewardsService(app: RewardsApp, parts: ServiceParts) {
  const { platform, photos, games } = app;
  const rules = rulesFrom(games);
  const patience = parts.patienceMs ?? 6000;
  const listeners = new Set<() => void>();
  let memory: State = welcome(fresh());
  let away = false;

  const today = () => {
    const now = platform.now();
    return dayKey(now, platform.utcOffsetMinutes(now));
  };
  const changed = () => {
    for (const listener of listeners) listener();
  };
  const read = async (tx: StorageTx): Promise<State> => upgrade(await tx.get('rewards', 'state')) ?? welcome(fresh());

  /** Change the stored state. Keeps the change in memory even if the device refuses it. */
  async function update(change: (state: State) => State): Promise<void> {
    try {
      memory = await platform.storage.transaction(['rewards'], async (tx) => {
        const next = change(await read(tx));
        await tx.put('rewards', 'state', next);
        return next;
      });
    } catch (error) {
      console.warn('rewards: could not save', error);
      memory = change(memory);
    }
    changed();
  }

  async function canShow(id: string): Promise<boolean> {
    const photo = await within(patience, photos.load(id), null);
    if (!photo) return false;
    try {
      return await within(patience, parts.probe(photo.src), false);
    } finally {
      photo.release();
    }
  }

  /**
   * The pictures that can be used now: the current one, and enough of those next in line for `extra`
   * more pieces. Never rejects and never takes much longer than `patience`.
   */
  async function gather(extra: number): Promise<Stock> {
    const list = await within<PhotoEntry[] | null>(patience, Promise.resolve().then(() => photos.list()), null);
    if (!list || list.length === 0) return NO_STOCK;
    const state = memory;
    const wanted = 3 + Math.floor((state.owed + extra) / PIECES);
    const pictures: PhotoEntry[] = [];
    const broken: string[] = [];
    const deadline = platform.now() + patience;
    const current = state.current;
    if (current && !(await canShow(current.photoId))) broken.push(current.photoId);
    for (const picture of queueOrder(state, list)) {
      if (pictures.length >= wanted || platform.now() > deadline) break;
      if (broken.includes(picture.id)) continue;
      // The current one has been tried already. It stays in: finished, it may be the next old favourite.
      if (picture.id === current?.photoId || (await canShow(picture.id))) pictures.push(picture);
      else broken.push(picture.id);
    }
    return { pictures, broken, listed: list.map((picture) => picture.id) };
  }

  let reconciling: Promise<void> = Promise.resolve();
  /** Put any waiting pieces on a picture and note new ones. Run one at a time. */
  function reconcile(): Promise<void> {
    reconciling = reconciling.then(async () => {
      const stock = await gather(0);
      const day = today();
      await update((state) => place(state, stock, day).state);
    }).catch(() => undefined);
    return reconciling;
  }

  function opened(state: State): State {
    const result = openApp(state, today());
    away ||= result.away;
    return result.state;
  }

  async function start(): Promise<void> {
    try {
      await platform.storage.transaction(['rewards', 'results'], async (tx) => {
        let state = opened(await read(tx));
        const pending = (await tx.entries<GameResult>('results')).map(([, result]) => result).filter((result) => result.award === 'pending');
        for (const result of pending.sort((a, b) => a.endedAt - b.endedAt)) {
          // Pictures are placed afterwards: nothing but the store may be awaited in here.
          try {
            state = settle(state, result, rules, NO_STOCK).state;
          } catch {
            continue;
          }
          await tx.put('results', result.id, { ...result, award: 'recorded' });
        }
        await tx.put('rewards', 'state', state);
        memory = state;
      });
    } catch (error) {
      memory = opened(memory);
      throw error;
    } finally {
      photos.onChange(() => void reconcile());
      platform.onOnlineChange((online) => {
        if (online) void reconcile();
      });
      platform.onVisibilityChange((visible) => {
        if (visible && memory.lastOpenDate !== today()) void update(opened);
      });
      await within(parts.startPatienceMs ?? 1500, reconcile(), undefined);
    }
  }

  return {
    start,
    reconcile,
    get state() {
      return memory;
    },
    today,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    statusLine(): string {
      const line = words.statusLine(dayOf(memory, today()).counted, away);
      away = false; // the welcome back is said once
      return line;
    },
    tileLines: (gameId: Parameters<Rules>[0]): string[] => words.tileLines(gameId, dayOf(memory, today()).counted, memory.seenGames.includes(gameId)),

    prepareGameEnd: (): Promise<Stock> => gather(40).catch(() => NO_STOCK),

    async recordGameEnd(tx: StorageTx, result: GameResult, prepared: unknown): Promise<GameAward> {
      const state = await read(tx);
      const { state: next, award } = settle(state, result, rules, (prepared as Stock | null) ?? NO_STOCK);
      await tx.put('rewards', 'state', next);
      return {
        show: award.pieces > 0 || award.replay,
        pieces: award.pieces,
        detail: award satisfies Award,
        committed: () => {
          memory = next;
          changed();
        },
      };
    },

    /** RW23: the finished screen has been closed. */
    seen(photoId: string, round: number): Promise<void> {
      return update((state) => {
        const index = state.unseenCompletions.findIndex((c) => c.photoId === photoId && c.round === round);
        return index < 0 ? state : { ...state, unseenCompletions: state.unseenCompletions.filter((_, i) => i !== index) };
      });
    },
    /** The once-only lines of RW31 have been on screen. */
    noticesShown(shown: { repeat: boolean; added: boolean }): Promise<void> {
      return update((state) => ({
        ...state,
        repeatNotice: shown.repeat ? false : state.repeatNotice,
        repeatNoticeShown: state.repeatNoticeShown || shown.repeat,
        newNotice: shown.added ? false : state.newNotice,
      }));
    },
  };
}

export type RewardsCore = ReturnType<typeof createRewardsService>;
