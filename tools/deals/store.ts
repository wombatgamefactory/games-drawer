// Where the work is kept: one line of JSON for each deal tried, outside the repo, so that a run can be
// stopped and carried on. GD_SOLUTIONS names another folder.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const folder = (): string => process.env.GD_SOLUTIONS ?? join(homedir(), '.games-drawer-deals');

/** A deal tried: its winning moves, separated by spaces, or null if the search limit was reached. */
export interface Solved {
  seed: number;
  moves: string | null;
  ms: number;
}

export const fileOf = (list: string, kind: 'solve' | 'rate'): string => join(folder(), `${list}.${kind}.jsonl`);

/** The lines of a file by seed. A line cut short by a stopped run is passed over. */
export function load<T extends { seed: number }>(list: string, kind: 'solve' | 'rate'): Map<number, T> {
  const found = new Map<number, T>();
  const file = fileOf(list, kind);
  if (!existsSync(file)) return found;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line) continue;
    try {
      const entry = JSON.parse(line) as T;
      found.set(entry.seed, entry);
    } catch {
      // Cut short.
    }
  }
  return found;
}

export function append(list: string, kind: 'solve' | 'rate', entry: object): void {
  mkdirSync(folder(), { recursive: true });
  appendFileSync(fileOf(list, kind), `${JSON.stringify(entry)}\n`);
}
