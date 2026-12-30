// Makes the bank of puzzles, src/games/sudoku/engine/bank.ts, from a fixed seed: the same run gives the
// same bank. Needs node 24 (it loads the engine's TypeScript as it stands).
//
//   node tools/sudoku/generate.mjs --progress <file outside the repo>
//
// Options: --per-level 320, --workers 4 (at most), --out <path>. Progress is saved as it goes, and a run
// that is stopped carries on from the progress file.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { isMainThread, parentPort, Worker } from 'node:worker_threads';
import { grade, LEVELS, TECHNIQUES, solve } from '../../src/games/sudoku/engine/logic.ts';

const BATCH = 100;

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle(list, random) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

/** A full, random, correct grid. */
function fullGrid(random) {
  const lines = () => shuffle([0, 1, 2], random).flatMap((band) => shuffle([0, 1, 2], random).map((i) => band * 3 + i));
  const rows = lines();
  const cols = lines();
  const digits = shuffle([1, 2, 3, 4, 5, 6, 7, 8, 9], random);
  const flip = random() < 0.5;
  const grid = [];
  for (const r of rows) for (const c of cols) grid.push(digits[((flip ? c : r) * 3 + Math.floor((flip ? c : r) / 3) + (flip ? r : c)) % 9]);
  return grid;
}

/** The square and its partner half a turn away: clues are always taken out in pairs. */
const PAIRS = Array.from({ length: 41 }, (_, i) => (i === 40 ? [40] : [i, 80 - i]));

const EASIEST = { gentle: 2, easy: 4, medium: 7, hard: TECHNIQUES.length };

/** Take clues out while the techniques of `aim` can still finish it, down to at most `blanks` empty squares. */
function carve(full, aim, blanks, random) {
  const grid = [...full];
  const allowed = TECHNIQUES.slice(0, EASIEST[aim]);
  let empty = 0;
  for (const pair of shuffle([...PAIRS], random)) {
    if (empty + pair.length > blanks) continue;
    for (const cell of pair) grid[cell] = 0;
    if (solve(grid, allowed).solved) empty += pair.length;
    else for (const cell of pair) grid[cell] = full[cell];
  }
  return grid;
}

/** Digits are clues; a letter is a run of empty squares, a = 1. */
function encode(grid) {
  let text = '';
  let run = 0;
  const flush = () => {
    for (; run > 0; run -= Math.min(run, 26)) text += String.fromCharCode(96 + Math.min(run, 26));
  };
  for (const value of grid) {
    if (!value) run++;
    else {
      flush();
      text += value;
    }
  }
  flush();
  return text;
}

/** One batch of attempts, decided entirely by its number. */
function batch(number, wanted) {
  const random = mulberry32(0x5ad0c0 + number);
  const found = [];
  for (let i = 0; i < BATCH; i++) {
    const aim = wanted[i % wanted.length];
    const blanks = aim === 'gentle' ? 38 + Math.floor(random() * 7) : 64;
    const puzzle = carve(fullGrid(random), aim === 'easy' || aim === 'gentle' ? aim : 'hard', blanks, random);
    const level = grade(puzzle);
    if (level) found.push([level, encode(puzzle)]);
  }
  return found;
}

if (!isMainThread) {
  parentPort.on('message', ({ number, wanted }) => parentPort.postMessage({ number, found: batch(number, wanted) }));
  parentPort.postMessage(null);
} else {
  const arg = (name, fallback) => {
    const at = process.argv.indexOf(`--${name}`);
    return at > 0 ? process.argv[at + 1] : fallback;
  };
  const perLevel = Number(arg('per-level', 320));
  const workers = Math.min(4, Number(arg('workers', 4)));
  const out = arg('out', fileURLToPath(new URL('../../src/games/sudoku/engine/bank.ts', import.meta.url)));
  const progress = arg('progress', null);
  const saved = progress && existsSync(progress) ? JSON.parse(readFileSync(progress, 'utf8')) : null;
  const bank = saved?.bank ?? Object.fromEntries(LEVELS.map((level) => [level, []]));
  const seen = new Set(Object.values(bank).flat());
  let merged = saved?.merged ?? 0;
  let next = merged;
  const waiting = new Map();
  const wanting = () => LEVELS.filter((level) => bank[level].length < perLevel);
  const started = Date.now();

  const write = () => {
    const body = LEVELS.map((level) => `  ${level}: \`\n${bank[level].join('\n')}\n\`,`).join('\n');
    writeFileSync(
      out,
      `// Made by tools/sudoku/generate.mjs: don't edit. One puzzle to a line, row by row. A digit is a clue and\n// a letter is a run of empty squares (a = 1, b = 2 and so on). The order is fixed: a puzzle's number is its\n// place in the list, and saves and bug reports depend on it.\nexport const BANK = {\n${body}\n};\n`,
    );
  };

  await new Promise((resolve, reject) => {
    const pool = [];
    let done = false;
    const finish = () => {
      done = true;
      for (const worker of pool) void worker.terminate();
      resolve();
    };
    const send = (worker) => {
      // Every batch aims at the same mixture, so that the bank is the same however the workers are timed.
      worker.postMessage({ number: next++, wanted: ['gentle', 'easy', 'hard', 'hard'] });
    };
    for (let i = 0; i < workers; i++) {
      const worker = new Worker(fileURLToPath(import.meta.url));
      pool.push(worker);
      worker.on('error', reject);
      worker.on('message', (message) => {
        if (done) return;
        if (message) waiting.set(message.number, message.found);
        // Batches are taken in order, so that the bank doesn't depend on which worker was quickest.
        while (waiting.has(merged) && wanting().length) {
          for (const [level, puzzle] of waiting.get(merged)) {
            if (bank[level].length < perLevel && !seen.has(puzzle)) {
              bank[level].push(puzzle);
              seen.add(puzzle);
            }
          }
          waiting.delete(merged++);
          if (merged % 10 === 0) {
            if (progress) writeFileSync(progress, JSON.stringify({ merged, bank }));
            console.log(`batch ${merged}: ${LEVELS.map((l) => `${l} ${bank[l].length}`).join(', ')} (${Math.round((Date.now() - started) / 1000)} s)`);
          }
        }
        if (!wanting().length) finish();
        else send(worker);
      });
    }
  });

  if (progress) writeFileSync(progress, JSON.stringify({ merged, bank }));
  write();
  console.log(`Wrote ${out}: ${readFileSync(out).length} bytes, ${LEVELS.map((l) => `${l} ${bank[l].length}`).join(', ')}, ${merged} batches.`);

  // For each level: the share of puzzles that can't be finished without each technique, and the share whose
  // solving path uses it.
  for (const level of LEVELS) {
    const needed = Object.fromEntries(TECHNIQUES.map((t) => [t, 0]));
    const used = { ...needed };
    let stuck = 0;
    let blanks = 0;
    for (const puzzle of bank[level]) {
      const grid = [...puzzle].flatMap((c) => (c >= '0' && c <= '9' ? [Number(c)] : Array(c.charCodeAt(0) - 96).fill(0)));
      const result = solve(grid);
      for (const t of TECHNIQUES) {
        if (result.used[t]) used[t]++;
        if (!solve(grid, TECHNIQUES.filter((other) => other !== t)).solved) needed[t]++;
      }
      stuck += result.stuck;
      blanks += grid.filter((v) => !v).length;
    }
    const percent = (n) => Math.round((100 * n) / bank[level].length);
    console.log(`${level}: empty squares ${(blanks / bank[level].length).toFixed(1)}; times stuck ${(stuck / bank[level].length).toFixed(2)}`);
    for (const t of TECHNIQUES.filter((name) => used[name])) console.log(`  ${t}: used ${percent(used[t])}%, needed ${percent(needed[t])}%`);
  }
}
