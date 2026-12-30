// Reading and writing games in progress, and the one transaction that ends a game (rule RW14).
import type { GameId } from '../contracts/game';
import type { GameResult, SavedGame } from '../contracts/result';
import type { GameAward, ReportService, RewardsService } from '../contracts/services';
import { StorageError } from '../contracts/storage';
import type { AppStorage } from '../contracts/storage';

export const dealKeyOf = (gameId: GameId, settingKey: string, seed: number): string => `${gameId}|${settingKey}|${seed}`;

function looksLikeSave(value: unknown): value is SavedGame {
  const save = value as Partial<SavedGame> | undefined;
  return save?.schema === 1 && typeof save.runId === 'string' && typeof save.seed === 'number' && Array.isArray(save.moves) && save.state != null;
}

export async function loadSave(storage: AppStorage, gameId: GameId): Promise<SavedGame | null> {
  const save = await storage.get('saves', gameId);
  return looksLikeSave(save) && save.gameId === gameId ? save : null;
}

/** Most recently played first. */
export async function loadSaves(storage: AppStorage): Promise<SavedGame[]> {
  const saves = (await storage.entries('saves')).map(([, value]) => value).filter(looksLikeSave);
  return saves.sort((a, b) => b.updatedAt - a.updatedAt);
}

/** The last game of this kind that reached its own end. */
export async function previousResult(storage: AppStorage, gameId: GameId): Promise<GameResult | null> {
  let latest: GameResult | null = null;
  for (const [, result] of await storage.entries<GameResult>('results')) {
    if (result.gameId === gameId && result.ending !== 'early' && (!latest || result.endedAt > latest.endedAt)) latest = result;
  }
  return latest;
}

export interface Recorded {
  award: GameAward | null;
  /** False if the device refused. The game in progress is then still there. */
  saved: boolean;
}

/**
 * Write the result, delete the game in progress and let rewards add its part, all or nothing. Recording
 * the same game twice changes nothing the second time. If the award itself fails, the result is still
 * kept, marked `pending`.
 */
export async function recordEnd(
  storage: AppStorage,
  rewards: Pick<RewardsService, 'prepareGameEnd' | 'recordGameEnd'>,
  report: Pick<ReportService, 'captureError'>,
  result: Omit<GameResult, 'award'>,
): Promise<Recorded> {
  const write = (withAward: boolean, prepared?: unknown): Promise<GameAward | null> =>
    storage.transaction(['results', 'saves', 'rewards'], async (tx) => {
      const save = await tx.get<SavedGame>('saves', result.gameId);
      if (save?.runId === result.id) await tx.delete('saves', result.gameId);
      if (await tx.get('results', result.id)) return null;
      const full: GameResult = { ...result, award: withAward ? 'recorded' : 'pending' };
      await tx.put('results', result.id, full);
      return withAward ? rewards.recordGameEnd(tx, full, prepared) : null;
    });

  try {
    const prepared = await rewards.prepareGameEnd({ ...result, award: 'recorded' });
    const award = await write(true, prepared);
    award?.committed?.();
    return { award, saved: true };
  } catch (error) {
    report.captureError(error, 'recording a finished game');
    // A full device would refuse again; anything else may be the award's fault, so try without it.
    if (error instanceof StorageError && error.kind === 'full') return { award: null, saved: false };
  }
  try {
    await write(false);
    return { award: null, saved: true };
  } catch (error) {
    report.captureError(error, 'recording a finished game without its award');
    return { award: null, saved: false };
  }
}
