// Shared by the reward tests: made-up finished games and pictures.
import type { Ended, Picture, Stock } from '../../src/rewards/engine/state';
import { fresh, settle, welcome } from '../../src/rewards/engine/state';
import type { State } from '../../src/rewards/engine/state';
import type { RewardGame } from '../../src/rewards/engine/values';
import { GAMES } from '../../src/games/registry';
import { rulesFrom } from '../../src/rewards/service';

export const rules = rulesFrom(GAMES);

export const pictures = (count: number, prefix = 'p'): Picture[] =>
  Array.from({ length: count }, (_, i) => ({ id: `${prefix}${String(i + 1).padStart(2, '0')}`, width: 1200, height: 900 }));

export const stockOf = (list: Picture[], broken: string[] = []): Stock => ({
  pictures: list.filter((p) => !broken.includes(p.id)),
  broken,
  listed: list.map((p) => p.id),
});

export const STOCK = stockOf(pictures(12));

/** Noon UTC on a day in December 2026. */
export const noon = (day: number, hour = 12, minute = 0): number => Date.UTC(2026, 11, day, hour, minute);

let serial = 0;
export function game(gameId: RewardGame, changes: Partial<Ended> = {}): Ended {
  serial += 1;
  return {
    gameId,
    settingKey: 'standard',
    dealKey: `${gameId}|standard|${serial}`,
    ending: 'natural',
    endedAt: noon(1),
    utcOffsetMinutes: 0,
    activeSeconds: 600,
    moves: 80,
    measures: {},
    ...changes,
  };
}

/** A state past the welcome. */
export const begun = (): State => welcome(fresh());

export function play(state: State, ...games: Ended[]) {
  let now = state;
  const awards = games.map((ended) => {
    const result = settle(now, ended, rules, STOCK);
    now = result.state;
    return result.award;
  });
  return { state: now, awards, last: awards.at(-1)! };
}

export const amounts = (award: { lines: { id: string; n: number }[] }) => Object.fromEntries(award.lines.map((line) => [line.id, line.n]));

/** Every piece ever put on a picture, wherever it is now. */
export const earned = (state: State): number => state.album.reduce((sum, e) => sum + 24 * e.round, 0) + (state.current?.count ?? 0) + state.owed;
