// Everything a report holds, gathered at the moment it is opened. Each part is taken on its own, so that
// one that fails leaves a note and the rest still arrive. Nothing here reads the `photos` store, the
// address bar or anything typed, and nothing changes the game.
import type { Platform } from '../contracts/platform';
import type { ReportScene } from '../contracts/services';
import { DEFAULT_SETTINGS } from '../contracts/settings';
import type { AppSettings, SettingsReader } from '../contracts/settings';
import { replay } from '../engine/engine';
import type { Engine } from '../engine/engine';
import { hashState, packMoves } from './code';
import type { ReportPayload } from './code';
import type { Log } from './log';

export interface SnapshotSources {
  platform: Platform;
  settings: SettingsReader;
  log: Log;
  engineFor(gameId: string): Promise<Engine<unknown>>;
}

export async function takeSnapshot(sources: SnapshotSources, scene: ReportScene): Promise<ReportPayload> {
  const { platform, settings, log } = sources;
  const failed: string[] = [];
  const part = <T>(name: string, work: () => T): T | undefined => {
    try {
      return work();
    } catch {
      failed.push(name);
      return undefined;
    }
  };

  // All of this first, and at once: the game carries on while anything is awaited.
  const at = part('time', () => platform.now()) ?? 0;
  const ago = (then: number) => Math.round((at - then) / 1000);
  const payload: ReportPayload = {
    v: 1,
    at,
    off: part('time zone', () => platform.utcOffsetMinutes(at)) ?? 0,
    app: part('version', () => platform.appVersion) ?? '?',
    build: part('build', () => platform.appBuild) ?? '?',
    screen: part('screen', () => String(scene.screen)) ?? '?',
  };
  const game = scene.game;
  let state: unknown;
  if (game) {
    payload.game = part('game', () => {
      state = structuredClone(game.state);
      return {
        id: game.gameId,
        ev: game.engineVersion,
        seed: game.seed,
        options: { ...game.options },
        moves: packMoves(game.moves),
        hash: part('position', () => hashState(state)) ?? '',
      };
    });
  }
  payload.settings = part('settings', () =>
    Object.fromEntries((Object.keys(DEFAULT_SETTINGS) as (keyof AppSettings)[]).map((key) => [key, settings.get(key)])),
  );
  payload.device = part('device', () => platform.describeDevice());
  payload.errors = part('errors', () => {
    log.flush();
    return log.errors.map((e) => [ago(e.at), e.where, e.times > 1 ? `${e.message} (${e.times} times)` : e.message]);
  });
  payload.events = part('events', () => log.events.map((e) => [ago(e.at), e.what]));

  // Do the moves still lead to this position? If not, the position itself goes too.
  if (game && payload.game) {
    const moves = [...game.moves];
    try {
      const engine = await sources.engineFor(game.gameId);
      const rebuilt = replay(engine, game.seed, game.options, moves).at(-1);
      if (hashState(rebuilt) !== payload.game.hash) throw new Error('different');
    } catch {
      payload.game.drift = true;
      payload.game.state = state;
    }
  }
  if (failed.length > 0) payload.failed = failed;
  return payload;
}
