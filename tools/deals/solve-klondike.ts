// A Klondike solver that sees every card. Depth first, on a compact copy of the position, answering in the
// engine's own moves. It only has to find wins: what it leaves out can cost a deal, never make a false one,
// because every answer is replayed through the real engine.
//
// Turning the stock changes nothing but which card shows, so it is not a move here: every card that turning
// could bring up is offered directly, and the turns are written out in front of the move that plays it.
import type { KlondikeState } from '../../src/games/klondike/engine/klondike';
import type { Move } from '../../src/engine/engine';
import { RANKS, SUITS } from '../../src/engine/cards';

interface Position {
  home: number[];
  /** How many face-down cards each column still has. They are the first so many of the dealt ones. */
  down: number[];
  up: number[][];
  /** The spare cards in the order they are turned: the waste (bottom first), then the stock (top first). */
  deck: number[];
  turned: number;
}

interface Child {
  order: number;
  /** The engine moves that lead here. */
  moves: Move[];
  next: Position;
}

const number = (card: string): number => SUITS.indexOf(card[1] as (typeof SUITS)[number]) * 13 + RANKS.indexOf(card[0] as (typeof RANKS)[number]);
const rank = (card: number): number => card % 13;
const suit = (card: number): number => (card / 13) | 0;
const red = (card: number): boolean => card >= 13 && card < 39;
const goesOn = (card: number, onto: number): boolean => rank(onto) === rank(card) + 1 && red(card) !== red(onto);

/** How many cards turned over can be reached by turning and going round, with the turns each takes. */
function reachable(turned: number, total: number, draw: number): { turned: number; turns: number }[] {
  const seen = new Set<number>();
  const found: { turned: number; turns: number }[] = [];
  let at = turned;
  for (let turns = 0; !seen.has(at); turns++) {
    seen.add(at);
    if (at > 0) found.push({ turned: at, turns });
    at = at >= total ? 0 : Math.min(total, at + draw);
  }
  return found;
}

function hash(p: Position): number {
  let a = 0;
  let b = 0;
  for (let i = 0; i < 7; i++) {
    // Columns in another order are the same position. The face-down cards are told apart by which deal
    // column they are and how many are left.
    let h = 0x811c9dc5;
    let g = 0x1b873593;
    const down = p.down[i]!;
    if (down > 0) {
      h = Math.imul(h ^ (i * 8 + down + 60), 0x01000193);
      g = Math.imul(g ^ (i * 8 + down + 60), 0x5bd1e995);
    }
    for (const card of p.up[i]!) {
      h = Math.imul(h ^ (card + 1), 0x01000193);
      g = Math.imul(g ^ (card + 1), 0x5bd1e995);
      g ^= g >>> 15;
    }
    a = (a + Math.imul(h ^ (h >>> 16), 0x85ebca6b)) | 0;
    b = (b + Math.imul(g ^ (g >>> 13), 0xc2b2ae35)) | 0;
  }
  // The foundations follow from the cards that are not elsewhere, but not the order of the waste.
  for (const card of p.deck) a = (Math.imul(a ^ (card + 1), 0x01000193) + 0x27d4eb2d) | 0;
  for (const count of p.home) b = Math.imul(b ^ (count + 1), 0x165667b1);
  b = Math.imul(b ^ (p.turned + 1), 0x5bd1e995);
  return (a >>> 0) + (b >>> 11) * 0x100000000;
}

export function solveKlondike(state: KlondikeState, budget: number): Move[] | null {
  const draw = state.draw;
  const dealt = state.columns.map((c) => c.down.map(number));
  const start: Position = {
    home: SUITS.map((x) => state.home[x]),
    down: state.columns.map((c) => c.down.length),
    up: state.columns.map((c) => c.up.map(number)),
    deck: [...state.waste.map(number), ...[...state.stock].reverse().map(number)],
    turned: state.waste.length,
  };
  const copy = (p: Position): Position => ({ home: [...p.home], down: [...p.down], up: [...p.up], deck: p.deck, turned: p.turned });
  const uncover = (p: Position, i: number): void => {
    if (p.up[i]!.length === 0 && p.down[i]! > 0) p.up[i] = [dealt[i]![--p.down[i]!]!];
  };
  const safe = (p: Position, card: number): boolean => {
    const value = rank(card);
    if (value <= 1) return true;
    const red_ = red(card);
    return p.home[red_ ? 0 : 1]! >= value && p.home[red_ ? 3 : 2]! >= value;
  };
  const sendHome = (p: Position, i: number): void => {
    const card = p.up[i]![p.up[i]!.length - 1]!;
    p.up[i] = p.up[i]!.slice(0, -1);
    p.home[suit(card)]!++;
    uncover(p, i);
  };
  /** A card nothing could still need goes up at once, without trying anything else. */
  const forced = (p: Position, moves: Move[]): void => {
    for (let again = true; again; ) {
      again = false;
      for (let i = 0; i < 7; i++) {
        const card = p.up[i]![p.up[i]!.length - 1];
        if (card === undefined || p.home[suit(card)] !== rank(card) || !safe(p, card)) continue;
        sendHome(p, i);
        moves.push(`c${i + 1}>f`);
        again = true;
      }
    }
  };

  function following(p: Position): Child[] {
    const found: Child[] = [];
    let firstEmpty = -1;
    for (let i = 6; i >= 0; i--) if (p.up[i]!.length === 0) firstEmpty = i;
    const fits = (to: number, card: number): boolean => {
      const onto = p.up[to]![p.up[to]!.length - 1];
      return onto === undefined ? to === firstEmpty && rank(card) === 12 : goesOn(card, onto);
    };
    for (let i = 0; i < 7; i++) {
      const up = p.up[i]!;
      const last = up[up.length - 1];
      if (last === undefined) continue;
      if (p.home[suit(last)] === rank(last)) {
        const next = copy(p);
        sendHome(next, i);
        found.push({ order: up.length === 1 && p.down[i]! > 0 ? 0 : 2, moves: [`c${i + 1}>f`], next });
      }
      for (let at = 0; at < up.length; at++) {
        const lead = up[at]!;
        // Part of a run is only worth moving if the card it uncovers can then go up.
        if (at > 0 && p.home[suit(up[at - 1]!)] !== rank(up[at - 1]!)) continue;
        for (let to = 0; to < 7; to++) {
          if (to === i || !fits(to, lead)) continue;
          if (p.up[to]!.length === 0 && at === 0 && p.down[i] === 0) continue;
          const next = copy(p);
          next.up[to] = [...next.up[to]!, ...up.slice(at)];
          next.up[i] = up.slice(0, at);
          uncover(next, i);
          const count = up.length - at;
          found.push({
            // The column with most still hidden first.
            order: at === 0 ? (p.down[i]! > 0 ? 1 - p.down[i]! / 10 : 5) : 4,
            moves: [`c${i + 1}>c${to + 1}${count > 1 ? `:${count}` : ''}`],
            next,
          });
        }
      }
    }
    for (const { turned, turns } of reachable(p.turned, p.deck.length, draw)) {
      const card = p.deck[turned - 1]!;
      const goesUp = p.home[suit(card)] === rank(card);
      const take = (order: number, move: Move, change: (next: Position) => void): void => {
        const next = copy(p);
        next.deck = p.deck.filter((_c, j) => j !== turned - 1);
        next.turned = turned - 1;
        change(next);
        const moves: Move[] = Array.from({ length: turns }, () => 'stock');
        moves.push(move);
        found.push({ order: order + turns / 1000, moves, next });
      };
      if (goesUp) take(safe(p, card) ? 0.5 : 3, 'w>f', (next) => next.home[suit(card)]!++);
      for (let to = 0; to < 7; to++) {
        if (fits(to, card)) take(6, `w>c${to + 1}`, (next) => (next.up[to] = [...next.up[to]!, card]));
      }
    }
    for (let s = 0; s < 4; s++) {
      if (p.home[s]! <= 2) continue;
      const card = s * 13 + p.home[s]! - 1;
      for (let to = 0; to < 7; to++) {
        if (!fits(to, card) || safe(p, card)) continue;
        const next = copy(p);
        next.home[s]!--;
        next.up[to] = [...next.up[to]!, card];
        found.push({ order: 9, moves: [`f${SUITS[s]}>c${to + 1}`], next });
      }
    }
    return found.sort((a, b) => a.order - b.order);
  }

  const finished = (p: Position, line: Move[]): Move[] => {
    // Nothing spare and nothing hidden: every card goes up, lowest first.
    while (p.up.some((up) => up.length > 0)) {
      let best = -1;
      for (let i = 0; i < 7; i++) {
        const card = p.up[i]![p.up[i]!.length - 1];
        if (card === undefined || p.home[suit(card)] !== rank(card)) continue;
        if (best < 0 || rank(card) < rank(p.up[best]![p.up[best]!.length - 1]!)) best = i;
      }
      if (best < 0) throw new Error('a finished position would not finish');
      sendHome(p, best);
      line.push(`c${best + 1}>f`);
    }
    return line;
  };

  const opening: Move[] = [];
  forced(start, opening);
  const seen = new Set<number>([hash(start)]);
  const stack: { children: Child[]; at: number; length: number }[] = [];
  const line: Move[] = [...opening];
  const enter = (p: Position): void => {
    stack.push({ children: following(p), at: 0, length: line.length });
  };
  const done = (p: Position): boolean => p.deck.length === 0 && p.down.every((d) => d === 0);
  if (done(start)) return finished(start, line);
  enter(start);
  while (stack.length > 0) {
    const frame = stack[stack.length - 1]!;
    line.length = frame.length;
    const child = frame.children[frame.at++];
    if (!child) {
      stack.pop();
      continue;
    }
    const moves = [...child.moves];
    forced(child.next, moves);
    const key = hash(child.next);
    if (seen.has(key)) continue;
    seen.add(key);
    if (seen.size > budget) return null;
    for (const move of moves) line.push(move);
    if (done(child.next)) return finished(child.next, line);
    enter(child.next);
  }
  return null;
}
