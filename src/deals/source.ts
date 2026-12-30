// Where a new game's seed comes from. If a bank of deals known to be winnable exists for the game and
// setting, and the player hasn't asked for any deal, it comes from there; otherwise it is random.
//
// A bank is src/deals/banks/<game>.<setting>.json, for example klondike.draw-1.json:
//   { "version": 1, "seeds": [12, 40, 97, ...] }
// Adding the file is all it takes: it is found at build time, loaded when first needed and stored for
// offline use. Put gentler deals first: the first unused ones are dealt first.
import type { GameId } from '../contracts/game';
import type { Platform } from '../contracts/platform';

interface Bank {
  version: 1;
  seeds: number[];
}

const FILES = import.meta.glob<Bank>('./banks/*.json', { import: 'default' });

/** Chosen at random from this many, so that two players don't get the same run of deals. */
const WINDOW = 25;

export type BankLoaders = Record<string, () => Promise<Bank>>;

export interface DealSource {
  hasBank(gameId: GameId, settingKey: string): boolean;
  /** True if any setting of the game has a bank. */
  hasAnyBank(gameId?: GameId): boolean;
  next(gameId: GameId, settingKey: string, winnable: boolean): Promise<{ seed: number; knownWinnable: boolean }>;
}

export function createDealSource(platform: Pick<Platform, 'storage' | 'randomSeed'>, files: BankLoaders = FILES): DealSource {
  const fileOf = (gameId: string, settingKey: string) => `./banks/${gameId}.${settingKey}.json`;
  return {
    hasBank: (gameId, settingKey) => fileOf(gameId, settingKey) in files,
    hasAnyBank: (gameId) => Object.keys(files).some((file) => !gameId || file.startsWith(`./banks/${gameId}.`)),
    async next(gameId, settingKey, winnable) {
      const load = winnable ? files[fileOf(gameId, settingKey)] : undefined;
      if (load) {
        try {
          const { seeds } = await load();
          if (seeds.length > 0) {
            const key = `${gameId}.${settingKey}`;
            const used = new Set((await platform.storage.get<number[]>('deals', key)) ?? []);
            let unused = seeds.filter((seed) => !used.has(seed));
            if (unused.length === 0) {
              // Every deal has been seen: start again.
              used.clear();
              unused = seeds;
            }
            const seed = unused[platform.randomSeed() % Math.min(WINDOW, unused.length)]!;
            used.add(seed);
            await platform.storage.put('deals', key, [...used]).catch(() => undefined);
            return { seed, knownWinnable: true };
          }
        } catch {
          // A bank that can't be read is no reason not to play.
        }
      }
      return { seed: platform.randomSeed(), knownWinnable: false };
    },
  };
}
