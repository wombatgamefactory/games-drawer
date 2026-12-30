// Made-up results and games for the history tests.
import type { GameResult, SavedGame } from '../../src/contracts/result';
import { klondikeEngine } from '../../src/games/klondike/engine/klondike';

export const NOON = Date.UTC(2026, 11, 30, 12);

export const result = (over: Partial<GameResult> = {}): GameResult => ({
  schema: 1, id: 'run', gameId: 'klondike', options: { draw: '1' }, settingKey: 'draw-1', seed: 4, dealKey: 'klondike|draw-1|4', knownWinnable: false,
  ending: 'won', startedAt: NOON - 400_000, endedAt: NOON, utcOffsetMinutes: 0, activeSeconds: 300, playSeconds: 300, moves: 112,
  measures: { moves: 112, seconds: 300 }, highlights: {}, appVersion: '0.1.0', award: 'recorded', ...over,
});

const KINDS: [GameResult['gameId'], string][] = [
  ['klondike', 'draw-1'], ['klondike', 'draw-3'], ['spider', 'suits-1'], ['spider', 'suits-2'], ['freecell', 'standard'], ['pyramid', 'redeals-2'],
  ['cribbage', 'medium'], ['cribbage', 'hard'], ['euchre', 'medium'],
];

/** A spread of games, the newest ending at `latest`, three a day. */
export function manyResults(count: number, latest = NOON): GameResult[] {
  return Array.from({ length: count }, (_, i) => {
    const [gameId, settingKey] = KINDS[(i * 7) % KINDS.length]!;
    const ending = i % 11 === 10 ? 'early' : i % 3 === 2 ? 'natural' : 'won';
    const moves = 90 + ((i * 37) % 120);
    const seconds = 140 + ((i * 53) % 700);
    const measures: Record<string, number> = { moves, seconds };
    if (gameId === 'spider') measures.score = 300 + ((i * 29) % 700);
    if (gameId === 'pyramid') measures.cardsLeft = ending === 'won' ? 0 : 3 + (i % 9);
    if ((gameId === 'cribbage' || gameId === 'euchre') && ending === 'won') measures.margin = 1 + (i % (gameId === 'euchre' ? 9 : 40));
    const lost = ending !== 'won';
    const highlights: Record<string, unknown> =
      gameId === 'cribbage' ? { you: lost ? 104 : 121, computer: lost ? 121 : 98 } : gameId === 'euchre' ? { us: lost ? 6 : 10, them: lost ? 10 : 7 } : {};
    return result({ id: `many-${i}`, gameId, settingKey, ending, moves, measures, highlights, endedAt: latest - i * 8 * 3_600_000 });
  });
}

/** A Klondike game a few moves in. */
export function saved(): SavedGame {
  const options = { draw: '1' };
  let state = klondikeEngine.create(4, options);
  const moves = ['c5>f', 'c4>f', 'c6>f'];
  for (const move of moves) {
    const applied = klondikeEngine.apply(state, move);
    if (!applied.ok) throw new Error(applied.reason);
    state = applied.state;
  }
  return {
    schema: 1, runId: 'saved-run', gameId: 'klondike', seed: 4, options, settingKey: 'draw-1', knownWinnable: false, engineVersion: klondikeEngine.version,
    moves, state, startedAt: NOON - 60_000, updatedAt: NOON - 30_000, activeMs: 20_000, playMs: 20_000,
  };
}
