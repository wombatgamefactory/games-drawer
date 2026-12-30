// Makes the lists of winnable deals. From the repo's folder:
//
//   python <simrun> node --import ./tools/deals/register.mjs tools/deals/make.ts <step> [list ...]
//
//   solve    try seeds in turn until each list has enough proven deals
//   rate     play every listed deal with the stand-in players
//   write    put each list gentlest first into src/deals/banks (--replace to write over a list)
//   report   the figures for each list
//   sample   solve a random few of each written list afresh, and replay their stored solutions (--n 5)
//
// --workers 4 (the most allowed), --minutes 20: a step stops by itself after this long, keeping what it
// has done, and carries on from there when run again.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import { LISTS, listNamed, proves } from './lists';
import type { DealList } from './lists';
import { carelessPlayer, followHints, gentleness, takeWhatIsThere } from './players';
import { spiderEngine } from '../../src/games/spider/engine/spider';
import { EFFORTS, solveSpider } from './solve-spider';
import type { Rating } from './players';
import { append, folder, load } from './store';
import type { Solved } from './store';

type Job = { kind: 'solve' | 'rate' | 'check'; list: string; seed: number };

function work(job: Job): object {
  const list = listNamed(job.list);
  const started = Date.now();
  if (job.kind === 'rate') return gentleness(list, job.seed);
  if (job.kind === 'check') {
    return {
      seed: job.seed,
      hint: followHints(list, job.seed).won,
      // Pyramid: the same simple player as made the order, but other goes of its own.
      second: list.game === 'pyramid' ? takeWhatIsThere(list, job.seed, 100, 60) : carelessPlayer(list, job.seed, 8),
      // Spider: does even a very small search find the win? Nothing in the order comes from this.
      quick: list.game === 'spider' ? solveSpider(spiderEngine.create(job.seed, list.options), [{ ...EFFORTS[list.options.suits === '4' ? 4 : list.options.suits === '2' ? 2 : 1][0]!, before: 100, after: 2000, keep: 2 }]) !== null : null,
    };
  }
  const moves = list.solve(job.seed);
  // Only what the real engine plays to a win counts.
  if (moves && !proves(list, job.seed, moves)) throw new Error(`${job.list} ${job.seed}: the engine refused the solution`);
  return { seed: job.seed, moves: moves ? moves.join(' ') : null, ms: Date.now() - started };
}

/** Hand jobs to the workers until there are no more or the time is up; jobs under way are finished. */
async function pool(workers: number, until: number, next: () => Job | null, done: (job: Job, result: never) => void): Promise<void> {
  await Promise.all(
    Array.from({ length: workers }, () => {
      const worker = new Worker(new URL(import.meta.url), { execArgv: process.execArgv, resourceLimits: { maxOldGenerationSizeMb: 3000 } });
      return new Promise<void>((resolve, reject) => {
        let job: Job | null = null;
        const give = (): void => {
          job = Date.now() < until ? next() : null;
          if (job) worker.postMessage(job);
          else void worker.terminate().then(() => resolve());
        };
        worker.on('message', (result: never) => {
          done(job!, result);
          give();
        });
        worker.on('error', reject);
        give();
      });
    }),
  );
}

/** The deals a list holds: its first `size` proven seeds. */
export function proven(list: DealList): Solved[] {
  return [...load<Solved>(list.name, 'solve').values()]
    .filter((entry) => entry.moves !== null)
    .sort((a, b) => a.seed - b.seed)
    .slice(0, list.size);
}

async function solveList(list: DealList, workers: number, until: number): Promise<void> {
  const tried = load<Solved>(list.name, 'solve');
  let won = [...tried.values()].filter((e) => e.moves !== null).length;
  let seed = list.first;
  let count = 0;
  const started = Date.now();
  await pool(
    workers,
    until,
    () => {
      while (tried.has(seed)) seed++;
      // Seeds below the last one listed that a stopped run missed are still tried.
      const listed = proven(list);
      if (won >= list.size && seed > (listed[listed.length - 1]?.seed ?? 0)) return null;
      return { kind: 'solve', list: list.name, seed: seed++ };
    },
    (_job, result: Solved) => {
      append(list.name, 'solve', result);
      tried.set(result.seed, result);
      if (result.moves !== null) won++;
      if (++count % 100 === 0) console.log(`  ${list.name}: ${won}/${list.size} proven, ${tried.size} tried, ${Math.round((Date.now() - started) / 1000)}s`);
    },
  );
  console.log(`${list.name}: ${won}/${list.size} proven of ${tried.size} tried${won < list.size ? ' (not finished)' : ''}`);
}

async function rateLists(lists: DealList[], workers: number, until: number): Promise<void> {
  for (const list of lists) {
    const rated = load<Rating>(list.name, 'rate');
    const todo = proven(list).filter((e) => !rated.has(e.seed));
    let at = 0;
    await pool(
      workers,
      until,
      () => (at < todo.length ? { kind: 'rate', list: list.name, seed: todo[at++]!.seed } : null),
      (_job, result: Rating) => {
        append(list.name, 'rate', result);
        if (at % 100 === 0) console.log(`  ${list.name}: rating ${at}/${todo.length}`);
      },
    );
    console.log(`${list.name}: ${load(list.name, 'rate').size} rated`);
  }
}

/** The listed deals, gentlest first. */
function ordered(list: DealList): Rating[] {
  const rated = load<Rating>(list.name, 'rate');
  return proven(list)
    .map((e) => {
      const rating = rated.get(e.seed);
      if (!rating) throw new Error(`${list.name}: seed ${e.seed} has not been rated`);
      return rating;
    })
    .sort((a, b) => a.key - b.key || a.seed - b.seed);
}

function write(list: DealList, replace: boolean): void {
  const banks = fileURLToPath(new URL('../../src/deals/banks/', import.meta.url));
  mkdirSync(banks, { recursive: true });
  const file = `${banks}${list.name}.json`;
  if (existsSync(file) && !replace) throw new Error(`${list.name} is already written; give --replace to write over it`);
  const seeds = ordered(list).map((r) => r.seed);
  if (seeds.length < list.size) throw new Error(`${list.name}: only ${seeds.length} of ${list.size} proven`);
  writeFileSync(file, `{"version":1,"seeds":[${seeds.join(',')}]}\n`);
  console.log(`${list.name}: ${seeds.length} seeds written`);
}

async function report(lists: DealList[], workers: number): Promise<void> {
  const mean = (values: number[]): number => values.reduce((a, b) => a + b, 0) / values.length;
  const percent = (share: number): string => `${Math.round(share * 100)}%`;
  for (const list of lists) {
    const all = load<Solved>(list.name, 'solve');
    const listed = proven(list);
    const last = listed[listed.length - 1]!.seed;
    const tried = [...all.values()].filter((e) => e.seed <= last);
    const won = tried.filter((e) => e.moves !== null).length;
    const order = ordered(list);
    interface Check {
      hint: boolean;
      second: number;
      quick: boolean | null;
    }
    const second = new Map<number, Check>();
    const middle = Math.floor(order.length / 2) - 12;
    const sample = [...order.slice(0, 25), ...order.slice(middle, middle + 25), ...order.slice(-25)];
    let at = 0;
    await pool(
      workers,
      Infinity,
      () => (at < sample.length ? { kind: 'check', list: list.name, seed: sample[at++]!.seed } : null),
      (job, result: Check) => void second.set(job.seed, result),
    );
    const half = (part: Rating[]): string => {
      const found = part.map((r) => second.get(r.seed)!);
      const length = Math.round(mean(part.map((r) => listed.find((e) => e.seed === r.seed)!.moves!.split(' ').length)));
      const quick = list.game === 'spider' ? `, small search wins ${found.filter((f) => f.quick).length}/25` : '';
      return `hints win ${found.filter((f) => f.hint).length}/25${quick}, second player ${percent(mean(found.map((f) => f.second)))}, hint moves ${Math.round(mean(part.map((r) => r.hint.moves)))}, got ${percent(mean(part.map((r) => r.hint.progress)))} of the way, solution ${length}`;
    };
    console.log(
      `${list.name}: tried ${tried.length}, proven ${won}, given up ${tried.length - won}, rate ${percent(won / tried.length)}; listed ${order.length}; ` +
        `hints win ${order.filter((r) => r.hint.won).length} of the list\n  first 25:  ${half(order.slice(0, 25))}\n  middle 25: ${half(order.slice(middle, middle + 25))}\n  last 25:   ${half(order.slice(-25))}`,
    );
  }
}

/** A spot check: seeds drawn at random from the banks as written. */
async function sample(lists: DealList[], workers: number, each: number): Promise<void> {
  for (const list of lists) {
    const file = fileURLToPath(new URL(`../../src/deals/banks/${list.name}.json`, import.meta.url));
    const seeds = [...(JSON.parse(readFileSync(file, 'utf8')) as { seeds: number[] }).seeds];
    const picked = Array.from({ length: Math.min(each, seeds.length) }, () => seeds.splice(Math.floor(Math.random() * seeds.length), 1)[0]!);
    const stored = load<Solved>(list.name, 'solve');
    let at = 0;
    let solved = 0;
    await pool(
      workers,
      Infinity,
      () => (at < picked.length ? { kind: 'solve', list: list.name, seed: picked[at++]! } : null),
      (_job, result: Solved) => void (solved += result.moves === null ? 0 : 1),
    );
    const replayed = picked.filter((seed) => proves(list, seed, (stored.get(seed)?.moves ?? '').split(' '))).length;
    console.log(`${list.name}: seeds ${picked.join(' ')}: ${solved}/${picked.length} solved afresh, ${replayed}/${picked.length} stored solutions replayed to a win`);
  }
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const option = (name: string, fallback: number): number => {
    const at = args.indexOf(name);
    return at < 0 ? fallback : Number(args.splice(at, 2)[1]);
  };
  const workers = Math.min(4, option('--workers', 4));
  const each = option('--n', 5);
  const until = Date.now() + option('--minutes', 20) * 60_000;
  const replace = args.includes('--replace');
  const [step, ...names] = args.filter((a) => a !== '--replace');
  const lists = names.length > 0 ? names.map(listNamed) : LISTS;
  console.log(`Work is kept in ${folder()}`);
  if (step === 'solve') {
    for (const list of lists) if (Date.now() < until) await solveList(list, workers, until);
  } else if (step === 'rate') await rateLists(lists, workers, until);
  else if (step === 'write') for (const list of lists) write(list, replace);
  else if (step === 'report') await report(lists, workers);
  else if (step === 'sample') await sample(lists, workers, each);
  else throw new Error('Say solve, rate, write, report or sample.');
  console.log(Date.now() < until ? 'Done.' : 'Time is up: run again to carry on.');
}

if (isMainThread) await main();
else parentPort!.on('message', (job: Job) => parentPort!.postMessage(work(job)));
