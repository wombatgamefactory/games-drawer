// Independent audit of Pyramid (P1 to P13), and of G11 as it applies to it.
import { describe, expect, test } from 'vitest';
import { createRng } from '../../src/engine/rng';
import { standardDeck } from '../../src/engine/cards';
import type { Move } from '../../src/engine/engine';
import { pyramidEngine as engine } from '../../src/games/pyramid/engine/pyramid';
import type { PyramidState } from '../../src/games/pyramid/engine/pyramid';
import { manifest } from '../../src/games/pyramid/manifest';
import { Faults, GAMES, LONG, TIMEOUT, how, rankValue, top, walk } from './helpers';
import type { Referee } from './helpers';

interface Ref {
  /** Redeals allowed: 0, 2 or Infinity. */
  allowed: number;
  used: number;
  py: (string | null)[];
  stock: string[];
  waste: string[];
  gone: string[];
}
const clone = (r: Ref): Ref => ({ ...r, py: [...r.py], stock: [...r.stock], waste: [...r.waste], gone: [...r.gone] });

const PLACES: { id: string; covers: number[] }[] = [];
for (let row = 0, index = 0; row < 7; row++) {
  for (let i = 0; i <= row; i++, index++) {
    // P2: card i of row r is covered by cards i and i+1 of the row below.
    const below = ((row + 1) * (row + 2)) / 2 + i;
    PLACES[index] = { id: `p${row + 1}-${i + 1}`, covers: row === 6 ? [] : [below, below + 1] };
  }
}

/** P4: what can be used now, pyramid first, then the second pile, then the stock. */
function available(r: Ref): [string, string][] {
  const out: [string, string][] = [];
  PLACES.forEach((p, i) => {
    if (r.py[i] && p.covers.every((c) => !r.py[c])) out.push([p.id, r.py[i]!]);
  });
  if (top(r.waste)) out.push(['waste', top(r.waste)!]);
  if (top(r.stock)) out.push(['stock', top(r.stock)!]);
  return out;
}
function removals(r: Ref): Move[] {
  const free = available(r);
  const out: Move[] = [];
  free.forEach(([a, x], i) => {
    if (rankValue(x) === 13) out.push(a); // P6
    for (const [b, y] of free.slice(i + 1)) if (rankValue(x) + rankValue(y) === 13) out.push(`${a}+${b}`); // P5
  });
  return out;
}
const canRedeal = (r: Ref): boolean => !r.stock.length && r.waste.length > 0 && r.used < r.allowed; // P10
const turns = (r: Ref): Move[] => (r.stock.length ? ['turn'] : canRedeal(r) ? ['redeal'] : []);
const legal = (r: Ref): Move[] => [...removals(r), ...turns(r)];

function apply(r: Ref, m: Move): Ref {
  const n = clone(r);
  if (m === 'turn') n.waste.push(n.stock.pop()!); // P9
  else if (m === 'redeal') {
    n.stock = n.waste.reverse();
    n.waste = [];
    n.used++;
  } else {
    for (const place of m.split('+')) {
      if (place === 'stock') n.gone.push(n.stock.pop()!);
      else if (place === 'waste') n.gone.push(n.waste.pop()!);
      else {
        const i = PLACES.findIndex((p) => p.id === place);
        n.gone.push(n.py[i]!);
        n.py[i] = null;
      }
    }
  }
  return n;
}

const won = (r: Ref): boolean => r.py.every((c) => !c); // P11
/** P12 */
function stuck(r: Ref): boolean {
  if (won(r)) return false;
  const seen = new Set<string>();
  let s = r;
  for (;;) {
    if (removals(s).length) return false;
    const key = `${s.stock.length}/${s.allowed === Infinity ? 0 : s.used}`;
    if (seen.has(key)) return true;
    seen.add(key);
    const m = turns(s)[0];
    if (!m) return true;
    s = apply(s, m);
  }
}

const allowedFor = (redeals: string): number => (redeals === '0' ? 0 : redeals === '2' ? 2 : Infinity);
const fromState = (s: PyramidState): Ref => clone({ allowed: s.redeals < 0 ? Infinity : s.redeals, used: s.redealsUsed, py: s.pyramid, stock: s.stock, waste: s.waste, gone: s.gone });
const words = (used: number, py: (string | null)[], stock: string[], waste: string[], gone: string[]): string =>
  `${used}|${py.map((c) => c ?? '--').join('')}|${stock.join('')}|${waste.join('')}|${[...gone].sort().join('')}`;

const NAMES = [...PLACES.map((p) => p.id), 'waste', 'stock'];
const UNIVERSE: Move[] = ['turn', 'redeal', ...NAMES];
NAMES.forEach((a, i) => NAMES.slice(i + 1).forEach((b) => UNIVERSE.push(`${a}+${b}`)));

const referee: Referee<PyramidState, Ref> = {
  start: (s, _seed, options) => ({ ...fromState(s), allowed: allowedFor(options.redeals!) }),
  legal,
  apply,
  seen: (s) => words(s.redealsUsed, s.pyramid, s.stock, s.waste, s.gone),
  mine: (r) => words(r.used, r.py, r.stock, r.waste, r.gone),
  universe: () => UNIVERSE,
};

function pick(moves: Move[], _r: Ref, rng: ReturnType<typeof createRng>): Move {
  const take = moves.filter((m) => m !== 'turn' && m !== 'redeal');
  if (take.length && rng.next() < 0.8) {
    const high = take.filter((m) => m.startsWith('p'));
    return rng.pick(high.length ? high : take);
  }
  return rng.pick(moves);
}

const DECK = [...standardDeck()].sort().join();
const cards = (s: PyramidState): string => engine.piles(s).flatMap((p) => p.cards.map((c) => c.id)).sort().join();

describe('Pyramid', () => {
  test('[P1][P2][P3][G1][G2][G3] 28 in the pyramid row by row, 24 in the stock, top one showing', () => {
    for (let seed = 1; seed <= 500; seed++) {
      const s = engine.create(seed, { redeals: '2' });
      expect(s).toEqual(engine.create(seed, { redeals: '2' }));
      const deck = createRng(seed).shuffle(standardDeck());
      expect(s.pyramid).toEqual(deck.slice(0, 28));
      expect([...s.stock].sort()).toEqual(deck.slice(28).sort());
      expect(s.waste).toEqual([]);
      expect(cards(s)).toBe(DECK);
      const stock = engine.piles(s).find((p) => p.id === 'stock')!;
      expect(stock.cards.map((c) => c.faceUp)).toEqual(stock.cards.map((_c, i) => i === 23));
    }
  });

  test('[P1][P5] the pairs that make thirteen are A+Q, 2+J, 3+T, 4+9, 5+8 and 6+7, and no others', () => {
    const ranks = 'A23456789TJQK';
    const wrong: string[] = [];
    for (const a of ranks) {
      for (const b of ranks) {
        const py = Array.from({ length: 28 }, (_, i) => (i === 21 ? `${a}S` : i === 22 ? `${b}H` : null));
        const s: PyramidState = { redeals: 2, redealsUsed: 0, pyramid: py, stock: [], waste: [], gone: [] };
        const want = ['A Q', '2 J', '3 T', '4 9', '5 8', '6 7'].some((p) => p === `${a} ${b}` || p === `${b} ${a}`);
        if (engine.apply(s, 'p7-1+p7-2').ok !== want) wrong.push(`${a}+${b}`);
        if (engine.apply(s, 'p7-1').ok !== (a === 'K')) wrong.push(`${a} alone`);
      }
    }
    expect(wrong).toEqual([]);
  });

  for (const redeals of ['0', '2', 'unlimited']) {
    test(`[P4][P5][P6][P7][P8][P9][P10][P11][P12][G4] redeals ${redeals}: random play agrees with the referee`, () => {
      const faults = new Faults();
      const totals = walk(
        {
          engine,
          referee,
          options: { redeals },
          games: GAMES,
          maxSteps: redeals === 'unlimited' ? 250 : 160,
          pick,
          refusalsEvery: LONG ? 7 : 19,
          each(state, ref, context) {
            if (cards(state) !== DECK) faults.add('cards lost or doubled', context);
            if (won(ref) !== (engine.outcome(state)?.won ?? false)) faults.add('P11 win', context);
            if (engine.stuck(state) !== stuck(ref)) faults.add(`P12 stuck: engine ${engine.stuck(state)}, rule ${stuck(ref)}`, context);
            if (!won(ref) && !legal(ref).length && !engine.stuck(state)) faults.add('no legal action and not said to be stuck', context);
          },
        },
        faults,
      );
      console.log(`Pyramid redeals ${redeals}: ${GAMES} games, ${totals.steps} moves, ${totals.won} won`);
      faults.expectNone();
    }, TIMEOUT);
  }

  test('[P5] a pair may be named in either order', () => {
    const s: PyramidState = { redeals: 2, redealsUsed: 0, pyramid: Array(28).fill(null).map((_, i) => (i === 27 ? 'AS' : null)), stock: ['QH'], waste: [], gone: [] };
    expect(engine.apply(s, 'stock+p7-7').ok).toBe(true);
    expect(engine.apply(s, 'p7-7+stock').ok).toBe(true);
  });

  test('[P7] a card cannot pair with one it is lying on', () => {
    // A Queen at the apex of row 6 under an Ace that is one of its two coverers, the other already gone.
    const py = Array<string | null>(28).fill(null);
    py[15] = 'QS';
    py[21] = 'AH';
    const s: PyramidState = { redeals: 2, redealsUsed: 0, pyramid: py, stock: [], waste: [], gone: [] };
    expect(engine.legalMoves(s)).toEqual([]);
    expect(engine.apply(s, 'p6-1+p7-1').ok).toBe(false);
  });

  test('[P10] two redeals give three passes, none gives one, and the order comes round the same', () => {
    for (const [redeals, passes] of [['0', 1], ['2', 3]] as const) {
      let s = engine.create(3, { redeals });
      const first = [...s.stock];
      let seen = 1;
      for (;;) {
        const m = s.stock.length ? 'turn' : 'redeal';
        const a = engine.apply(s, m);
        if (!a.ok) break;
        s = a.state;
        if (m === 'redeal') {
          seen++;
          expect(s.stock).toEqual(first);
        }
      }
      expect(seen).toBe(passes);
    }
    let s = engine.create(3, { redeals: 'unlimited' });
    for (let i = 0; i < 500; i++) {
      const a = engine.apply(s, s.stock.length ? 'turn' : 'redeal');
      expect(a.ok).toBe(true);
      if (a.ok) s = a.state;
    }
    expect(manifest.options.find((o) => o.key === 'redeals')!.default).toBe('2');
  });

  test('[P13] cards left, fewest moves and fastest time, kept for each redeal option', () => {
    expect(manifest.measures.map((m) => [m.key, m.better, m.winsOnly])).toEqual([['cardsLeft', 'lower', false], ['moves', 'lower', true], ['seconds', 'lower', true]]);
    expect(new Set(['0', '2', 'unlimited'].map((redeals) => manifest.settingKey({ redeals }))).size).toBe(3);
  });

  test('[G11] the only automatic play is a free King in the pyramid', () => {
    const faults = new Faults();
    for (let seed = 1; seed <= (LONG ? 3000 : 300); seed++) {
      const options = { redeals: '2' };
      const rng = createRng(seed);
      let s = engine.create(seed, options);
      const moves: Move[] = [];
      for (let step = 0; step < 100; step++) {
        const ref = fromState(s);
        const kings = available(ref).filter(([place, card]) => place.startsWith('p') && card[0] === 'K').map(([p]) => p);
        const got = engine.safePlay!(s);
        if (got === null ? kings.length > 0 : !kings.includes(got)) faults.add('G11 wrong safe play', () => `${how(seed, options, moves)} got ${got} want ${kings}`);
        const all = legal(ref);
        if (!all.length) break;
        const m = pick(all, ref, rng);
        const a = engine.apply(s, m);
        if (!a.ok) break;
        s = a.state;
        moves.push(m);
      }
    }
    faults.expectNone();
  }, TIMEOUT);

  test('[G12] hints list every legal move exactly once, turning included', () => {
    const faults = new Faults();
    for (let seed = 1; seed <= (LONG ? 100 : 12); seed++) {
      const options = { redeals: ['0', '2', 'unlimited'][seed % 3]! };
      const rng = createRng(seed);
      let s = engine.create(seed, options);
      const moves: Move[] = [];
      for (let step = 0; step < 50; step++) {
        const all = legal(fromState(s));
        if (!all.length || engine.outcome(s)) break;
        if (step % 7 === 0) {
          const named = engine.hints!(s).flatMap((h) => [h.move, ...(h.alike ?? [])]).filter((m): m is string => !!m);
          if ([...named].sort().join() !== engine.legalMoves(s).sort().join()) faults.add('hint list differs from legal moves', () => `${how(seed, options, moves)} hints=${named}`);
        }
        const m = pick(all, fromState(s), rng);
        const a = engine.apply(s, m);
        if (!a.ok) break;
        s = a.state;
        moves.push(m);
      }
    }
    faults.expectNone();
  }, TIMEOUT);
});
