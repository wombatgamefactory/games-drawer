// How fast pictures are finished, played through the real engine with the assumptions of the reward
// design (section 3): games chosen evenly, every one reaching its end, the design's win rates, and a
// personal best on 15% of eligible wins.
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import type { GameManifest } from '../../src/contracts/game';
import { createRng } from '../../src/engine/rng';
import { GAMES } from '../../src/games/registry';
import { settle } from '../../src/rewards/engine/state';
import type { State } from '../../src/rewards/engine/state';
import type { RewardGame } from '../../src/rewards/engine/values';
import { rulesFrom } from '../../src/rewards/service';
import { begun, pictures, stockOf } from './helpers';

const WIN_RATE: Record<RewardGame, number> = { pyramid: 0.45, klondike: 0.6, freecell: 0.75, sudoku: 0.9, spider: 0.5, cribbage: 0.5, euchre: 0.55, videopoker: 0.35, yacht: 0.5, fourrows: 0.5 };
const IDS = Object.keys(WIN_RATE) as RewardGame[];

// Sudoku is not built yet, so it has no measure: give it the one the design names.
const games: GameManifest[] = GAMES.map((g) =>
  g.id === 'sudoku' && g.measures.length === 0 ? { ...g, measures: [{ key: 'seconds', label: 'Fastest', better: 'lower', format: 'duration', winsOnly: true, personalBest: true }] } : g,
);
const rules = rulesFrom(games);
// Enough pictures that the queue is realistic without being slow to search.
const STOCK = stockOf(pictures(150));

interface Player {
  daysAWeek: number;
  gamesADay: (next: () => number) => number;
  wins?: boolean;
}

function simulate(player: Player, weeks: number) {
  const rng = createRng(20261230);
  const best: Record<string, number> = {};
  let state: State = begun();
  let playing = 0;
  let total = 0;
  let deal = 0;
  const days = weeks * 7;
  let week: number[] = [];
  for (let day = 0; day < days; day++) {
    // Exactly so many days of each week, whichever they are.
    if (day % 7 === 0) week = rng.shuffle([0, 1, 2, 3, 4, 5, 6]).slice(0, player.daysAWeek);
    if (!week.includes(day % 7)) continue;
    playing += 1;
    for (let n = player.gamesADay(() => rng.next()); n > 0; n--) {
      const gameId = rng.pick(IDS);
      const won = player.wins !== false && rng.next() < WIN_RATE[gameId];
      const rule = rules(gameId).best!;
      const sign = rule.better === 'lower' ? -1 : 1;
      const better = rng.next() < 0.15;
      const value = (best[gameId] ?? 100_000) + (better ? sign : -sign);
      if (won && (better || best[gameId] === undefined)) best[gameId] = value;
      const result = settle(
        state,
        {
          gameId,
          settingKey: 'standard',
          dealKey: `${++deal}`,
          ending: won ? 'won' : 'natural',
          endedAt: Date.UTC(2027, 0, 1, 12) + day * 86_400_000,
          utcOffsetMinutes: 0,
          activeSeconds: 600,
          moves: 100,
          measures: { [rule.key]: value },
        },
        rules,
        STOCK,
      );
      state = result.state;
      total += result.award.pieces;
    }
    // The finished screens are closed.
    state.unseenCompletions = [];
  }
  const finished = state.album.reduce((sum, entry) => sum + entry.round, 0);
  return { perDay: total / playing, daysEach: days / finished, aYear: (finished * 365) / days };
}

const starterCount = (JSON.parse(readFileSync('public/starter/list.json', 'utf8')) as unknown[]).length;

const PLAYERS: Record<string, Player> = {
  'Light: 3 games a week': { daysAWeek: 3, gamesADay: () => 1 },
  'Typical: 1-2 games, about 5 days a week': { daysAWeek: 5, gamesADay: (next) => (next() < 0.5 ? 1 : 2) },
  'Heavy: 6 games every day': { daysAWeek: 7, gamesADay: () => 6 },
  'Typical who never wins': { daysAWeek: 5, gamesADay: (next) => (next() < 0.5 ? 1 : 2), wins: false },
};

test('a typical player finishes a picture every 2 to 3 days', () => {
  const found = Object.fromEntries(Object.entries(PLAYERS).map(([name, player]) => [name, simulate(player, 520)]));
  console.table(Object.fromEntries(Object.entries(found).map(([name, f]) => [name, { 'pieces per playing day': f.perDay.toFixed(1), 'days per picture': f.daysEach.toFixed(1), 'pictures a year': Math.round(f.aYear) }])));
  const typical = found['Typical: 1-2 games, about 5 days a week']!;
  console.log(`With the ${starterCount} starter pictures a typical player starts round two after about ${Math.round(starterCount * typical.daysEach)} days.`);
  expect(typical.daysEach).toBeGreaterThanOrEqual(2);
  expect(typical.daysEach).toBeLessThanOrEqual(3);
  expect(found['Light: 3 games a week']!.daysEach).toBeGreaterThan(typical.daysEach);
  expect(found['Heavy: 6 games every day']!.daysEach).toBeLessThan(typical.daysEach);
}, 600_000);
