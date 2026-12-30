// The lists of winnable deals in src/deals/banks.
//
// By default: each list is well formed, the app's reader takes it, and a few deals from each are solved
// again and played to a win through the real engine.
//
// GD_DEALS_ALL=1: every seed of every list has its stored solution played to a win through the real engine.
// The solutions are kept outside the repo (tools/deals/store.ts says where; GD_SOLUTIONS changes it), and
// tools/deals/make.ts makes them.
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { createDealSource } from '../../src/deals/source';
import { manifest as freecell } from '../../src/games/freecell/manifest';
import { manifest as klondike } from '../../src/games/klondike/manifest';
import { manifest as pyramid } from '../../src/games/pyramid/manifest';
import { manifest as spider } from '../../src/games/spider/manifest';
import { createMemoryStorage } from '../../src/platform/memory-storage';
import { LISTS, proves } from '../../tools/deals/lists';
import { folder, load } from '../../tools/deals/store';
import type { Solved } from '../../tools/deals/store';

const BANKS = 'src/deals/banks';
const read = (name: string): { version: number; seeds: number[] } => JSON.parse(readFileSync(`${BANKS}/${name}.json`, 'utf8'));
const manifests = { klondike, spider, freecell, pyramid };
const everything = process.env.GD_DEALS_ALL === '1';
const banks = (): string[] => readdirSync(BANKS).filter((name) => name.endsWith('.json'));

test('there is a list for every setting of every solitaire, and no other', () => {
  const wanted = Object.values(manifests).flatMap((manifest) => {
    let settings: Record<string, string>[] = [{}];
    for (const spec of manifest.options.filter((o) => o.applies === 'new-game')) {
      settings = settings.flatMap((so) => spec.choices.map((choice) => ({ ...so, [spec.key]: choice.value })));
    }
    return settings.map((options) => `${manifest.id}.${manifest.settingKey(options)}`);
  });
  expect(LISTS.map((list) => list.name).sort()).toEqual([...wanted].sort());
  expect(LISTS.map((list) => `${list.game}.${manifests[list.game].settingKey(list.options)}`)).toEqual(LISTS.map((list) => list.name));
  expect(banks().sort()).toEqual(wanted.map((name) => `${name}.json`).sort());
});

test('all the lists together are small: under 100 KB', () => {
  const bytes = banks().reduce((sum, name) => sum + readFileSync(`${BANKS}/${name}`).length, 0);
  expect(bytes).toBeLessThan(100_000);
});

describe.each(LISTS)('$name', (list) => {
  const { version, seeds } = read(list.name);

  test('is the size it should be, with no seed twice', () => {
    expect(version).toBe(1);
    expect(seeds.length).toBeGreaterThanOrEqual(list.size);
    expect(new Set(seeds).size).toBe(seeds.length);
    expect(seeds.every((seed) => Number.isInteger(seed) && seed >= 0 && seed <= 0xffffffff)).toBe(true);
  });

  test('is read by the app: the first deal is one of the 25 gentlest, and none repeats', async () => {
    let turn = 0;
    const source = createDealSource(
      { storage: createMemoryStorage(), randomSeed: () => turn++ * 7 },
      { [`./banks/${list.name}.json`]: async () => ({ version: 1, seeds }) },
    );
    const dealt: number[] = [];
    for (let i = 0; i < 30; i++) {
      const deal = await source.next(list.game, list.settingKey, true);
      expect(deal.knownWinnable).toBe(true);
      expect(seeds.indexOf(deal.seed)).toBeLessThan(25 + i);
      dealt.push(deal.seed);
    }
    expect(new Set(dealt).size).toBe(30);
  });

  test('a sample solved again is won through the real engine', { timeout: 300_000 }, () => {
    for (const seed of [seeds[0]!, seeds[1]!, seeds[Math.floor(seeds.length / 2)]!]) {
      const moves = list.solve(seed);
      expect(moves, `seed ${seed}`).not.toBeNull();
      expect(proves(list, seed, moves!), `seed ${seed}`).toBe(true);
      // The check can fail: a solution stopped one move short is not a win.
      expect(proves(list, seed, moves!.slice(0, -1)), `seed ${seed}`).toBe(false);
    }
  });

  test.runIf(everything)('every seed is won by its stored solution', { timeout: 900_000 }, () => {
    const stored = load<Solved>(list.name, 'solve');
    expect(stored.size, `no solutions for ${list.name} in ${folder()}`).toBeGreaterThan(0);
    const failed = seeds.filter((seed) => {
      const moves = stored.get(seed)?.moves;
      return !moves || !proves(list, seed, moves.split(' '));
    });
    expect(failed).toEqual([]);
  });
});
