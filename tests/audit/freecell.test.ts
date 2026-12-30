// Independent audit of FreeCell (F1 to F14), and of G11 as it applies to it.
import { describe, expect, test } from 'vitest';
import { createRng } from '../../src/engine/rng';
import { standardDeck } from '../../src/engine/cards';
import type { Move } from '../../src/engine/engine';
import { freecellEngine as engine } from '../../src/games/freecell/engine/freecell';
import type { FreeCellState } from '../../src/games/freecell/engine/freecell';
import { manifest } from '../../src/games/freecell/manifest';
import { safe } from './positions';
import { Faults, GAMES, LONG, RANKS, SUITS, TIMEOUT, how, rankValue, red, suit, top, walk } from './helpers';
import type { Referee } from './helpers';

interface Ref {
  cells: (string | null)[];
  home: Record<string, number>;
  cols: string[][];
}
const clone = (r: Ref): Ref => ({ cells: [...r.cells], home: { ...r.home }, cols: r.cols.map((c) => [...c]) });
const on = (card: string, onto: string): boolean => rankValue(onto) === rankValue(card) + 1 && red(onto) !== red(card); // F5
const isRun = (cards: string[]): boolean => cards.every((c, i) => i === 0 || on(c, cards[i - 1]!));
const goesUp = (r: Ref, card: string): boolean => r.home[suit(card)] === rankValue(card) - 1; // F4
/** F9 */
const limit = (r: Ref, to: number): number => (r.cells.filter((c) => !c).length + 1) * 2 ** r.cols.filter((c, i) => i !== to && !c.length).length;

function legal(r: Ref): Move[] {
  const out: Move[] = [];
  r.cols.forEach((col, i) => {
    col.forEach((card, p) => {
      const run = col.slice(p);
      if (!isRun(run)) return;
      if (run.length === 1) {
        if (goesUp(r, card)) out.push(`c${i + 1}>f`);
        r.cells.forEach((c, k) => !c && out.push(`c${i + 1}>cell${k + 1}`));
      }
      r.cols.forEach((onto, j) => {
        if (i === j || (onto.length && !on(card, top(onto)!))) return;
        if (!onto.length && p === 0) return; // G8
        if (run.length > limit(r, j)) return;
        out.push(`c${i + 1}>c${j + 1}${run.length > 1 ? `:${run.length}` : ''}`);
      });
    });
  });
  r.cells.forEach((card, k) => {
    if (!card) return;
    if (goesUp(r, card)) out.push(`cell${k + 1}>f`);
    r.cols.forEach((onto, j) => (!onto.length || on(card, top(onto)!)) && out.push(`cell${k + 1}>c${j + 1}`));
  });
  return out;
}

function apply(r: Ref, m: Move): Ref {
  const n = clone(r);
  const [from, rest] = m.split('>') as [string, string];
  const [to, many] = rest.split(':') as [string, string | undefined];
  let cards: string[];
  if (from.startsWith('cell')) {
    cards = [n.cells[Number(from.slice(4)) - 1]!];
    n.cells[Number(from.slice(4)) - 1] = null;
  } else cards = n.cols[Number(from.slice(1)) - 1]!.splice(-Number(many ?? 1));
  if (to === 'f') n.home[suit(cards[0]!)]!++;
  else if (to.startsWith('cell')) n.cells[Number(to.slice(4)) - 1] = cards[0]!;
  else n.cols[Number(to.slice(1)) - 1]!.push(...cards);
  return n;
}

const won = (r: Ref): boolean => SUITS.every((s) => r.home[s] === 13);
/** F12 */
const certain = (r: Ref): boolean => r.cols.every((c) => c.every((card, i) => i === 0 || rankValue(card) <= rankValue(c[i - 1]!)));
const fromState = (s: FreeCellState): Ref => clone({ cells: s.cells, home: s.home, cols: s.columns });
const words = (cells: (string | null)[], home: number[], cols: string[][]): string => `${cells.join(',')}|${home.join(',')}|${cols.map((c) => c.join('')).join('/')}`;

const PLACES = ['cell1', 'cell2', 'cell3', 'cell4', 'c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8'];
const UNIVERSE: Move[] = PLACES.flatMap((a) => ['f', 'fS', ...PLACES].flatMap((b) => [`${a}>${b}`, ...[2, 3, 4, 5, 6, 7].map((n) => `${a}>${b}:${n}`)]));

const referee: Referee<FreeCellState, Ref> = {
  start: (s) => fromState(s),
  legal,
  apply,
  seen: (s) => words(s.cells, SUITS.map((x) => s.home[x as 'S']), s.columns),
  mine: (r) => words(r.cells, SUITS.map((x) => r.home[x]!), r.cols),
  universe: () => UNIVERSE,
};

function pick(moves: Move[], _r: Ref, rng: ReturnType<typeof createRng>): Move {
  const up = moves.filter((m) => m.endsWith('>f'));
  if (up.length && rng.next() < 0.8) return rng.pick(up);
  const columns = moves.filter((m) => !m.includes('>cell'));
  if (columns.length && rng.next() < 0.6) return rng.pick(columns);
  return rng.pick(moves);
}

const position = (part: Partial<Ref>): FreeCellState => ({
  cells: [0, 1, 2, 3].map((i) => part.cells?.[i] ?? null),
  home: { S: 0, H: 0, D: 0, C: 0, ...part.home },
  columns: Array.from({ length: 8 }, (_, i) => [...(part.cols?.[i] ?? [])]),
});
const cards = (s: FreeCellState): string => engine.piles(s).flatMap((p) => p.cards.map((c) => c.id)).sort().join();
const DECK = [...standardDeck()].sort().join();

/** A late position with a few cards left, anywhere. */
function endgame(seed: number, most = 16): Ref {
  const rng = createRng(seed ^ 0x3c3c);
  const home: Record<string, number> = {};
  for (const s of SUITS) home[s] = 13 - rng.int(Math.floor(most / 2));
  const r: Ref = { cells: [null, null, null, null], home, cols: [[], [], [], [], [], [], [], []] };
  const busy = 2 + rng.int(4);
  for (const card of rng.shuffle(SUITS.flatMap((s) => RANKS.slice(home[s]).map((x) => `${x}${s}`)))) {
    const cell = r.cells.indexOf(null);
    if (cell >= 0 && rng.next() < 0.15) r.cells[cell] = card;
    else r.cols[rng.int(busy)]!.push(card);
  }
  return r;
}

/** Is it winnable? With `auto`, each player move is followed by the engine's automatic plays. */
function winnable(start: FreeCellState, auto: boolean, budget = 30_000): boolean | null {
  const seen = new Set([JSON.stringify(start)]);
  // Best first: the most cards home are looked at soonest.
  const open: FreeCellState[][] = [];
  const score = (s: FreeCellState) => SUITS.reduce((n, x) => n + s.home[x as 'S'], 0) * 3 + s.cells.filter((c) => !c).length;
  (open[score(start)] ??= []).push(start);
  for (;;) {
    let best = open.length - 1;
    while (best >= 0 && !open[best]?.length) best--;
    if (best < 0) break;
    const s = open[best]!.pop()!;
    if (engine.outcome(s)) return true;
    for (const m of legal(fromState(s))) {
      const a = engine.apply(s, m);
      if (!a.ok) continue;
      let next = a.state;
      while (auto && !engine.outcome(next)) {
        const extra = engine.safePlay!(next, m);
        if (!extra) break;
        const b = engine.apply(next, extra);
        if (!b.ok) break;
        next = b.state;
      }
      const key = JSON.stringify(next);
      if (seen.has(key)) continue;
      seen.add(key);
      if (seen.size > budget) return null;
      (open[score(next)] ??= []).push(next);
    }
  }
  return false;
}

describe('FreeCell', () => {
  test('[F1][F2][G1][G2][G3] eight face-up columns dealt across, four empty cells, no stock', () => {
    for (let seed = 1; seed <= 500; seed++) {
      const s = engine.create(seed, {});
      expect(s).toEqual(engine.create(seed, {}));
      const deck = createRng(seed).shuffle(standardDeck());
      expect(s.columns).toEqual(Array.from({ length: 8 }, (_, i) => deck.filter((_c, k) => k % 8 === i)));
      expect(s.columns.map((c) => c.length)).toEqual([7, 7, 7, 7, 6, 6, 6, 6]);
      expect(s.cells).toEqual([null, null, null, null]);
      expect(cards(s)).toBe(DECK);
      expect(engine.piles(s).every((p) => p.cards.every((c) => c.faceUp))).toBe(true);
    }
  });

  test('[F3][F4][F5][F6][F7][F8][F9][F10][F11][F13][G4][G8] random play agrees with the referee', () => {
    const faults = new Faults();
    let longest = 0;
    let stuckSeen = 0;
    const totals = walk(
      {
        engine,
        referee,
        options: {},
        games: GAMES,
        maxSteps: LONG ? 300 : 200,
        pick,
        refusalsEvery: LONG ? 13 : 61,
        each(state, ref, context, step, moves) {
          if (step % 10 === 0 && cards(state) !== DECK) faults.add('cards lost or doubled', context);
          if (won(ref) !== (engine.outcome(state)?.won ?? false)) faults.add('F11 win', context);
          const want = !won(ref) && legal(ref).length === 0;
          if (want) stuckSeen++;
          if (engine.stuck(state) !== want) faults.add(`F13 stuck: engine ${!want}, rule ${want}`, context);
          if ((engine.finish(state) !== null) !== (certain(ref) && !won(ref))) faults.add('F12 Finish offered at the wrong time', context);
          longest = Math.max(longest, Number(/:(\d+)$/.exec(moves[moves.length - 1] ?? '')?.[1] ?? 1));
        },
      },
      faults,
    );
    console.log(`FreeCell: ${GAMES} games, ${totals.steps} moves, longest run moved ${longest}, ${stuckSeen} stuck positions`);
    expect(stuckSeen).toBeGreaterThan(0);
    faults.expectNone();
  }, TIMEOUT);

  test('[F9][F6][G8] the run limit, onto a card and into an empty column, by the table in the rule', () => {
    const run = ['KS', 'QH', 'JS', 'TH', '9S', '8H', '7S', '6H', '5S', '4H', '3S', '2H', 'AS'];
    const faults = new Faults();
    for (let emptyCells = 0; emptyCells <= 4; emptyCells++) {
      for (let emptyColumns = 0; emptyColumns <= 3; emptyColumns++) {
        for (let n = 1; n <= 12; n++) {
          for (const intoEmpty of [false, true]) {
            const moving = run.slice(13 - n);
            const lead = moving[0]!;
            const host = run[13 - n - 1]!.replace('S', 'C').replace('H', 'D');
            const cols: string[][] = [['KD', ...moving], intoEmpty ? [] : [host]];
            const empties = emptyColumns + (intoEmpty ? 1 : 0);
            while (cols.length < 8 - (empties - (intoEmpty ? 1 : 0))) cols.push(['9D']);
            const cells = [0, 1, 2, 3].map((i) => (i < emptyCells ? null : '9C'));
            const s = position({ cells, cols });
            const want = n <= (emptyCells + 1) * 2 ** emptyColumns;
            const got = engine.apply(s, `c1>c2${n > 1 ? `:${n}` : ''}`);
            if (got.ok !== want) faults.add(`F9 run of ${lead}: engine ${got.ok}, rule ${want}`, () => `cells empty ${emptyCells}, other empty columns ${emptyColumns}, run ${n}, into empty ${intoEmpty}`);
          }
        }
      }
    }
    faults.expectNone();
    const whole = position({ cols: [['KS', 'QH'], []] });
    expect(engine.apply(whole, 'c1>c2:2').ok).toBe(false); // G8
    expect(engine.apply(position({ cells: ['KS'] }), 'cell1>cell2').ok).toBe(false); // G8
  });

  test('[F8] cards at home stay there', () => {
    const s = position({ home: { S: 3 }, cols: [['4H']] });
    expect(engine.legalMoves(s).filter((m) => m.startsWith('f'))).toEqual([]);
    expect(engine.apply(s, 'fS>c1').ok).toBe(false);
    expect(engine.grab(s, { pile: 'fS', index: 2 }).ok).toBe(false);
  });

  test('[F12] Finish plays every card home, one move each, and only when certainly won', () => {
    let offered = 0;
    for (let seed = 1; seed <= 4000; seed++) {
      const ref = endgame(seed);
      const s = position(ref);
      const moves = engine.finish(s);
      expect(moves !== null).toBe(certain(ref) && !won(ref));
      if (!moves) continue;
      offered++;
      expect(moves).toHaveLength(52 - SUITS.reduce((n, x) => n + ref.home[x]!, 0));
      let r = ref;
      for (const m of moves) {
        expect(legal(r)).toContain(m);
        r = apply(r, m);
      }
      expect(won(r)).toBe(true);
    }
    expect(offered).toBeGreaterThan(20);
  });

  test('[F14] no points: fewest moves and fastest win, one setting', () => {
    expect(manifest.options).toEqual([]);
    expect(manifest.measures.map((m) => [m.key, m.better, m.winsOnly])).toEqual([['moves', 'lower', true], ['seconds', 'lower', true]]);
  });

  test('[G11] automatic plays take exactly the safe cards', () => {
    const faults = new Faults();
    for (let seed = 1; seed <= (LONG ? 30_000 : 4000); seed++) {
      const ref = endgame(seed);
      const ready = [
        ...ref.cols.map((c, i) => [`c${i + 1}>f`, top(c)] as const),
        ...ref.cells.map((c, i) => [`cell${i + 1}>f`, c ?? undefined] as const),
      ].filter(([, card]) => card && goesUp(ref, card) && safe(card, ref.home)).map(([m]) => m as string);
      const got = engine.safePlay!(position(ref));
      if (got === null ? ready.length > 0 : !ready.includes(got)) faults.add('G11 wrong safe play', () => `endgame ${seed} ${JSON.stringify(ref)} got ${got} want ${ready}`);
    }
    faults.expectNone();
  });

  test('[G11] no automatic play spoils a position that ordinary play could win', () => {
    const faults = new Faults();
    let tried = 0;
    let kept = 0;
    let unsettled = 0;
    for (let seed = 1; seed <= (LONG ? 5000 : 200); seed++) {
      const s = position(endgame(seed, 10));
      if (winnable(s, false, LONG ? 20_000 : 1500) !== true) continue;
      tried++;
      const auto = winnable(s, true, LONG ? 100_000 : 5000);
      if (auto === true) kept++;
      if (auto === null) unsettled++;
      if (auto === false) faults.add('G11: winnable without automatic plays, lost with them', () => `endgame ${seed} ${JSON.stringify(fromState(s))}`);
    }
    console.log(`G11 FreeCell: ${tried} winnable endgames, ${kept} still winnable with automatic plays, ${unsettled} too big to settle`);
    expect(tried).toBeGreaterThan(50);
    faults.expectNone();
  }, TIMEOUT);

  test('[G12] hints list every legal move exactly once', () => {
    const faults = new Faults();
    for (let seed = 1; seed <= (LONG ? 100 : 12); seed++) {
      const rng = createRng(seed);
      let s = engine.create(seed, {});
      const moves: Move[] = [];
      for (let step = 0; step < 30; step++) {
        const all = legal(fromState(s));
        if (!all.length) break;
        if (step % 6 === 0) {
          const named = engine.hints!(s).flatMap((h) => [h.move, ...(h.alike ?? [])]).filter((m): m is string => !!m);
          if ([...named].sort().join() !== engine.legalMoves(s).sort().join()) faults.add('hint list differs from legal moves', () => `${how(seed, {}, moves)} hints=${named}`);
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
