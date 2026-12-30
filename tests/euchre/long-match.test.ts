// The long computer-against-computer run. Skipped unless GD_EUCHRE_LONG is set, so the usual run stays
// quick. It takes a few minutes; run it through simrun:
//
//   GD_EUCHRE_LONG=1 node scripts/run.mjs unit tests/euchre/long-match
//
// (PowerShell: set $env:GD_EUCHRE_LONG = '1' first.) GD_EUCHRE_GAMES changes the sizes, as
// "medium,hardEasy,hardMedium,mediumEasy,hard" game counts.
import { performance } from 'node:perf_hooks';
import { expect, test } from 'vitest';
import type { Level } from '../../src/games/euchre/engine/ai';
import { describe as report, newFigures, playGame } from './matches';
import type { Figures } from './matches';

const run = process.env.GD_EUCHRE_LONG ? test : test.skip;
const [MEDIUM = 1000, HARD_EASY = 200, HARD_MEDIUM = 200, MEDIUM_EASY = 1000, HARD = 60] = (process.env.GD_EUCHRE_GAMES ?? '').split(',').filter(Boolean).map(Number);

const clock = () => performance.now();

/** Two pairs, each sitting North-South on half the deals and East-West on the other half, over the same deals. */
function duel(a: Level, b: Level, games: number): { figures: Figures; wins: number; asSouth: number; asWest: number } {
  const figures = newFigures();
  let asSouth = 0;
  let asWest = 0;
  for (let i = 0; i < games / 2; i++) {
    if (playGame(1000 + i, [a, b, a, b], figures, clock).score[0] >= 10) asSouth++;
    if (playGame(1000 + i, [b, a, b, a], figures, clock).score[1] >= 10) asWest++;
  }
  return { figures, wins: asSouth + asWest, asSouth, asWest };
}

function print(title: string, lines: string): void {
  process.stdout.write(`\n=== ${title}\n${lines}\n`);
}

run(`${MEDIUM} games, everyone Medium, all finish legally`, { timeout: 1_800_000 }, () => {
  const figures = newFigures();
  for (let seed = 1; seed <= MEDIUM; seed++) playGame(seed, ['medium', 'medium', 'medium', 'medium'], figures, clock);
  print('Everyone Medium', `${report(figures)}\nSouth-North won ${figures.wins[0]}, West-East ${figures.wins[1]}`);
  expect(figures.games).toBe(MEDIUM);
});

run(`everyone Hard, ${HARD} games`, { timeout: 1_800_000 }, () => {
  const figures = newFigures();
  for (let seed = 1; seed <= HARD; seed++) playGame(seed, ['hard', 'hard', 'hard', 'hard'], figures, clock);
  print('Everyone Hard', report(figures));
  expect(figures.games).toBe(HARD);
});

for (const [a, b, games] of [['hard', 'easy', HARD_EASY], ['hard', 'medium', HARD_MEDIUM], ['medium', 'easy', MEDIUM_EASY]] as const) {
  run(`a ${a} pair beats a ${b} pair`, { timeout: 1_800_000 }, () => {
    const { figures, wins, asSouth, asWest } = duel(a, b, games);
    print(`${a} pair v ${b} pair`, `${a} won ${wins} of ${figures.games} (${((100 * wins) / figures.games).toFixed(1)}%): ${asSouth} of ${figures.games / 2} sitting South-North, ${asWest} of ${figures.games / 2} sitting West-East\n${report(figures)}`);
    expect(wins / figures.games).toBeGreaterThan(a === 'hard' && b === 'medium' ? 0.5 : 0.6);
  });
}
