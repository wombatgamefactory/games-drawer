// The bank, unpacked. A puzzle is known by its level and its number (its place in the list).
import { BANK } from './bank';
import type { Level } from './logic';

const LISTS = new Map<Level, string[]>();

function listOf(level: Level): string[] {
  let list = LISTS.get(level);
  if (!list) LISTS.set(level, (list = BANK[level].trim().split('\n')));
  return list;
}

export const countOf = (level: Level): number => listOf(level).length;

/** 81 digits, row by row, 0 for an empty square. */
export function puzzleText(level: Level, number: number): string {
  return listOf(level)[number]!.replace(/[a-z]/g, (run) => '0'.repeat(run.charCodeAt(0) - 96));
}

/**
 * Which puzzle to give a new game: the one its seed names, unless that has been had before, when it is
 * one of those that haven't. Once all have been had, they are all fresh again.
 */
export function choosePuzzle(level: Level, seed: number, had: readonly number[]): { number: number; had: number[] } {
  const count = countOf(level);
  const named = (seed >>> 0) % count;
  let used = new Set(had.filter((n) => Number.isInteger(n) && n >= 0 && n < count));
  if (used.size >= count) used = new Set();
  let number = named;
  if (used.has(named)) {
    const fresh = Array.from({ length: count }, (_, n) => n).filter((n) => !used.has(n));
    number = fresh[(seed >>> 0) % fresh.length]!;
  }
  used.add(number);
  return { number, had: [...used] };
}
