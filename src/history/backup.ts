// The backup file: how everything a player has done is carried to another device, or to a later app.
//
// THE FORMAT (version 1). One UTF-8 JSON object, saved as `games-drawer-copy-YYYY-MM-DD.json`:
//
//   {
//     "app": "games-drawer",        // always
//     "kind": "backup",             // always
//     "format": 1,                  // raised when a reader of the old format could no longer manage
//     "appVersion": "0.1.0",        // the app that wrote it
//     "madeAt": 1798628400000,      // milliseconds since 1970
//     "utcOffsetMinutes": 0,        // local time then, for saying when it was made
//     "check": "1a2b3c4d",          // FNV-1a (32 bit, hex) of JSON.stringify(stores): catches damage, not tampering
//     "stores": {                   // one list of [key, value] pairs for each store in BACKUP_STORES
//       "saves":    [["klondike", SavedGame], ...],      // games in progress (src/contracts/result.ts)
//       "results":  [["<run id>", GameResult], ...],     // every finished game (the same file)
//       "settings": [["app", AppSettings], ["options", {...}], ["flags", {...}]],
//       "deals":    [["klondike.draw-1", ...], ...],     // winnable deals already used
//       "rewards":  [["state", State]],                  // picture progress (src/rewards/engine/state.ts)
//       "history":  []                                   // nothing of its own yet
//     }
//   }
//
// Each store's values are written and read by the part of the app that owns it, and carry their own
// version numbers. The `photos` store is NEVER written: no pictures, no captions, no family code, no key.
// Neither is `report`. After restoring on a new device the family code has to be entered again.
import { GAME_IDS } from '../contracts/game';
import { BACKUP_STORES } from '../contracts/storage';
import type { AppStorage, StoreName } from '../contracts/storage';

export const FORMAT = 1;
export const MAX_BYTES = 50 * 1024 * 1024;
/** Written into the `history` store by a restore, so that the next start can say it worked. Never backed up. */
export const RESTORED_KEY = 'restored';

export type Stores = Partial<Record<StoreName, [string, unknown][]>>;

export interface Backup {
  app: 'games-drawer';
  kind: 'backup';
  format: number;
  appVersion: string;
  madeAt: number;
  utcOffsetMinutes: number;
  check: string;
  stores: Stores;
}

/** FNV-1a, 32 bit. */
export function checksum(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export async function makeBackup(storage: AppStorage, facts: { appVersion: string; now: number; utcOffsetMinutes: number }): Promise<Backup> {
  // One transaction, so that a game ending meanwhile can't be caught half recorded.
  const stores = await storage.transaction(BACKUP_STORES, async (tx) => {
    const read: Stores = {};
    for (const store of BACKUP_STORES) {
      read[store] = (await tx.entries(store)).filter(([key]) => !(store === 'history' && key === RESTORED_KEY));
    }
    return read;
  });
  return {
    app: 'games-drawer',
    kind: 'backup',
    format: FORMAT,
    appVersion: facts.appVersion,
    madeAt: facts.now,
    utcOffsetMinutes: facts.utcOffsetMinutes,
    check: checksum(JSON.stringify(stores)),
    stores,
  };
}

export const backupFileName = (backup: Backup): string =>
  `games-drawer-copy-${new Date(backup.madeAt + backup.utcOffsetMinutes * 60000).toISOString().slice(0, 10)}.json`;

export type Reading = { ok: true; backup: Backup } | { ok: false; reason: string };

type Record_ = Record<string, unknown>;
const isObject = (v: unknown): v is Record_ => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isText = (v: unknown): v is string => typeof v === 'string';
const isGameId = (v: unknown): boolean => (GAME_IDS as readonly unknown[]).includes(v);

/** What each store's entries must look like for the app to be safe with them. */
const CHECKS: Partial<Record<StoreName, (key: string, value: unknown) => boolean>> = {
  saves: (key, v) =>
    isObject(v) && v.schema === 1 && v.gameId === key && isGameId(key) && isText(v.runId) && isNumber(v.seed) && isObject(v.options) &&
    isText(v.settingKey) && Array.isArray(v.moves) && v.moves.every(isText) && v.state !== null && v.state !== undefined &&
    isNumber(v.startedAt) && isNumber(v.updatedAt) && isNumber(v.activeMs) && isNumber(v.playMs),
  results: (key, v) =>
    isObject(v) && v.schema === 1 && v.id === key && isGameId(v.gameId) && isText(v.settingKey) && isText(v.dealKey) &&
    ['won', 'natural', 'early'].includes(v.ending as string) && isNumber(v.endedAt) && isObject(v.measures),
  settings: (_key, v) => isObject(v),
  rewards: (_key, v) => v !== null && v !== undefined,
};

const DAMAGED = 'This copy is damaged: part of it is missing or has been changed. Try another copy.';

/** Checks the whole file before anything is done with it. */
export function readBackup(text: string): Reading {
  const no = (reason: string): Reading => ({ ok: false, reason });
  if (text.trim() === '') return no('That file is empty.');
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return no(text.includes('"games-drawer"') ? 'This copy is cut short or damaged, so it can’t be read. Try another copy.' : 'That file isn’t a copy made by The Games Drawer.');
  }
  if (!isObject(data) || data.app !== 'games-drawer' || data.kind !== 'backup') return no('That file isn’t a copy made by The Games Drawer.');
  if (!isNumber(data.format) || data.format < 1) return no(DAMAGED);
  if (data.format > FORMAT) return no('This copy was made by a newer version of The Games Drawer. Update the app on this device, then try again.');
  const { stores } = data;
  if (!isObject(stores) || !isNumber(data.madeAt) || !isNumber(data.utcOffsetMinutes)) return no(DAMAGED);
  if (data.check !== checksum(JSON.stringify(stores))) return no(DAMAGED);
  for (const store of BACKUP_STORES) {
    const entries = stores[store];
    if (!Array.isArray(entries)) return no(DAMAGED);
    const check = CHECKS[store];
    for (const entry of entries) {
      if (!Array.isArray(entry) || entry.length !== 2 || !isText(entry[0])) return no(DAMAGED);
      if (check && !check(entry[0], entry[1])) return no(DAMAGED);
    }
  }
  return { ok: true, backup: data as unknown as Backup };
}

/** Replace everything here with the copy, all or nothing. Only give it a backup `readBackup` accepted. */
export async function restoreBackup(storage: AppStorage, backup: Backup): Promise<void> {
  await storage.transaction(BACKUP_STORES, async (tx) => {
    for (const store of BACKUP_STORES) {
      await tx.clear(store);
      for (const [key, value] of backup.stores[store] ?? []) await tx.put(store, key, value);
    }
    await tx.put('history', RESTORED_KEY, true);
  });
}

export interface Contents {
  finished: number;
  /** Ids of games in progress. */
  inProgress: string[];
  /** Pictures uncovered, and pieces on the one under way. */
  pictures: number;
  pieces: number;
}

export function contentsOf(backup: Backup): Contents {
  const state = backup.stores.rewards?.find(([key]) => key === 'state')?.[1];
  const rewards = isObject(state) ? state : {};
  const current = isObject(rewards.current) ? rewards.current : {};
  return {
    finished: backup.stores.results?.length ?? 0,
    inProgress: (backup.stores.saves ?? []).map(([key]) => key),
    pictures: Array.isArray(rewards.album) ? rewards.album.length : 0,
    pieces: isNumber(current.count) ? current.count : 0,
  };
}
