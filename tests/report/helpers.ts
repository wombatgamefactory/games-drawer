// Games part-way through, and a pretend device, for the report tests.
import type { Platform } from '../../src/contracts/platform';
import type { ReportScene } from '../../src/contracts/services';
import { DEFAULT_SETTINGS } from '../../src/contracts/settings';
import type { SettingsReader } from '../../src/contracts/settings';
import { replay } from '../../src/engine/engine';
import type { Engine, GameOptions } from '../../src/engine/engine';
import { createRng } from '../../src/engine/rng';
import { chooseMove as cribbageMove } from '../../src/games/cribbage/engine/ai';
import { cribbageEngine } from '../../src/games/cribbage/engine/cribbage';
import { viewFor as cribbageView } from '../../src/games/cribbage/engine/view';
import { chooseMove as euchreMove } from '../../src/games/euchre/engine/ai';
import { euchreEngine } from '../../src/games/euchre/engine/euchre';
import { viewFor as euchreView } from '../../src/games/euchre/engine/view';
import { freecellEngine } from '../../src/games/freecell/engine/freecell';
import { klondikeEngine } from '../../src/games/klondike/engine/klondike';
import { pyramidEngine } from '../../src/games/pyramid/engine/pyramid';
import { GAMES } from '../../src/games/registry';
import { spiderEngine } from '../../src/games/spider/engine/spider';
import { createMemoryStorage } from '../../src/platform/memory-storage';
import { fit, prepare } from '../../src/report/compose';
import { createLog } from '../../src/report/log';
import { takeSnapshot } from '../../src/report/snapshot';

export const NOW = Date.UTC(2026, 11, 30, 11, 30);

export function fakePlatform(over: Partial<Platform> = {}): Platform {
  return {
    storage: createMemoryStorage(),
    appVersion: '0.1.0',
    appBuild: '20261230-1130',
    now: () => NOW,
    utcOffsetMinutes: () => 0,
    describeDevice: () => ({
      browser: 'Mozilla/5.0 (iPad; CPU OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
      device: 'ipad', installed: true, touchPoints: 5, width: 1180, height: 820, pixelRatio: 2, language: 'en-GB', online: true, reducedMotion: false, storage: 'device',
    }),
    ...over,
  } as Platform;
}

export const settings: SettingsReader = { get: (key) => DEFAULT_SETTINGS[key], onChange: () => () => undefined };

export const ENGINES: Record<string, Engine<any>> = {
  klondike: klondikeEngine, spider: spiderEngine, freecell: freecellEngine, pyramid: pyramidEngine, cribbage: cribbageEngine, euchre: euchreEngine,
};

export interface Played {
  id: keyof typeof ENGINES & string;
  seed: number;
  options: GameOptions;
  moves: string[];
  state: unknown;
}

/** A solitaire played at random for `length` moves, or as near as a few hundred seeds come to it. */
export function randomSolitaire(id: string, options: GameOptions, length: number): Played {
  const engine = ENGINES[id]!;
  let best: Played | null = null;
  for (let seed = 1; seed < 300; seed++) {
    const rng = createRng(seed * 7919);
    let state = engine.create(seed, options);
    const moves: string[] = [];
    while (moves.length < length && !engine.outcome(state)) {
      const legal = engine.legalMoves(state);
      if (legal.length === 0) break;
      const move = rng.pick(legal);
      const applied = engine.apply(state, move);
      if (!applied.ok) throw new Error(`${id}: ${move}: ${applied.reason}`);
      state = applied.state;
      moves.push(move);
    }
    if (!best || moves.length > best.moves.length) best = { id, seed, options, moves, state };
    if (moves.length >= length) break;
  }
  return best!;
}

/** Computer against computer. Stops after `stopAt` moves, or plays to the end. */
export function cribbageGame(seed: number, stopAt = Infinity): Played {
  let state = cribbageEngine.create(seed, { level: 'medium' });
  const moves: string[] = [];
  while (!cribbageEngine.outcome(state) && moves.length < stopAt) {
    const seat = state.phase === 'discard' ? (state.discards.player.length === 0 ? 'player' : 'opponent') : state.phase === 'starter' ? (state.dealer === 'player' ? 'opponent' : 'player') : state.turn;
    const move =
      state.phase === 'start' ? 'cut'
      : state.phase === 'deal' ? 'deal'
      : state.phase === 'clear' ? 'clear'
      : state.phase === 'show' ? 'next'
      : cribbageMove(cribbageView(state, seat), 'medium', createRng(seed + moves.length));
    const applied = cribbageEngine.apply(state, move);
    if (!applied.ok) throw new Error(`cribbage: ${move}: ${applied.reason}`);
    state = applied.state;
    moves.push(move);
  }
  return { id: 'cribbage', seed, options: { level: 'medium', count: 'off' }, moves, state };
}

export function euchreGame(seed: number, stopAt = Infinity): Played {
  let state = euchreEngine.create(seed, {});
  const moves: string[] = [];
  while (!euchreEngine.outcome(state) && moves.length < stopAt) {
    const move = state.phase === 'trickDone' ? 'clear' : state.phase === 'handDone' ? 'next' : euchreMove(euchreView(state, state.turn), 'medium');
    const applied = euchreEngine.apply(state, move);
    if (!applied.ok) throw new Error(`euchre: ${move}: ${applied.reason}`);
    state = applied.state;
    moves.push(move);
  }
  return { id: 'euchre', seed, options: { level: 'medium' }, moves, state };
}

export const sceneOf = (game: Played): ReportScene => ({
  screen: 'game',
  game: { gameId: game.id as never, runId: 'run', engineVersion: ENGINES[game.id]!.version, seed: game.seed, options: game.options, moves: [...game.moves], state: structuredClone(game.state) },
});

/** The email the app would write for this scene. */
export async function emailFor(scene: ReportScene, typed = 'The cards stopped moving.') {
  const platform = fakePlatform();
  const log = createLog(platform);
  log.note('started a game');
  log.error(new TypeError('cannot read properties of undefined'), 'window');
  const payload = await takeSnapshot({ platform, settings, log, engineFor: async (id) => ENGINES[id]! }, scene);
  const prepared = await prepare(payload);
  return { payload, prepared, fitted: fit(prepared, GAMES, typed) };
}

/** The position a move list leads to. */
export const rebuild = (game: Played, moves: string[]) => replay(ENGINES[game.id]!, game.seed, game.options, moves).at(-1);
