// Engines must be pure. This finds every engine folder by itself, so new games are covered without
// touching it. `npm run typecheck` also compiles these folders without the browser's types.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { GAME_IDS } from '../../src/contracts/game';

const src = path.resolve(import.meta.dirname, '../../src');

const FORBIDDEN: [RegExp, string][] = [
  [/\bMath\s*(\.\s*random|\[)/, 'Math.random: use the seeded generator'],
  [/\bDate\b/, 'Date: engines have no clock'],
  [/\bperformance\b/, 'performance: engines have no clock'],
  [/\b(setTimeout|setInterval|queueMicrotask|requestAnimationFrame)\b/, 'timers'],
  [/\b(document|window|globalThis|self|navigator|location|HTMLElement|Element)\b(?!\s*:)/, 'the browser'],
  [/\b(localStorage|sessionStorage|indexedDB|caches|crypto|fetch|XMLHttpRequest|process|require)\b/, 'storage, network or system'],
  [/\bconsole\b/, 'console'],
  [/\bimport\s*\(/, 'dynamic import'],
];

function filesIn(folder: string): string[] {
  return readdirSync(folder).flatMap((name) => {
    const full = path.join(folder, name);
    return statSync(full).isDirectory() ? filesIn(full) : [full];
  });
}

/** Comments and the words inside plain strings are allowed to mention anything. */
export function codeOnly(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"/g, "''")
    .replace(/\/\/.*$/gm, '');
}

export function impurities(source: string): string[] {
  return FORBIDDEN.filter(([pattern]) => pattern.test(codeOnly(source))).map(([, why]) => why);
}

const inside = (file: string): boolean => /^(engine|games\/[^/]+\/engine)\//.test(path.relative(src, file).replaceAll('\\', '/'));

const folders = [path.join(src, 'engine'), ...GAME_IDS.map((id) => path.join(src, 'games', id, 'engine')).filter(existsSync)];

describe('engine folders', () => {
  for (const folder of folders) {
    for (const file of filesIn(folder)) {
      const name = path.relative(src, file).replaceAll('\\', '/');
      test(`${name} is pure`, () => {
        const source = readFileSync(file, 'utf8');
        expect(impurities(source)).toEqual([]);
        for (const [, target] of source.matchAll(/from\s+'([^']+)'/g)) {
          expect(target!.startsWith('.'), `${name} imports the package ${target}`).toBe(true);
          expect(inside(path.resolve(path.dirname(file), target!)), `${name} imports ${target}, outside the engine folders`).toBe(true);
        }
      });
    }
  }

  test('a finished game keeps its rules in an engine folder', async () => {
    const { GAMES } = await import('../../src/games/registry');
    for (const game of GAMES.filter((g) => g.status === 'ready')) {
      expect(existsSync(path.join(src, 'games', game.id, 'engine')), `${game.id} has no engine folder`).toBe(true);
    }
  });

  test('the check itself catches each kind of fault', () => {
    for (const fault of ['const x = Math.random();', 'new Date()', 'document.body', 'localStorage.x', 'setTimeout(f, 1)', 'performance.now()', 'fetch(u)', "await import('x')"]) {
      expect(impurities(fault), fault).not.toEqual([]);
    }
    expect(impurities("// Math.random is not allowed\nconst say = 'Look at the window';")).toEqual([]);
  });
});
