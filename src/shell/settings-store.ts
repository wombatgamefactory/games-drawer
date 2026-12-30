import type { GameId } from '../contracts/game';
import { DEFAULT_SETTINGS } from '../contracts/settings';
import type { AppSettings, SettingsStore } from '../contracts/settings';
import type { AppStorage } from '../contracts/storage';
import type { GameOptions } from '../engine/engine';

/** Everything in the `settings` store, read once at start-up so that the rest of the app needn't wait. */
export interface ShellStore extends SettingsStore {
  /** The options last used for a game, or none. */
  optionsFor(gameId: GameId): GameOptions;
  setOptionsFor(gameId: GameId, options: GameOptions): void;
  /** One-off facts, such as whether the welcome has been seen. */
  flag(name: Flag): boolean;
  setFlag(name: Flag): void;
}

export type Flag = 'welcome-seen' | 'home-screen-guide-seen';

export async function createShellStore(storage: AppStorage, onProblem: (error: unknown) => void): Promise<ShellStore> {
  const read = async <T extends object>(key: string): Promise<Partial<T>> => {
    try {
      return (await storage.get<Partial<T>>('settings', key)) ?? {};
    } catch (error) {
      onProblem(error);
      return {};
    }
  };
  // Unknown or damaged values fall back to the defaults.
  const app: AppSettings = { ...DEFAULT_SETTINGS };
  const saved = await read<AppSettings>('app');
  for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof AppSettings)[]) {
    if (typeof saved[key] === typeof DEFAULT_SETTINGS[key]) Object.assign(app, { [key]: saved[key] });
  }
  const options = await read<Record<GameId, GameOptions>>('options');
  const flags = await read<Record<Flag, boolean>>('flags');
  const listeners = new Set<(key: keyof AppSettings) => void>();
  const write = (key: string, value: unknown) => void storage.put('settings', key, value).catch(onProblem);

  return {
    get: (key) => app[key],
    set(key, value) {
      if (app[key] === value) return;
      app[key] = value;
      write('app', app);
      for (const listener of listeners) listener(key);
    },
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    optionsFor: (gameId) => options[gameId] ?? {},
    setOptionsFor(gameId, chosen) {
      options[gameId] = chosen;
      write('options', options);
    },
    flag: (name) => flags[name] === true,
    setFlag(name) {
      flags[name] = true;
      write('flags', flags);
    },
  };
}
