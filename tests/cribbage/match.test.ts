// The long match between the computer's three levels. Skipped by the ordinary test run: it takes
// several minutes. To run it (from the repo), with 1000 games for each pairing:
//
//   CRIB_MATCH=1000 node scripts/run.mjs unit tests/cribbage/match
//
// CRIB_PAIRS picks pairings ("hard:easy,medium:easy"). CRIB_REPORT names a file to write the results to.
//
// Each shuffle is played four times: each level in each seat, with each seat dealing first. So
// neither the cards, the seat nor the first deal favours anyone.
import { appendFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import type { Level } from '../../src/games/cribbage/engine/ai';
import { replay } from '../../src/engine/engine';
import { cribbageEngine, skunk } from '../../src/games/cribbage/engine/cribbage';
import { playGame } from './helpers';

const games = Number(process.env.CRIB_MATCH ?? 0);
const pairs = (process.env.CRIB_PAIRS ?? 'hard:easy,medium:easy,hard:medium').split(',').map((p) => p.split(':') as [Level, Level]);

for (const [a, b] of pairs) {
  test.skipIf(!games)(`${a} against ${b}: ${games} games`, { timeout: 3_600_000 }, () => {
    let wins = 0;
    let winsDealingFirst = 0;
    let dealtFirst = 0;
    let skunks = 0;
    let margin = 0;
    let played = 0;
    const start = performance.now();
    for (let seed = 1; played < games; seed++) {
      for (const aSeat of ['player', 'opponent'] as const) {
        for (const first of ['player', 'opponent'] as const) {
          if (played >= games) break;
          const levels = aSeat === 'player' ? { player: a, opponent: b } : { player: b, opponent: a };
          const { state, moves } = playGame(seed, levels, `deal:${first}`);
          if (played % 50 === 0) expect(replay(cribbageEngine, seed, {}, moves).at(-1)).toEqual(state);
          const bSeat = aSeat === 'player' ? 'opponent' : 'player';
          const won = state.winner === aSeat;
          if (won) wins++;
          if (first === aSeat) {
            dealtFirst++;
            if (won) winsDealingFirst++;
          }
          if (won && skunk(state.score[bSeat]) !== 'none') skunks++;
          margin += state.score[aSeat] - state.score[bSeat];
          played++;
          if (played % 100 === 0) process.stdout.write(`${a} v ${b}: ${played} played, ${a} won ${wins}\n`);
        }
      }
    }
    const rate = wins / played;
    const error = 1.96 * Math.sqrt((rate * (1 - rate)) / played);
    const line =
      `${a} v ${b}: ${a} won ${wins} of ${played} = ${(100 * rate).toFixed(1)}% (±${(100 * error).toFixed(1)}), ` +
      `dealing first ${winsDealingFirst} of ${dealtFirst}, average margin ${(margin / played).toFixed(1)}, skunks given ${skunks}, ` +
      `${Math.round((performance.now() - start) / 1000)} s\n`;
    process.stdout.write(line);
    if (process.env.CRIB_REPORT) appendFileSync(process.env.CRIB_REPORT, line);
    expect(rate).toBeGreaterThan(0.5);
  });
}
