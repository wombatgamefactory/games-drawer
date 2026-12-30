// Independent audit of Klondike (K1 to K16), and of G11 and G13 as they apply to it.
import { describe, expect, test } from 'vitest';
import { createRng } from '../../src/engine/rng';
import { standardDeck } from '../../src/engine/cards';
import type { Move } from '../../src/engine/engine';
import { klondikeEngine as engine } from '../../src/games/klondike/engine/klondike';
import type { KlondikeState } from '../../src/games/klondike/engine/klondike';
import { manifest } from '../../src/games/klondike/manifest';
import { Faults, GAMES, LONG, RANKS, SUITS, TIMEOUT, how, notTestable, rankValue, red, suit, top, walk } from './helpers';
import type { Referee } from './helpers';
import { position, safe } from './positions';

// ---------- the referee ----------

interface Ref {
  draw: number;
  stock: string[];
  waste: string[];
  home: Record<string, number>;
  cols: { down: string[]; up: string[] }[];
}

const clone = (r: Ref): Ref => ({
  draw: r.draw,
  stock: [...r.stock],
  waste: [...r.waste],
  home: { ...r.home },
  cols: r.cols.map((c) => ({ down: [...c.down], up: [...c.up] })),
});

const goesUp = (r: Ref, card: string): boolean => r.home[suit(card)] === rankValue(card) - 1; // K3
const fits = (col: Ref['cols'][number], card: string): boolean => {
  const onto = top(col.up);
  if (!onto) return col.down.length === 0 && card[0] === 'K'; // K6
  return rankValue(onto) === rankValue(card) + 1 && red(onto) !== red(card); // K4
};
const move = (from: string, to: string, n: number): Move => `${from}>${to}${n > 1 ? `:${n}` : ''}`;

function legal(r: Ref): Move[] {
  const out: Move[] = [];
  if (r.stock.length + r.waste.length > 0) out.push('stock');
  const w = top(r.waste);
  if (w) {
    if (goesUp(r, w)) out.push('w>f');
    r.cols.forEach((c, j) => fits(c, w) && out.push(`w>c${j + 1}`));
  }
  r.cols.forEach((from, i) => {
    from.up.forEach((card, p) => {
      const n = from.up.length - p;
      if (n === 1 && goesUp(r, card)) out.push(`c${i + 1}>f`);
      r.cols.forEach((onto, j) => {
        if (i === j || !fits(onto, card)) return;
        if (!top(onto.up) && p === 0 && from.down.length === 0) return; // G8
        out.push(move(`c${i + 1}`, `c${j + 1}`, n));
      });
    });
  });
  for (const s of SUITS) {
    if (!r.home[s]) continue;
    const card = `${RANKS[r.home[s]! - 1]}${s}`;
    r.cols.forEach((c, j) => fits(c, card) && out.push(`f${s}>c${j + 1}`)); // K8
  }
  return out;
}

function apply(r: Ref, m: Move): Ref {
  const n = clone(r);
  if (m === 'stock') {
    if (n.stock.length === 0) {
      n.stock = n.waste.reverse(); // K12
      n.waste = [];
    } else for (let i = 0; i < n.draw && n.stock.length; i++) n.waste.push(n.stock.pop()!); // K10
    return n;
  }
  const [from, rest] = m.split('>') as [string, string];
  const [to, many] = rest.split(':') as [string, string | undefined];
  const count = Number(many ?? 1);
  let cards: string[];
  if (from === 'w') cards = [n.waste.pop()!];
  else if (from[0] === 'f') {
    cards = [`${RANKS[n.home[from[1]!]! - 1]}${from[1]}`];
    n.home[from[1]!]!--;
  } else {
    const col = n.cols[Number(from.slice(1)) - 1]!;
    cards = col.up.splice(col.up.length - count, count);
  }
  if (to === 'f') n.home[suit(cards[0]!)]!++;
  else n.cols[Number(to.slice(1)) - 1]!.up.push(...cards);
  for (const col of n.cols) if (!col.up.length && col.down.length) col.up.push(col.down.pop()!); // K9
  return n;
}

const words = (stock: string[], waste: string[], home: number[], cols: { down: string[]; up: string[] }[]): string =>
  `${stock.join('')}|${waste.join('')}|${home.join(',')}|${cols.map((c) => `${c.down.join('')}:${c.up.join('')}`).join('/')}`;

/** Every card shown by some number of turns, starting with the one showing now. */
function showable(r: Ref): Set<string> {
  const out = new Set<string>();
  const sizes = new Set<number>();
  let s = r;
  for (;;) {
    const w = top(s.waste);
    if (w) out.add(w);
    if (sizes.has(s.waste.length) || s.stock.length + s.waste.length === 0) return out;
    sizes.add(s.waste.length);
    s = apply(s, 'stock');
  }
}

/** K15, by exhaustive search: is there any way on? `null` if too big to settle. */
function wayOn(r: Ref, limit: number): { way: boolean | null; looked: number } {
  const spares = [...showable(r)];
  const count = (s: Ref) => SUITS.reduce((t, x) => t + s.home[x]!, 0);
  const home = count(r);
  const key = (s: Ref) => `${SUITS.map((x) => s.home[x]).join(',')}|${s.cols.map((c) => `${c.down.join('')}:${c.up.join('')}`).sort().join('/')}`;
  const bare: Ref = { ...clone(r), stock: [], waste: [] };
  const seen = new Set([key(bare)]);
  const queue = [bare];
  for (let at = 0; at < queue.length; at++) {
    const s = queue[at]!;
    if (spares.some((c) => goesUp(s, c) || s.cols.some((col) => fits(col, c)))) return { way: true, looked: seen.size };
    for (const m of legal(s)) {
      const next = apply(s, m);
      if (count(next) > home || next.cols.some((c, i) => c.down.length < s.cols[i]!.down.length)) return { way: true, looked: seen.size };
      const k = key(next);
      if (seen.has(k)) continue;
      seen.add(k);
      if (seen.size > limit) return { way: null, looked: seen.size };
      queue.push(next);
    }
  }
  return { way: false, looked: seen.size };
}

function fromState(s: KlondikeState): Ref {
  return { draw: s.draw, stock: [...s.stock], waste: [...s.waste], home: { ...s.home }, cols: s.columns.map((c) => ({ down: [...c.down], up: [...c.up] })) };
}

const COLS = [1, 2, 3, 4, 5, 6, 7];
const UNIVERSE: Move[] = [
  'stock',
  ...['w', 'fS', 'fH', 'fD', 'fC', ...COLS.map((i) => `c${i}`)].flatMap((from) =>
    ['f', ...COLS.map((i) => `c${i}`)].flatMap((to) => [`${from}>${to}`, ...[2, 3, 4, 5].map((n) => `${from}>${to}:${n}`)]),
  ),
];

const referee: Referee<KlondikeState, Ref> = {
  start: (state) => fromState(state),
  legal,
  apply,
  seen: (s) => words(s.stock, s.waste, SUITS.map((x) => s.home[x as 'S']), s.columns),
  mine: (r) => words(r.stock, r.waste, SUITS.map((x) => r.home[x]!), r.cols),
  universe: () => UNIVERSE,
};

/** Mostly sensible play, so that games get a long way, with enough nonsense to reach odd places. */
function pick(moves: Move[], _r: Ref, rng: ReturnType<typeof createRng>): Move {
  const up = moves.filter((m) => m.endsWith('>f'));
  if (up.length && rng.next() < 0.7) return rng.pick(up);
  if (moves.includes('stock') && rng.next() < 0.3) return 'stock';
  const useful = moves.filter((m) => !m.startsWith('f') && m !== 'stock');
  if (useful.length && rng.next() < 0.85) return rng.pick(useful);
  return rng.pick(moves);
}

const allCards = (s: KlondikeState): string[] => engine.piles(s).flatMap((p) => p.cards.map((c) => c.id));
const DECK = [...standardDeck()].sort().join();

// ---------- the checks ----------

describe('Klondike', () => {
  test('[K1][K2][G1][G2][G3] one deck, seven columns dealt row by row, 24 in the stock', () => {
    for (let seed = 1; seed <= 500; seed++) {
      const s = engine.create(seed, { draw: '1' });
      expect(s).toEqual(engine.create(seed, { draw: '1' }));
      expect(allCards(s).sort().join()).toBe(DECK);
      const deck = createRng(seed).shuffle(standardDeck());
      let next = 0;
      const cols = COLS.map(() => [] as string[]);
      for (let row = 0; row < 7; row++) for (let c = row; c < 7; c++) cols[c]!.push(deck[next++]!);
      expect(s.columns.map((c) => [...c.down, ...c.up])).toEqual(cols);
      expect(s.columns.map((c) => c.up.length)).toEqual([1, 1, 1, 1, 1, 1, 1]);
      expect(s.columns.map((c) => c.down.length)).toEqual([0, 1, 2, 3, 4, 5, 6]);
      expect([s.stock.length, s.waste.length, ...Object.values(s.home)]).toEqual([24, 0, 0, 0, 0, 0]);
      expect([...s.stock].sort()).toEqual(deck.slice(28).sort());
    }
  });

  for (const draw of ['1', '3']) {
    test(`[K3][K4][K5][K6][K7][K8][K9][K10][K12][K13][G4][G8] Draw ${draw}: random play agrees with the referee`, () => {
      const faults = new Faults();
      const totals = walk(
        {
          engine,
          referee,
          options: { draw },
          games: GAMES,
          maxSteps: LONG ? 300 : 200,
          pick,
          refusalsEvery: LONG ? 7 : 31,
          each(state, ref, context, step) {
            if (step % 10 === 0 && allCards(state).sort().join() !== DECK) faults.add('cards lost or doubled', context);
            const won = SUITS.every((x) => ref.home[x] === 13);
            if (won !== (engine.outcome(state)?.won ?? false)) faults.add('K13 win', context);
            if (!won && legal(ref).length === 0) faults.add('no legal action', context);
          },
        },
        faults,
      );
      console.log(`Klondike draw ${draw}: ${GAMES} games, ${totals.steps} moves, ${totals.won} won`);
      faults.expectNone();
    }, TIMEOUT);
  }

  test('[K10][K12] Draw 3 with fewer than three left, and the deck comes round in the same order', () => {
    let s = position({ draw: 3, stock: ['5C', '4C', '3C', '2C', 'AC'] });
    const apply1 = (m: Move) => {
      const a = engine.apply(s, m);
      expect(a.ok).toBe(true);
      if (a.ok) s = a.state;
    };
    apply1('stock');
    expect(s.waste).toEqual(['AC', '2C', '3C']);
    apply1('stock');
    expect(s.waste).toEqual(['AC', '2C', '3C', '4C', '5C']);
    expect(s.stock).toEqual([]);
    for (let pass = 0; pass < 20; pass++) {
      apply1('stock');
      expect(s.stock).toEqual(['5C', '4C', '3C', '2C', 'AC']);
      expect(s.waste).toEqual([]);
      apply1('stock');
      apply1('stock');
    }
  });

  test('[K7][K11] only the top turned card may be picked up; Draw 1 is the default', () => {
    const s = position({ draw: 3, waste: ['AC', '2C', 'AD'] });
    expect(engine.grab(s, { pile: 'waste', index: 0 }).ok).toBe(false);
    expect(engine.grab(s, { pile: 'waste', index: 2 }).ok).toBe(true);
    expect(manifest.options.find((o) => o.key === 'draw')!.default).toBe('1');
  });

  test('[K14] Finish is offered only with nothing face down and no spare cards, and it wins', () => {
    const almost = position({
      home: { S: 11, H: 11, D: 11, C: 11 },
      cols: [{ down: [], up: ['KS', 'QH'] }, { down: [], up: ['KH', 'QS'] }, { down: [], up: ['KD', 'QC'] }, { down: [], up: ['KC', 'QD'] }],
    });
    const moves = engine.finish(almost)!;
    expect(moves).toHaveLength(8); // each card is one move
    let s = almost;
    for (const m of moves) {
      const a = engine.apply(s, m);
      expect(a.ok).toBe(true);
      if (a.ok) s = a.state;
    }
    expect(engine.outcome(s)).toEqual({ won: true });
    expect(engine.finish(position({ cols: [{ down: ['KS'], up: ['AH'] }] }))).toBeNull();
    expect(engine.finish(position({ stock: ['AH'] }))).toBeNull();
    expect(engine.finish(position({ waste: ['AH'] }))).toBeNull();
  });

  test('[K16] records are fewest moves and fastest win, no points, a set for each draw', () => {
    expect(manifest.measures.map((m) => [m.key, m.better, m.winsOnly])).toEqual([['moves', 'lower', true], ['seconds', 'lower', true]]);
    expect(manifest.settingKey({ draw: '1' })).not.toBe(manifest.settingKey({ draw: '3' }));
  });

  test('[G12] hints list every legal move exactly once, the stock included', () => {
    const faults = new Faults();
    for (let seed = 1; seed <= (LONG ? 300 : 40); seed++) {
      const rng = createRng(seed);
      let s = engine.create(seed, { draw: seed % 2 ? '1' : '3' });
      const moves: Move[] = [];
      for (let step = 0; step < 40; step++) {
        if (step % 5 === 0 && !engine.outcome(s)) {
          const list = engine.hints!(s);
          const named = list.flatMap((h) => [h.move, ...(h.alike ?? [])]).filter((m): m is string => !!m);
          const want = engine.legalMoves(s);
          if ([...named].sort().join() !== [...want].sort().join()) faults.add('hint list differs from legal moves', () => `${how(seed, { draw: seed % 2 ? '1' : '3' }, moves)} hints=${named} legal=${want}`);
          if (list.some((h) => !h.text)) faults.add('hint with no words', () => how(seed, {}, moves));
        }
        const legalNow = legal(fromState(s));
        if (!legalNow.length) break;
        const m = pick(legalNow, fromState(s), rng);
        const a = engine.apply(s, m);
        if (!a.ok) break;
        s = a.state;
        moves.push(m);
      }
    }
    faults.expectNone();
  }, TIMEOUT);

  test('[K15][G9][G13] "no moves left" agrees with an exhaustive search', () => {
    const faults = new Faults();
    let checked = 0;
    let saidStuck = 0;
    let unsettled = 0;
    const games = LONG ? 6000 : 300;
    for (let seed = 1; seed <= games; seed++) {
      const draw = seed % 2 ? '1' : '3';
      const rng = createRng(seed + 5000);
      let s = engine.create(seed, { draw });
      const moves: Move[] = [];
      const depth = 20 + rng.int(200);
      for (let step = 0; step <= depth; step++) {
        const ref = fromState(s);
        if (step === depth || (step > 30 && step % 40 === 0)) {
          checked++;
          const said = engine.stuck(s);
          if (said) saidStuck++;
          const truth = wayOn(ref, said ? 400_000 : 4000);
          if (said && truth.way === true) faults.add('K15: declared stuck although there is a way on', () => how(seed, { draw }, moves));
          if (said && truth.way === null) unsettled++;
          if (!said && truth.way === false && SUITS.some((x) => ref.home[x] !== 13)) faults.add('K15: not declared stuck, though a search of 4,000 settles it', () => `${how(seed, { draw }, moves)} arrangements=${truth.looked}`);
        }
        const all = legal(ref);
        if (!all.length || engine.outcome(s)) break;
        const m = pick(all, ref, rng);
        const a = engine.apply(s, m);
        if (!a.ok) break;
        s = a.state;
        moves.push(m);
      }
    }
    console.log(`K15: ${checked} positions, ${saidStuck} declared stuck, ${unsettled} of those too big for the referee`);
    expect(saidStuck).toBeGreaterThan(5);
    faults.expectNone();
  }, TIMEOUT);

  test('[K15] endgames with few cards left, where a wrong "stuck" would hurt most', () => {
    const faults = new Faults();
    let checked = 0;
    let saidStuck = 0;
    for (let seed = 1; seed <= (LONG ? 40_000 : 1500); seed++) {
      const ref = endgame(seed);
      const s = position(ref);
      if (SUITS.every((x) => ref.home[x] === 13)) continue;
      checked++;
      const said = engine.stuck(s);
      if (said) saidStuck++;
      const truth = wayOn(ref, said ? 400_000 : 4000);
      if (said && truth.way === true) faults.add('K15: declared stuck although there is a way on', () => `endgame ${seed} ${JSON.stringify(ref)}`);
      if (!said && truth.way === false) faults.add('K15: not declared stuck, though a search of 4,000 settles it', () => `endgame ${seed} ${JSON.stringify(ref)}`);
    }
    console.log(`K15 endgames: ${checked} positions, ${saidStuck} declared stuck`);
    faults.expectNone();
  }, TIMEOUT);

  test('[G13] "right through the deck" comes exactly when every showable card has come up', () => {
    const faults = new Faults();
    let said = 0;
    for (let seed = 1; seed <= (LONG ? 3000 : 300); seed++) {
      const draw = seed % 2 ? '1' : '3';
      let s = engine.create(seed, { draw });
      const rng = createRng(seed + 77);
      // Play a few cards first.
      for (let i = rng.int(30); i > 0; i--) {
        const m = pick(legal(fromState(s)), fromState(s), rng);
        const a = engine.apply(s, m);
        if (a.ok) s = a.state;
      }
      const start = fromState(s);
      const need = showable(start);
      const seen = new Set<string>();
      if (top(start.waste)) seen.add(top(start.waste)!);
      const states = [s];
      for (let turn = 1; turn <= 60; turn++) {
        const a = engine.apply(s, 'stock');
        if (!a.ok) break;
        s = a.state;
        states.push(s);
        const ref = fromState(s);
        const w = top(ref.waste);
        if (w) seen.add(w);
        const playable = !!w && (goesUp(ref, w) || ref.cols.some((c) => fits(c, w)));
        const want = [...need].every((c) => seen.has(c)) && !playable;
        const got = engine.rightThrough!(states);
        if (got) said++;
        if (want !== got) faults.add(`G13 through the deck: expected ${want}, engine says ${got}`, () => `seed ${seed} draw ${draw} turns ${turn} from ${JSON.stringify(start)}`);
      }
    }
    expect(said).toBeGreaterThan(0);
    faults.expectNone();
  }, TIMEOUT);

  test('[G11] automatic plays take exactly the cards the rule calls safe', () => {
    const faults = new Faults();
    for (let seed = 1; seed <= (LONG ? 20_000 : 3000); seed++) {
      const draw = seed % 2 ? 1 : 3;
      const ref = { ...endgame(seed), draw };
      const s = position(ref);
      const ready: string[] = [];
      ref.cols.forEach((c, i) => {
        const card = top(c.up);
        if (card && goesUp(ref, card) && safe(card, ref.home)) ready.push(`c${i + 1}>f`);
      });
      const w = top(ref.waste);
      if (draw === 1 && w && goesUp(ref, w) && safe(w, ref.home)) ready.push('w>f');
      const got = engine.safePlay!(s, 'stock');
      if (got === null ? ready.length > 0 : !ready.includes(got)) faults.add('G11: wrong safe play', () => `endgame ${seed} draw ${draw} ${JSON.stringify(ref)} got ${got} want one of ${ready}`);
    }
    faults.expectNone();
  });

  test('[G11] no automatic play spoils a position that ordinary play could win', () => {
    const faults = new Faults();
    let tried = 0;
    let kept = 0;
    let unsettled = 0;
    for (let seed = 1; seed <= (LONG ? 4000 : 200); seed++) {
      const start: Ref = { ...endgame(seed, 12), draw: seed % 2 ? 1 : 3 };
      if (winnableFrom(start, false, LONG ? 20_000 : 1500) !== true) continue;
      tried++;
      const auto = winnableFrom(start, true, LONG ? 200_000 : 5000);
      if (auto === true) kept++;
      else if (auto === null) unsettled++;
      else faults.add('G11: winnable without automatic plays, lost with them', () => `endgame ${seed} ${JSON.stringify(start)}`);
    }
    console.log(`G11 Klondike: ${tried} winnable endgames, ${kept} still winnable with automatic plays, ${unsettled} too big to settle`);
    expect(tried).toBeGreaterThan(50);
    faults.expectNone();
  }, TIMEOUT);

  notTestable('K7', 'how Draw 3 fans the top three turned cards is drawing, apart from the pile being fanned in the layout');
});

/** A late position: a few cards left, buried in a few columns (tops in proper runs), and some spares. */
function endgame(seed: number, most = 16): Ref {
  const rng = createRng(seed ^ 0x5a5a);
  const home: Record<string, number> = {};
  for (const s of SUITS) home[s] = 13 - rng.int(Math.floor(most / 2));
  const cols = [1, 2, 3, 4, 5, 6, 7].map(() => ({ down: [] as string[], up: [] as string[] }));
  const spares: string[] = [];
  const busy = 1 + rng.int(4);
  const sparePart = rng.next() * 0.5;
  const piles: string[][] = Array.from({ length: busy }, () => []);
  for (const card of rng.shuffle(SUITS.flatMap((s) => RANKS.slice(home[s]).map((r) => `${r}${s}`)))) {
    if (rng.next() < sparePart) spares.push(card);
    else piles[rng.int(busy)]!.push(card);
  }
  piles.forEach((pile, i) => {
    let first = pile.length - 1;
    while (first > 0 && rankValue(pile[first - 1]!) === rankValue(pile[first]!) + 1 && red(pile[first - 1]!) !== red(pile[first]!)) first--;
    cols[i]!.down = pile.slice(0, Math.max(0, first));
    cols[i]!.up = pile.slice(Math.max(0, first));
  });
  const cut = rng.int(spares.length + 1);
  return { draw: 1, stock: spares.slice(0, cut), waste: spares.slice(cut), home, cols };
}

/** G11's automatic plays after `move`, as the engine chooses them. */
function putAway(r: Ref, move: Move): Ref {
  for (;;) {
    const extra = SUITS.every((x) => r.home[x] === 13) ? null : engine.safePlay!(position(r), move);
    if (!extra) return r;
    r = apply(r, extra);
  }
}

/** Can this be won? With `auto`, every player's move is followed by the engine's automatic plays. */
function winnableFrom(start: Ref, auto: boolean, limit: number): boolean | null {
  const key = (r: Ref) => words(r.stock, r.waste, SUITS.map((x) => r.home[x]!), r.cols);
  const seen = new Set([key(start)]);
  // Best first: the most cards home and the fewest face down are looked at soonest.
  const open: Ref[][] = [];
  const score = (r: Ref) => SUITS.reduce((n, x) => n + r.home[x]!, 0) * 2 - r.cols.reduce((n, c) => n + c.down.length, 0) * 3 + 100;
  (open[score(start)] ??= []).push(start);
  for (;;) {
    let best = open.length - 1;
    while (best >= 0 && !open[best]?.length) best--;
    if (best < 0) break;
    const r = open[best]!.pop()!;
    if (SUITS.every((x) => r.home[x] === 13)) return true;
    for (const m of legal(r)) {
      const next = auto ? putAway(apply(r, m), m) : apply(r, m);
      const k = key(next);
      if (seen.has(k)) continue;
      seen.add(k);
      if (seen.size > limit) return null;
      (open[score(next)] ??= []).push(next);
    }
  }
  return false;
}
