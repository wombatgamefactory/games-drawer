// Independent audit of Spider (S1 to S15).
import { describe, expect, test } from 'vitest';
import { createRng } from '../../src/engine/rng';
import type { Move } from '../../src/engine/engine';
import { scoreOf, spiderEngine as engine } from '../../src/games/spider/engine/spider';
import type { SpiderState } from '../../src/games/spider/engine/spider';
import { manifest } from '../../src/games/spider/manifest';
import { Faults, GAMES, LONG, RANKS, TIMEOUT, how, rankValue, suit, top, walk } from './helpers';
import type { Referee } from './helpers';

interface Col {
  down: string[];
  up: string[];
}
interface Ref {
  stock: string[];
  done: string[][];
  cols: Col[];
  moves: number;
}

const clone = (r: Ref): Ref => ({ stock: [...r.stock], done: r.done.map((d) => [...d]), cols: r.cols.map((c) => ({ down: [...c.down], up: [...c.up] })), moves: r.moves });
const empty = (c: Col): boolean => !c.down.length && !c.up.length;
const inSuit = (under: string, over: string): boolean => suit(under) === suit(over) && rankValue(under) === rankValue(over) + 1;
const isRun = (cards: string[]): boolean => cards.every((c, i) => i === 0 || inSuit(cards[i - 1]!, c)); // S5
const fits = (to: Col, card: string): boolean => (empty(to) ? true : rankValue(top(to.up)!) === rankValue(card) + 1); // S4, S6
const canDeal = (r: Ref): boolean =>
  r.stock.length > 0 && (r.cols.every((c) => !empty(c)) || r.cols.reduce((n, c) => n + c.down.length + c.up.length, 0) < 10); // S10, S11

interface ColumnMove {
  i: number;
  j: number;
  p: number;
  m: Move;
}
function columnMoves(r: Ref): ColumnMove[] {
  const out: ColumnMove[] = [];
  r.cols.forEach((from, i) => {
    from.up.forEach((card, p) => {
      if (!isRun(from.up.slice(p))) return;
      r.cols.forEach((to, j) => {
        if (i === j || !fits(to, card)) return;
        if (empty(to) && p === 0 && !from.down.length) return; // G8
        const n = from.up.length - p;
        out.push({ i, j, p, m: `c${i + 1}>c${j + 1}${n > 1 ? `:${n}` : ''}` });
      });
    });
  });
  return out;
}

function settle(r: Ref): void {
  for (const col of r.cols) {
    if (col.up.length >= 13) {
      const run = col.up.slice(-13);
      if (rankValue(run[0]!) === 13 && isRun(run)) r.done.push(col.up.splice(-13)); // S8
    }
    if (!col.up.length && col.down.length) col.up.push(col.down.pop()!); // S7
  }
}

function apply(r: Ref, m: Move): Ref {
  const n = clone(r);
  n.moves++;
  if (m === 'deal') {
    for (let i = 0; i < 10 && n.stock.length; i++) n.cols[i]!.up.push(n.stock.pop()!); // S9
  } else {
    const [, i, j, count] = /^c(\d+)>c(\d+)(?::(\d+))?$/.exec(m)!;
    const from = n.cols[Number(i) - 1]!;
    n.cols[Number(j) - 1]!.up.push(...from.up.splice(-Number(count ?? 1)));
  }
  settle(n);
  return n;
}

const legal = (r: Ref): Move[] => [...columnMoves(r).map((x) => x.m), ...(canDeal(r) ? ['deal'] : [])];

/** S13, the six tests in the rule's own order. */
function helpful(r: Ref, x: ColumnMove): boolean {
  const from = r.cols[x.i]!;
  const to = r.cols[x.j]!;
  const lead = from.up[x.p]!;
  const y = x.p > 0 ? from.up[x.p - 1] : top(from.down);
  const onto = top(to.up);
  if (y && x.p === 0) return true; // 1
  if (!y && !empty(to)) return true; // 2
  if (onto && suit(onto) === suit(lead) && !(y && suit(y) === suit(lead) && rankValue(y) === rankValue(lead) + 1)) return true; // 3
  if (!empty(to) && y && rankValue(y) !== rankValue(lead) + 1) return true; // 4
  if (y && r.cols.some((c, k) => k !== x.i && k !== x.j && c.up.some((card, p) => isRun(c.up.slice(p)) && inSuit(y, card)))) return true; // 5
  return apply(r, x.m).done.length > r.done.length; // 6
}
const stuck = (r: Ref): boolean => r.done.length < 8 && !r.stock.length && !columnMoves(r).some((x) => helpful(r, x)); // S13

const bare = (card: string): string => card.slice(0, 2);
const words = (stock: string[], done: string[][], cols: Col[]): string =>
  `${stock.join('')}|${done.map((d) => d.map(bare).sort().join('')).join(',')}|${cols.map((c) => `${c.down.join('')}:${c.up.join('')}`).join('/')}`;

const fromState = (s: SpiderState): Ref => clone({ stock: s.stock, done: s.done, cols: s.columns, moves: s.moves });

const UNIVERSE: Move[] = ['deal'];
for (let i = 1; i <= 10; i++)
  for (let j = 1; j <= 10; j++) {
    UNIVERSE.push(`c${i}>c${j}`);
    for (let n = 2; n <= 13; n++) UNIVERSE.push(`c${i}>c${j}:${n}`);
  }

const referee: Referee<SpiderState, Ref> = {
  start: (s) => fromState(s),
  legal,
  apply,
  seen: (s) => `${words(s.stock, s.done, s.columns)}|${s.moves}|${scoreOf(s)}`,
  mine: (r) => `${words(r.stock, r.done, r.cols)}|${r.moves}|${Math.max(0, 500 - r.moves + 100 * r.done.length)}`, // S14
  universe: () => UNIVERSE,
};

/** Keeps building in suit and turning cards, so that suits are completed now and then. */
function pick(moves: Move[], r: Ref, rng: ReturnType<typeof createRng>): Move {
  if (rng.next() < 0.12) return rng.pick(moves);
  let best: Move[] = [];
  let score = 0;
  for (const x of columnMoves(r)) {
    const from = r.cols[x.i]!;
    const onto = top(r.cols[x.j]!.up);
    const under = x.p > 0 ? from.up[x.p - 1] : undefined;
    const joins = !!onto && inSuit(onto, from.up[x.p]!);
    const already = !!under && inSuit(under, from.up[x.p]!);
    const s = joins && !already ? 4 : x.p === 0 && from.down.length ? 3 : x.p === 0 && onto ? 2 : onto && !already && !joins && (!under || rankValue(under) !== rankValue(from.up[x.p]!) + 1) ? 1 : 0;
    if (s > score) [best, score] = [[x.m], s];
    else if (s === score && s > 0) best.push(x.m);
  }
  if (best.length) return rng.pick(best);
  if (moves.includes('deal')) return 'deal';
  return rng.pick(moves);
}

function position(part: { cols: Partial<Col>[]; stock?: string[]; done?: string[][]; suits?: 1 | 2 | 4; moves?: number }): SpiderState {
  return {
    suits: part.suits ?? 1,
    moves: part.moves ?? 0,
    stock: part.stock ?? [],
    done: part.done ?? [],
    columns: Array.from({ length: 10 }, (_, i) => ({ down: [...(part.cols[i]?.down ?? [])], up: [...(part.cols[i]?.up ?? [])] })),
  };
}
const run = (s: string, from = 13, to = 1, copy = ''): string[] => Array.from({ length: from - to + 1 }, (_, i) => `${RANKS[from - 1 - i]}${s}${copy}`);
const ten = (card: string): Partial<Col>[] => Array.from({ length: 10 }, (_, i) => ({ up: [`${card}-${i + 2}`] }));
const ok = (s: SpiderState, m: Move): SpiderState => {
  const a = engine.apply(s, m);
  if (!a.ok) throw new Error(`${m} refused: ${a.reason}`);
  return a.state;
};

describe('Spider', () => {
  test('[S1][S2][S3][G1][G2][G3] 104 cards, ten columns, 54 dealt, 50 in the stock', () => {
    for (const suits of ['1', '2', '4']) {
      for (let seed = 1; seed <= 100; seed++) {
        const s = engine.create(seed, { suits });
        expect(s).toEqual(engine.create(seed, { suits }));
        const cards = engine.piles(s).flatMap((p) => p.cards.map((c) => c.id));
        expect(new Set(cards).size).toBe(104);
        const count: Record<string, number> = {};
        for (const c of cards) count[bare(c)] = (count[bare(c)] ?? 0) + 1;
        const used = suits === '1' ? ['S'] : suits === '2' ? ['S', 'H'] : ['S', 'H', 'D', 'C'];
        expect(Object.keys(count).sort()).toEqual(used.flatMap((u) => RANKS.map((r) => `${r}${u}`)).sort());
        expect(new Set(Object.values(count))).toEqual(new Set([8 / used.length]));
        expect(s.columns.map((c) => c.down.length + c.up.length)).toEqual([6, 6, 6, 6, 5, 5, 5, 5, 5, 5]);
        expect(s.columns.map((c) => c.up.length)).toEqual(Array(10).fill(1));
        expect(s.stock).toHaveLength(50);
      }
    }
    expect(manifest.options.find((o) => o.key === 'suits')!.default).toBe('1');
  });

  for (const suits of ['1', '2', '4']) {
    test(`[S4][S5][S6][S7][S8][S9][S10][S12][S14][G4][G6][G8] ${suits} suit(s): random play agrees with the referee`, () => {
      const faults = new Faults();
      let completed = 0;
      const totals = walk(
        {
          engine,
          referee,
          options: { suits },
          games: GAMES,
          maxSteps: LONG ? 250 : 180,
          pick,
          refusalsEvery: LONG ? 17 : 97,
          each(state, ref, context, step, moves) {
            if (step % 8 === 0 && engine.piles(state).reduce((n, p) => n + p.cards.length, 0) !== 104) faults.add('cards lost or doubled', context);
            if ((ref.done.length === 8) !== (engine.outcome(state)?.won ?? false)) faults.add('S12 win', context);
            if (ref.done.length < 8 && !legal(ref).length && ref.stock.length) faults.add('no legal action with cards still in the stock', context);
            if (!ref.stock.length && (step % 6 === 0 || !legal(ref).length) && engine.stuck(state) !== stuck(ref)) {
              faults.add(`S13 stuck: engine ${engine.stuck(state)}, rule ${stuck(ref)}`, () => how(moves.length, {}, []) + context());
            }
            if (ref.stock.length && step % 25 === 0 && engine.stuck(state)) faults.add('S13 stuck with cards in the stock', context);
          },
          end(_s, ref) {
            completed += ref.done.length;
          },
        },
        faults,
      );
      console.log(`Spider ${suits} suit: ${GAMES} games, ${totals.steps} moves, ${completed} suits completed, ${totals.won} won`);
      faults.expectNone();
    }, TIMEOUT);
  }

  test('[S13] each of the six tests of a helpful move, position by position', () => {
    const faults = new Faults();
    let stucks = 0;
    for (let seed = 1; seed <= (LONG ? 200_000 : 20_000); seed++) {
      const rng = createRng(seed);
      // Small made-up tableaux with no stock, where "stuck" is common.
      const cols = Array.from({ length: 10 }, () => {
        const up: string[] = [];
        let rank = 2 + rng.int(11);
        const length = rng.next() < 0.05 ? 0 : 1 + rng.int(3);
        for (let i = 0; i < length && rank >= 1; i++, rank--) up.push(`${RANKS[rank - 1]}${rng.next() < 0.5 ? 'S' : 'H'}-${rng.int(1000)}`);
        return { up, down: rng.next() < 0.1 && up.length ? ['4S-7'] : [] };
      });
      const s = position({ cols, suits: 2 });
      const want = stuck(fromState(s));
      if (want) stucks++;
      if (engine.stuck(s) !== want) faults.add(`S13 stuck: engine ${!want}, rule ${want}`, () => JSON.stringify(cols));
    }
    expect(stucks).toBeGreaterThan(20);
    faults.expectNone();
  }, TIMEOUT);

  test('[S10][S11] no deal onto an empty column, unless there are too few cards to fill them all', () => {
    const stock = Array.from({ length: 10 }, (_, i) => `2S-${i + 2}`);
    const many = position({ cols: [...ten('9S').slice(0, 8), { up: run('S', 3, 2) }], stock });
    const refused = engine.apply(many, 'deal');
    expect(refused).toEqual({ ok: false, reason: 'Fill every empty column before dealing.' });
    const few = position({ cols: ten('9S').slice(0, 9), stock }); // nine cards, ten columns
    expect(engine.legalMoves(few)).toContain('deal');
    const dealt = ok(few, 'deal');
    expect(dealt.columns.reduce((n, c) => n + c.up.length, 0)).toBe(19);
    const ten1 = position({ cols: [...ten('9S').slice(0, 8), { up: ['9S', '5S'] }], stock }); // exactly ten
    expect(engine.apply(ten1, 'deal').ok).toBe(false);
    expect(engine.apply(position({ cols: [], stock }), 'deal').ok).toBe(true);
  });

  test('[S7][S8] a suit completed by a deal leaves at once, and the card under it turns up', () => {
    const cols = ten('5S');
    cols[0] = { down: ['7H'], up: run('S', 13, 2) };
    cols[1] = { down: ['8H'], up: run('S', 13, 2, '-2') };
    const stock = [...Array.from({ length: 8 }, (_, i) => `9S-${i + 3}`), 'AS-2', 'AS']; // AS dealt first
    const s = position({ cols, stock });
    const a = engine.apply(s, 'deal');
    expect(a.ok).toBe(true);
    if (!a.ok) return;
    expect(a.state.done).toHaveLength(2);
    expect(a.state.columns[0]).toEqual({ down: [], up: ['7H'] });
    expect(a.state.columns[1]).toEqual({ down: [], up: ['8H'] });
    expect(a.state.moves).toBe(1);
    expect(engine.piles(a.state).reduce((n, p) => n + p.cards.length, 0)).toBe(engine.piles(s).reduce((n, p) => n + p.cards.length, 0));
  });

  test('[S8][S12][S14][G6] the eighth suit wins; a move counts one and each suit scores 100', () => {
    const done = Array.from({ length: 7 }, (_, i) => run('S', 13, 1, i ? `-${i + 1}` : '').reverse());
    const s = position({ done, moves: 40, cols: [{ up: run('S', 13, 2, '-8') }, { up: ['AS-8'] }] });
    expect(scoreOf(s)).toBe(500 - 40 + 700);
    const after = ok(s, 'c2>c1');
    expect(engine.outcome(after)).toEqual({ won: true });
    expect(after.moves).toBe(41);
    expect(scoreOf(after)).toBe(500 - 41 + 800);
    expect(scoreOf(position({ cols: [], moves: 800 }))).toBe(0);
    expect(scoreOf(position({ cols: [], moves: 501 }))).toBe(0);
  });

  test('[S9] five deals and no more', () => {
    let s = position({ cols: ten('5S'), stock: Array.from({ length: 50 }, (_, i) => `9S-${i + 2}`) });
    for (let i = 0; i < 5; i++) s = ok(s, 'deal');
    expect(s.stock).toHaveLength(0);
    expect(engine.apply(s, 'deal').ok).toBe(false);
  });

  test('[S15] best winning score, fewest moves and fastest win, kept for each suit option', () => {
    expect(manifest.measures.map((m) => [m.key, m.better, m.winsOnly])).toEqual([['score', 'higher', true], ['moves', 'lower', true], ['seconds', 'lower', true]]);
    expect(new Set(['1', '2', '4'].map((suits) => manifest.settingKey({ suits }))).size).toBe(3);
  });

  test('[G12] hints list every legal move exactly once, dealing included', () => {
    const faults = new Faults();
    for (let seed = 1; seed <= (LONG ? 200 : 24); seed++) {
      const options = { suits: ['1', '2', '4'][seed % 3]! };
      const rng = createRng(seed);
      let s = engine.create(seed, options);
      const moves: Move[] = [];
      for (let step = 0; step < 60; step++) {
        if (step % 12 === 0 && !engine.outcome(s)) {
          const named = engine.hints!(s).flatMap((h) => [h.move, ...(h.alike ?? [])]).filter((m): m is string => !!m);
          const want = engine.legalMoves(s);
          if ([...named].sort().join() !== [...want].sort().join()) faults.add('hint list differs from legal moves', () => `${how(seed, options, moves)} hints=${named} legal=${want}`);
          if (want.includes('deal') && !named.includes('deal')) faults.add('deal not among the hints', () => how(seed, options, moves));
        }
        const all = legal(fromState(s));
        if (!all.length) break;
        const m = pick(all, fromState(s), rng);
        s = ok(s, m);
        moves.push(m);
      }
    }
    faults.expectNone();
  }, TIMEOUT);
});
