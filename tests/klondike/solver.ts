// A full Klondike search with every card known, for tests only. It says whether a position can still be
// won by any legal play at all, so it can check the automatic safe plays (G11) and the stuck rule (K15).
//
// 'win' and 'lose' are certain; 'unknown' means it gave up after `budget` positions. Turning the stock
// changes nothing but which card shows, so it is not a move here: every card that turning could bring
// up is offered directly, with the stock left as playing it would leave it.
import { RANKS, SUITS } from '../../src/engine/cards';
import type { KlondikeState } from '../../src/games/klondike/engine/klondike';

export type Verdict = 'win' | 'lose' | 'unknown';

export interface SolveOptions {
  /** Positions to look at before giving up. */
  budget?: number;
  /** Cards may come back down from the top piles (K8). Default true. */
  takeBack?: boolean;
  /**
   * Put safe cards away without trying anything else. Much faster, but it assumes what the G11 tests
   * set out to check, so those tests leave it off.
   */
  forced?: boolean;
}

interface Position {
  home: number[];
  down: number[][];
  up: number[][];
  /** The spare cards in the order they are turned: the waste (bottom first), then the stock (top first). */
  deck: number[];
  /** How many of `deck` are on the waste. */
  turned: number;
}

const number = (card: string): number => SUITS.indexOf(card[1] as (typeof SUITS)[number]) * 13 + RANKS.indexOf(card[0] as (typeof RANKS)[number]);
const rank = (card: number): number => card % 13;
const suit = (card: number): number => (card / 13) | 0;
const red = (card: number): boolean => card >= 13 && card < 39;
const goesOn = (card: number, onto: number): boolean => rank(onto) === rank(card) + 1 && red(card) !== red(onto);

function read(s: KlondikeState): Position {
  return {
    home: SUITS.map((x) => s.home[x]),
    down: s.columns.map((c) => c.down.map(number)),
    up: s.columns.map((c) => c.up.map(number)),
    deck: [...s.waste.map(number), ...[...s.stock].reverse().map(number)],
    turned: s.waste.length,
  };
}

/** Which counts of turned cards can be reached by turning and going round. */
function reachable(turned: number, total: number, draw: number): number[] {
  const seen = new Set<number>();
  let at = turned;
  while (!seen.has(at)) {
    seen.add(at);
    at = at >= total ? 0 : Math.min(total, at + draw);
  }
  seen.delete(0);
  return [...seen];
}

const key = (p: Position): string => {
  const columns = p.up.map((up, i) => String.fromCharCode(...p.down[i]!.map((c) => 100 + c), 60, ...up.map((c) => 100 + c))).sort();
  return `${p.home.join(',')}|${columns.join('|')}|${String.fromCharCode(...p.deck.map((c) => 100 + c))}|${p.turned}`;
};

const safe = (p: Position, card: number): boolean => {
  const value = rank(card);
  if (value <= 1) return true;
  const [one, other] = red(card) ? [0, 3] : [1, 2];
  return p.home[one]! >= value && p.home[other]! >= value;
};

function uncover(p: Position, i: number): void {
  if (p.up[i]!.length === 0 && p.down[i]!.length > 0) p.up[i] = [p.down[i]!.pop()!];
}

const copy = (p: Position): Position => ({
  home: [...p.home],
  down: p.down.map((c) => [...c]),
  up: p.up.map((c) => [...c]),
  deck: p.deck,
  turned: p.turned,
});

/** Every position one move away, the likeliest first. */
function following(p: Position, draw: number, takeBack: boolean): Position[] {
  const found: { order: number; next: Position }[] = [];
  const add = (order: number, change: (next: Position) => void): void => {
    const next = copy(p);
    change(next);
    found.push({ order, next });
  };
  const fits = (to: number, card: number): boolean => {
    const onto = p.up[to]![p.up[to]!.length - 1];
    return onto === undefined ? p.down[to]!.length === 0 && rank(card) === 12 : goesOn(card, onto);
  };
  const firstEmpty = p.up.findIndex((up, i) => up.length === 0 && p.down[i]!.length === 0);
  /** All empty columns are alike. */
  const open = (to: number): boolean => p.up[to]!.length > 0 || to === firstEmpty;

  for (let i = 0; i < 7; i++) {
    const up = p.up[i]!;
    const last = up[up.length - 1];
    if (last === undefined) continue;
    if (p.home[suit(last)] === rank(last)) {
      add(up.length === 1 && p.down[i]!.length > 0 ? 0 : 2, (n) => {
        n.up[i]!.pop();
        n.home[suit(last)]!++;
        uncover(n, i);
      });
    }
    for (let at = 0; at < up.length; at++) {
      const lead = up[at]!;
      for (let to = 0; to < 7; to++) {
        if (to === i || !open(to) || !fits(to, lead)) continue;
        if (p.up[to]!.length === 0 && at === 0 && p.down[i]!.length === 0) continue;
        add(at === 0 ? (p.down[i]!.length > 0 ? 1 : 5) : p.home[suit(up[at - 1]!)] === rank(up[at - 1]!) ? 4 : 8, (n) => {
          n.up[to]!.push(...n.up[i]!.splice(at));
          uncover(n, i);
        });
      }
    }
  }
  for (const turned of reachable(p.turned, p.deck.length, draw)) {
    const card = p.deck[turned - 1]!;
    const take = (n: Position): void => {
      n.deck = p.deck.filter((_c, j) => j !== turned - 1);
      n.turned = turned - 1;
    };
    if (p.home[suit(card)] === rank(card)) {
      add(3, (n) => {
        take(n);
        n.home[suit(card)]!++;
      });
    }
    for (let to = 0; to < 7; to++) {
      if (!open(to) || !fits(to, card)) continue;
      add(6, (n) => {
        take(n);
        n.up[to]!.push(card);
      });
    }
  }
  if (takeBack) {
    for (let s = 0; s < 4; s++) {
      if (p.home[s] === 0) continue;
      const card = s * 13 + p.home[s]! - 1;
      for (let to = 0; to < 7; to++) {
        if (!open(to) || !fits(to, card)) continue;
        add(9, (n) => {
          n.home[s]!--;
          n.up[to]!.push(card);
        });
      }
    }
  }
  return found.sort((a, b) => a.order - b.order).map((f) => f.next);
}

export function solve(state: KlondikeState, options: SolveOptions = {}): Verdict {
  const { budget = 400_000, takeBack = true, forced = false } = options;
  const draw = state.draw;
  const seen = new Set<string>();
  const stack: Position[] = [read(state)];
  while (stack.length > 0) {
    const p = stack.pop()!;
    if (forced) {
      for (let again = true; again; ) {
        again = false;
        for (let i = 0; i < 7; i++) {
          const card = p.up[i]![p.up[i]!.length - 1];
          if (card === undefined || p.home[suit(card)] !== rank(card) || !safe(p, card)) continue;
          p.up[i]!.pop();
          p.home[suit(card)]!++;
          uncover(p, i);
          again = true;
        }
      }
    }
    // Every card face up in the columns and none to turn over: the rest is certain.
    if (p.deck.length === 0 && p.down.every((d) => d.length === 0)) return 'win';
    const here = key(p);
    if (seen.has(here)) continue;
    seen.add(here);
    if (seen.size > budget) return 'unknown';
    const next = following(p, draw, takeBack);
    for (let i = next.length - 1; i >= 0; i--) stack.push(next[i]!);
  }
  return 'lose';
}
