// Independent audit of Cribbage (C1 to C28): my own scorer and referee beside the engine.
import { describe, expect, test } from 'vitest';
import { createRng, rngFor } from '../../src/engine/rng';
import { standardDeck } from '../../src/engine/cards';
import type { Move } from '../../src/engine/engine';
import { chooseMove } from '../../src/games/cribbage/engine/ai';
import type { Level } from '../../src/games/cribbage/engine/ai';
import { cribbageEngine as engine, skunk } from '../../src/games/cribbage/engine/cribbage';
import type { CribbageState, Seat } from '../../src/games/cribbage/engine/cribbage';
import { countShow, pegScores } from '../../src/games/cribbage/engine/score';
import { viewFor } from '../../src/games/cribbage/engine/view';
import { manifest } from '../../src/games/cribbage/manifest';
import { Faults, GAMES, LONG, TIMEOUT, freeze, how, rankValue, suit, walk } from './helpers';
import type { Referee } from './helpers';

// ---------- my own counting ----------

const value = (card: string): number => Math.min(10, rankValue(card)); // C1

/** C20 to C23, counted from the rules: points for [fifteens, pairs, runs, flush, nobs]. */
export function count(hand: string[], starter: string, crib: boolean): number[] {
  const all = [...hand, starter];
  let fifteens = 0;
  const runs = [0, 0, 0, 0, 0, 0];
  for (let mask = 1; mask < 32; mask++) {
    const set = all.filter((_c, i) => mask & (1 << i));
    if (set.reduce((n, c) => n + value(c), 0) === 15) fifteens += 2;
    const ranks = set.map(rankValue).sort((a, b) => a - b);
    if (ranks.length >= 3 && ranks.every((r, i) => i === 0 || r === ranks[i - 1]! + 1)) runs[ranks.length]!++;
  }
  let pairs = 0;
  all.forEach((a, i) => all.slice(i + 1).forEach((b) => rankValue(a) === rankValue(b) && (pairs += 2)));
  const longest = [5, 4, 3].find((n) => runs[n]! > 0);
  const own = hand.every((c) => suit(c) === suit(hand[0]!));
  const flush = own && suit(starter) === suit(hand[0]!) ? 5 : own && !crib ? 4 : 0;
  const nobs = hand.some((c) => c[0] === 'J' && suit(c) === suit(starter)) ? 1 : 0;
  return [fifteens, pairs, longest ? longest * runs[longest]! : 0, flush, nobs];
}

/** C16, C17: what the last card of a sequence scores. */
export function peg(cards: string[]): number {
  const sum = cards.reduce((n, c) => n + value(c), 0);
  let points = (sum === 15 ? 2 : 0) + (sum === 31 ? 2 : 0);
  let same = 1;
  while (same < cards.length && rankValue(cards[cards.length - 1 - same]!) === rankValue(cards[cards.length - 1]!)) same++;
  points += [0, 0, 2, 6, 12][same]!;
  for (let n = cards.length; n >= 3; n--) {
    const tail = cards.slice(-n).map(rankValue).sort((a, b) => a - b);
    if (tail.every((r, i) => i === 0 || r === tail[i - 1]! + 1)) {
      points += n;
      break;
    }
  }
  return points;
}

// ---------- the referee ----------

const other = (s: Seat): Seat => (s === 'player' ? 'opponent' : 'player');
const SEATS: Seat[] = ['player', 'opponent'];
type Pair<T> = Record<Seat, T>;
interface Ref {
  seed: number;
  phase: string;
  dealer: Seat | null;
  turn: Seat | null;
  hands: Pair<string[]>;
  kept: Pair<string[]>;
  crib: string[];
  deck: string[];
  starter: string | null;
  seq: string[];
  score: Pair<number>;
  handNo: number;
  cutNo: number;
  show: number;
  step: number;
  winner: Seat | null;
}

const copy = (r: Ref): Ref => structuredClone(r);
const sum = (cards: string[]): number => cards.reduce((n, c) => n + value(c), 0);
const fits = (r: Ref, seat: Seat): boolean => r.hands[seat].some((c) => sum(r.seq) + value(c) <= 31);

function score(r: Ref, seat: Seat, points: number): void {
  if (r.winner || points <= 0) return;
  r.score[seat] = Math.min(121, r.score[seat] + points); // C26
  if (r.score[seat] >= 121) {
    r.winner = seat; // C2
    r.phase = 'over';
  }
}

function dealt(r: Ref): void {
  const dealer = r.dealer!;
  r.handNo++;
  const deck = rngFor(r.seed, 'deal', r.handNo).shuffle(standardDeck());
  const hands: Pair<string[]> = { player: [], opponent: [] };
  for (let i = 0; i < 12; i++) hands[i % 2 === 0 ? other(dealer) : dealer].push(deck[i]!); // C6
  hands.player = sorted(hands.player);
  hands.opponent = sorted(hands.opponent);
  Object.assign(r, { hands, deck: deck.slice(12), crib: [], kept: { player: [], opponent: [] }, starter: null, seq: [], phase: 'discard', turn: null });
}

/**
 * How many "next" presses a hand takes, and in what order, is the engine's affair, so the points are
 * pegged as it lists them. Each finished hand is then checked against my own count.
 */
const wrongCounts: string[] = [];
let base = 0;
function checkHand(r: Ref, hand: { owner: Seat; cards: string[]; crib: boolean }): void {
  const want = Math.min(121, base + count(hand.cards, r.starter!, hand.crib).reduce((a, b) => a + b, 0));
  if (r.score[hand.owner] !== want) wrongCounts.push(`seed ${r.seed} hand ${r.handNo}: ${hand.cards} + ${r.starter} crib ${hand.crib}: pegged to ${r.score[hand.owner]}, rules ${want}`);
}
function handToCount(r: Ref, index: number): { owner: Seat; cards: string[]; crib: boolean } {
  const owner = index === 0 ? other(r.dealer!) : r.dealer!;
  return { owner, cards: index === 2 ? r.crib : r.kept[owner], crib: index === 2 }; // C19
}

function legal(r: Ref): Move[] {
  switch (r.phase) {
    case 'start':
      return r.cutNo ? ['cut'] : ['cut', 'deal:player', 'deal:opponent'];
    case 'deal':
      return ['deal'];
    case 'discard':
      return SEATS.filter((s) => r.hands[s].length === 6).flatMap((s) => r.hands[s].flatMap((a, i) => r.hands[s].slice(i + 1).map((b) => `${s}:discard:${a},${b}`)));
    case 'starter':
      return Array.from({ length: 33 }, (_, i) => `lift:${i + 4}`); // C8
    case 'play': {
      const seat = r.turn!;
      const cards = r.hands[seat].filter((c) => sum(r.seq) + value(c) <= 31); // C11
      return cards.length ? cards.map((c) => `${seat}:play:${c}`) : [`${seat}:go`];
    }
    case 'clear':
      return ['clear'];
    case 'show':
      return ['next'];
    default:
      return [];
  }
}

const sorted = (cards: string[]): string[] => [...cards].sort((a, b) => rankValue(a) - rankValue(b) || a.localeCompare(b));

function apply(before: Ref, m: Move, engineStep?: number): Ref {
  const r = copy(before);
  if (m === 'cut') {
    r.cutNo++;
    const [a, b] = rngFor(r.seed, 'cut', r.cutNo).shuffle(standardDeck()) as [string, string];
    if (rankValue(a) !== rankValue(b)) {
      r.dealer = rankValue(a) < rankValue(b) ? 'player' : 'opponent'; // C3, C4
      r.phase = 'deal';
    }
  } else if (m.startsWith('deal')) {
    if (m !== 'deal') r.dealer = m.slice(5) as Seat;
    dealt(r);
  } else if (m.startsWith('lift:')) {
    r.starter = r.deck[Number(m.slice(5))]!; // C8
    r.phase = 'play';
    r.turn = other(r.dealer!); // C10
    if (r.starter[0] === 'J') score(r, r.dealer!, 2); // C9
  } else if (m === 'clear') {
    r.seq = [];
    if (!r.hands.player.length && !r.hands.opponent.length) {
      r.phase = 'show';
      r.show = 0;
      r.step = 0;
    } else r.phase = 'play';
  } else if (m === 'next') {
    const hand = handToCount(r, r.show);
    const items = countShow(hand.cards, r.starter!, hand.crib).items;
    if (r.step === 0) base = r.score[hand.owner];
    if (r.step < items.length) {
      score(r, hand.owner, items[r.step]!.points);
      r.step++;
      if (r.winner) checkHand(r, hand);
      return r;
    }
    checkHand(r, hand);
    if (r.show < 2) {
      r.show++;
      r.step = 0;
    } else {
      r.dealer = other(r.dealer!); // C25
      r.phase = 'deal';
    }
  } else {
    const [seat, verb, list] = m.split(':') as [Seat, string, string?];
    if (verb === 'discard') {
      const cards = list!.split(',');
      r.hands[seat] = r.hands[seat].filter((c) => !cards.includes(c));
      r.kept[seat] = [...r.hands[seat]];
      r.crib.push(...cards); // C7
      if (r.crib.length === 4) {
        r.phase = 'starter';
        r.turn = null;
      }
    } else if (verb === 'go') {
      r.turn = other(seat); // C12
    } else {
      r.hands[seat] = r.hands[seat].filter((c) => c !== list);
      r.seq.push(list!);
      const at31 = sum(r.seq) === 31;
      const over = at31 || (!fits(r, 'player') && !fits(r, 'opponent')); // C14
      score(r, seat, peg(r.seq) + (over && !at31 ? 1 : 0));
      if (!r.winner) {
        const them = other(seat);
        if (over) {
          r.phase = 'clear';
          r.turn = r.hands[them].length ? them : seat; // C15
        } else {
          // C12, C13: they are next, unless they have no cards, or can't go and have already said so.
          r.turn = r.hands[them].length && !(before.seq.length && !fits(r, them) && saidGo.has(them)) ? them : seat;
        }
      }
    }
  }
  if (engineStep === undefined) {
    if (m.endsWith(':go')) saidGo.add(m.split(':')[0] as Seat);
    if (m === 'clear' || m.startsWith('deal')) saidGo.clear();
  }
  return r;
}
/** Who has said "Go" in this sequence. */
const saidGo = new Set<Seat>();

const hand = (cards: string[]): string => sorted(cards).join('');
const referee: Referee<CribbageState, Ref> = {
  start(state, seed) {
    saidGo.clear();
    return {
      seed, phase: state.phase, dealer: null, turn: null, hands: { player: [], opponent: [] }, kept: { player: [], opponent: [] }, crib: [], deck: [],
      starter: null, seq: [], score: { player: 0, opponent: 0 }, handNo: 0, cutNo: 0, show: 0, step: 0, winner: null,
    };
  },
  legal,
  apply: (r, m) => apply(r, m),
  seen: (s) =>
    [s.phase, s.dealer, s.phase === 'play' ? s.turn : '-', hand(s.hands.player), hand(s.hands.opponent), hand(s.crib), s.starter, s.seq.map((p) => p.card).join(''), s.total, s.score.player, s.score.opponent, s.winner].join('|'),
  mine: (r) =>
    [r.phase, r.dealer, r.phase === 'play' ? r.turn : '-', hand(r.hands.player), hand(r.hands.opponent), hand(r.crib), r.starter, r.seq.join(''), sum(r.seq), r.score.player, r.score.opponent, r.winner].join('|'),
  universe(r) {
    const out: Move[] = ['cut', 'deal', 'clear', 'next', 'lift:3', 'lift:4', 'lift:36', 'lift:37', 'player:go', 'opponent:go'];
    for (const s of SEATS) {
      for (const c of [...r.hands.player, ...r.hands.opponent]) out.push(`${s}:play:${c}`);
      const h = r.hands[s];
      if (h.length === 4) out.push(`${s}:discard:${h[0]},${h[1]}`);
      if (h.length === 6) out.push(`${s}:discard:${h[0]},${h[0]}`, `${s}:discard:${h[0]}`, `${s}:discard:${h[0]},${h[1]},${h[2]}`);
    }
    // deal:<seat> is only an opening; lift is only at the cut.
    return out.filter((m) => !(r.phase === 'starter' && m.startsWith('lift:') && Number(m.slice(5)) >= 4 && Number(m.slice(5)) <= 36));
  },
};

function pick(moves: Move[], _r: Ref, rng: ReturnType<typeof createRng>): Move {
  return rng.pick(moves);
}

// ---------- hand-built positions ----------

export function position(part: Partial<CribbageState>): CribbageState {
  const base = engine.create(1, {});
  return { ...base, phase: 'play', dealer: 'opponent', turn: 'player', handNo: 1, ...part };
}
export function play(s: CribbageState, m: Move): CribbageState {
  const a = engine.apply(s, m);
  if (!a.ok) throw new Error(`${m} refused: ${a.reason}`);
  return a.state;
}

/** The nine pegging examples of the rules: Charles (the player) leads, Jean deals. */
const PEGGING: [string, string, string, number, number][] = [
  ['Q1', 'KS KH 2D 2C', 'KS 6C KH go 2D 2C 8H 7D 9S', 3, 6],
  ['Q2', '9S 6H TD TC', '9S 6C 6H 5H go 4S TD 7D TC', 3, 6],
  ['Q3', '4S 3H KD QC', '4S 2D 3H 5C KD 6S QC 9H', 3, 6],
  ['Q4', '7S 7H JC KD', '7S 7D 7H 7C go 2H JC QS KD', 10, 15],
  ['Q5', 'TS 5H 9D AC', 'TS 6D 9D 3H AC KS 5H 8C', 3, 1],
  ['Q6', '4H 6D 2S 3C', '4H 5C 6D AS 2S 9D 3C KH', 6, 1],
  ['Q7', '8S QH 3D 3S', '8S 7C QH 3H 3D JD 3S 3C', 4, 5],
  ['Q8', 'AS AH 2D 3C', 'AS KS AH KH 2D go 3C QD JC', 1, 1],
  ['Q9', '8S 7H 5H TS', '8S 7C 7H 6D 5H 5C TS 4S', 2, 6],
];
const JEAN: Record<string, string> = {
  Q1: '9S 8H 7D 6C', Q2: '7D 6C 5H 4S', Q3: '2D 5C 6S 9H', Q4: '7D 7C QS 2H', Q5: 'KS 6D 8C 3H', Q6: '5C AS 9D KH', Q7: '7C JD 3H 3C', Q8: 'KS KH QD JC', Q9: '7C 6D 5C 4S',
};

/** The show examples of the rules. */
const SHOW: [string, string, string, boolean, number[], number][] = [
  ['H1', '5S 5H 5D JC', '5C', false, [16, 12, 0, 0, 1], 29],
  ['H2', '3S 3H 4D 4C', '5S', false, [4, 4, 12, 0, 0], 20],
  ['H3', '7S 8H 8D 9C', '9S', false, [4, 4, 12, 0, 0], 20],
  ['H4', '2H 4H 6H 8H', 'KS', false, [0, 0, 0, 4, 0], 4],
  ['H5', 'AH 3H 8H QH', '6H', false, [2, 0, 0, 5, 0], 7],
  ['H6', '2C 4C 6C 8C', 'KD', true, [0, 0, 0, 0, 0], 0],
  ['H7', '2C 4C 6C 8C', 'KC', true, [0, 0, 0, 5, 0], 5],
  ['H8', '2S 4H 6D 8C', 'QS', false, [0, 0, 0, 0, 0], 0],
  ['H9', 'JH 4S 5D 6C', 'QH', false, [6, 0, 3, 0, 1], 10],
  ['H10', '4S 6D 9C QH', 'JD', false, [2, 0, 0, 0, 0], 2],
  ['H11', '5S TH JD QC', 'KS', false, [8, 0, 4, 0, 0], 12],
  ['H12', 'JS QS QH KD', 'QC', false, [0, 6, 9, 0, 0], 15],
  ['H13', 'AS 2H 3D 4C', '5S', false, [2, 0, 5, 0, 0], 7],
  ['H14', '6S 7H 7D 8C', '2S', false, [8, 2, 6, 0, 0], 16],
  ['H15', 'JD 5S 5H TC', '5D', false, [14, 6, 0, 0, 1], 21],
];

describe('Cribbage', () => {
  test('[C1][C19][C20][C21][C22][C23] the fifteen show examples, by the engine and by the audit', () => {
    const wrong: string[] = [];
    for (const [name, four, starter, crib, parts, want] of SHOW) {
      const got = countShow(four.split(' '), starter, crib);
      const mine = count(four.split(' '), starter, crib);
      if (got.total !== want || [got.fifteens, got.pairs, got.runs, got.flush, got.nobs].join() !== parts.join()) wrong.push(`${name}: engine ${got.total}, rules ${want}`);
      if (mine.join() !== parts.join()) wrong.push(`${name}: audit referee ${mine}`);
    }
    expect(wrong).toEqual([]);
  });

  test('[C20][C21][C22][C23] many random hands counted both ways', () => {
    const faults = new Faults();
    const rng = createRng(99);
    for (let i = 0; i < (LONG ? 1_000_000 : 50_000); i++) {
      const cards = rng.shuffle(standardDeck()).slice(0, 5);
      // Now and then force one suit, which chance seldom gives.
      const deal = i % 20 === 0 ? rng.shuffle(standardDeck().filter((c) => c[1] === 'H')).slice(0, 4).concat(cards.find((c) => c[1] === 'S') ?? '2S') : cards;
      const four = deal.slice(0, 4);
      const starter = deal[4]!;
      for (const crib of [false, true]) {
        const got = countShow(four, starter, crib);
        const want = count(four, starter, crib);
        if ([got.fifteens, got.pairs, got.runs, got.flush, got.nobs].join() !== want.join() || got.total !== want.reduce((a, b) => a + b)) {
          faults.add('show count differs', () => `${four} + ${starter} crib ${crib}: engine ${got.total}, rules ${want}`);
        }
        if (got.items.reduce((n, x) => n + x.points, 0) !== got.total) faults.add('items do not add up', () => `${four} + ${starter}`);
      }
    }
    faults.expectNone();
  }, TIMEOUT);

  test('[C16][C17][C18] pegging points for random sequences', () => {
    const faults = new Faults();
    const rng = createRng(7);
    for (let i = 0; i < (LONG ? 500_000 : 50_000); i++) {
      const seq: string[] = [];
      // Small ranks and repeats, so that runs and pairs royal turn up.
      const deck = rng.shuffle(standardDeck()).filter((c) => i % 2 || rankValue(c) <= 7);
      for (const card of deck) {
        if (sum(seq) + value(card) > 31) break;
        seq.push(card);
        const got = pegScores(seq.map(rankValue)).reduce((n, x) => n + x.points, 0);
        if (got !== peg(seq)) faults.add('pegging differs', () => `${seq}: engine ${got}, rules ${peg(seq)}`);
      }
    }
    faults.expectNone();
    expect(peg(['TS', 'QS'])).toBe(0);
    expect(pegScores([10, 12])).toEqual([]); // C18: pairs go by rank
  }, TIMEOUT);

  test('[C10]-[C18] the nine pegging examples of the rules, played through the engine', () => {
    const wrong: string[] = [];
    for (const [name, charles, line, a, b] of PEGGING) {
      let s = position({ hands: { player: charles.split(' '), opponent: JEAN[name]!.split(' ') }, starter: '2S', deck: [] });
      for (const word of line.split(' ')) {
        if (s.phase === 'clear') s = play(s, 'clear');
        const who = s.turn;
        const owner = word === 'go' ? who : s.hands.player.includes(word) && !(s.hands.opponent.includes(word) && who === 'opponent') ? 'player' : 'opponent';
        if (word !== 'go' && owner !== who) wrong.push(`${name}: ${word} played out of turn (engine wants ${who})`);
        s = play(s, word === 'go' ? `${who}:go` : `${who}:play:${word}`);
      }
      if (s.score.player !== a || s.score.opponent !== b) wrong.push(`${name}: engine ${s.score.player}/${s.score.opponent}, rules ${a}/${b}`);
    }
    expect(wrong).toEqual([]);
  });

  test(`[C1]-[C15][C19][C24]-[C26][G3][G4] ${GAMES} games of random play agree with the referee`, () => {
    const faults = new Faults();
    let skunks = 0;
    let hands = 0;
    const phases = new Map<string, number>();
    wrongCounts.length = 0;
    const totals = walk(
      {
        engine,
        referee,
        options: { level: 'medium', count: 'off' },
        games: GAMES,
        maxSteps: 6000,
        pick,
        refusalsEvery: LONG ? 5 : 13,
        each(state, ref, context) {
          phases.set(state.phase, (phases.get(state.phase) ?? 0) + 1);
          if (state.phase !== 'over' && !engine.legalMoves(state).length) faults.add('no legal action', context);
          if (state.score.player > 121 || state.score.opponent > 121) faults.add('C26 score above 121', context);
          if (state.phase === 'discard' || state.phase === 'starter' || state.phase === 'play') {
            const all = [...state.deck, ...state.hands.player, ...state.hands.opponent, ...state.crib, ...state.laid.player, ...state.laid.opponent];
            if (all.length !== 52 || new Set(all).size !== 52) faults.add('cards lost or doubled', context);
          }
          if (ref.winner) {
            const max = Math.max(state.score.player, state.score.opponent);
            if (max !== 121 || state.phase !== 'over') faults.add('C2/C26 game not ended at 121', context);
          }
        },
        end(state) {
          hands += state.handNo;
          if (state.winner && skunk(Math.min(state.score.player, state.score.opponent)) !== 'none') skunks++;
        },
      },
      faults,
    );
    console.log(`Cribbage: ${GAMES} games, ${totals.steps} moves, ${hands} hands, ${totals.finished} finished, ${skunks} skunks`);
    faults.expectNone();
    expect(wrongCounts.slice(0, 5)).toEqual([]);
    expect(totals.finished).toBe(GAMES);
  }, TIMEOUT);

  test('[C3][C4] the lower rank deals first, and equal ranks cut again', () => {
    let ties = 0;
    for (let seed = 1; seed <= 3000; seed++) {
      let s = play(engine.create(seed, {}), 'cut');
      let cuts = 1;
      while (s.phase === 'start') {
        expect(rankValue(s.cuts!.player)).toBe(rankValue(s.cuts!.opponent));
        ties++;
        s = play(s, 'cut');
        cuts++;
        expect(cuts).toBeLessThan(20);
      }
      expect(s.dealer).toBe(rankValue(s.cuts!.player) < rankValue(s.cuts!.opponent) ? 'player' : 'opponent');
    }
    expect(ties).toBeGreaterThan(50);
  });

  test('[C8][C9] the cut lifts 4 to 36 cards, and a Jack turned up is two to the dealer', () => {
    const deck = standardDeck().filter((c) => c !== 'JH');
    deck.splice(10, 0, 'JH');
    const s = position({ phase: 'starter', dealer: 'player', turn: 'opponent', deck: deck.slice(0, 40), score: { player: 0, opponent: 0 } });
    expect(engine.apply(s, 'lift:3').ok).toBe(false);
    expect(engine.apply(s, 'lift:37').ok).toBe(false);
    const after = play(s, 'lift:10');
    expect(after.starter).toBe('JH');
    expect(after.score).toEqual({ player: 2, opponent: 0 });
    expect(after.turn).toBe('opponent');
    const winning = play({ ...s, score: { player: 119, opponent: 120 } }, 'lift:10');
    expect([winning.phase, winning.winner, winning.score.player]).toEqual(['over', 'player', 121]);
    expect(engine.legalMoves(winning)).toEqual([]);
  });

  test('[C12][C13][C14][C15] go, a lone run of cards, the last card, and who leads next', () => {
    // The opponent must say go; the player lays two more, then has the point.
    let s = position({ hands: { player: ['2S', 'AS', 'KD'], opponent: ['KH', 'QH'] }, seq: [{ by: 'player', card: 'TS' }, { by: 'opponent', card: 'TH' }], total: 20 });
    s = play(s, 'player:play:2S'); // 22
    expect(s.turn).toBe('opponent');
    expect(engine.legalMoves(s)).toEqual(['opponent:go']);
    s = play(s, 'opponent:go');
    s = play(s, 'player:play:AS'); // 23
    expect([s.phase, s.score.player, s.turn]).toEqual(['clear', 1, 'opponent']);
    s = play(s, 'clear');
    expect([s.total, s.turn]).toEqual([0, 'opponent']);
    // The leader has no cards: the other leads.
    let t = position({ turn: 'opponent', hands: { player: ['9S'], opponent: ['KH'] }, seq: [{ by: 'player', card: 'TS' }, { by: 'opponent', card: 'TH' }, { by: 'player', card: 'TD' }], total: 30 });
    t = { ...t, turn: 'player', hands: { player: ['AS', '9D'], opponent: [] } };
    t = play(t, 'player:play:AS');
    expect([t.total, t.score.player]).toEqual([31, 2]);
    expect(t.turn).toBe('player');
    // Exactly 31 scores two, with no go or last-card point.
    const u = play(position({ hands: { player: ['AS'], opponent: [] }, seq: [{ by: 'player', card: 'TS' }, { by: 'opponent', card: 'TH' }, { by: 'player', card: 'TD' }], total: 30 }), 'player:play:AS');
    expect(u.score.player).toBe(2);
  });

  test('[C2][C26] 120 points: pegging, go and last card all end the game at once', () => {
    const at = (part: Partial<CribbageState>) => position({ score: { player: 120, opponent: 120 }, starter: '2C', ...part });
    const go = play(at({ hands: { player: ['KS'], opponent: ['QS', 'QD'] }, seq: [{ by: 'player', card: 'TS' }, { by: 'opponent', card: 'TH' }], total: 20 }), 'player:play:KS');
    expect([go.phase, go.winner, go.score.player]).toEqual(['over', 'player', 121]);
    const pair = play(at({ score: { player: 120, opponent: 0 }, hands: { player: ['5S', '2D'], opponent: ['QS'] }, seq: [{ by: 'opponent', card: '5H' }], total: 5 }), 'player:play:5S');
    expect([pair.winner, pair.score.player]).toEqual(['player', 121]);
    const last = play(at({ hands: { player: ['2S'], opponent: [] } }), 'player:play:2S');
    expect([last.winner, last.score.player]).toEqual(['player', 121]);
  });

  test('[C19][C25][C26] the show: non-dealer first, and no later hand is counted once 121 is reached', () => {
    const base = position({
      phase: 'clear',
      dealer: 'player',
      hands: { player: [], opponent: [] },
      kept: { player: ['5S', '5H', '5D', 'JC'], opponent: ['AS', '2H', '3D', '4C'] },
      crib: ['KS', 'KH', 'KD', 'KC'],
      starter: '5C',
      score: { player: 100, opponent: 119 },
    });
    let s = play(base, 'clear');
    expect(s.phase).toBe('show');
    while (s.phase === 'show') s = play(s, 'next');
    expect([s.phase, s.winner, s.score.player, s.score.opponent]).toEqual(['over', 'opponent', 100, 121]);
    let t = play({ ...base, score: { player: 0, opponent: 0 } }, 'clear');
    const order: string[] = [];
    while (t.phase === 'show') {
      t = play(t, 'next');
      for (const e of t.events) order.push(`${e.by}`);
    }
    expect(order.join(' ')).toMatch(/^(opponent )+(player ?)+$/);
    expect(t.score).toEqual({ player: 29 + count(['KS', 'KH', 'KD', 'KC'], '5C', true).reduce((a, b) => a + b), opponent: count(['AS', '2H', '3D', '4C'], '5C', false).reduce((a, b) => a + b) });
    expect([t.phase, t.dealer]).toEqual(['deal', 'opponent']);
  });

  test('[C23] a Jack turned up never counts as his nob', () => {
    expect(countShow(['4S', '6D', '9C', 'QH'], 'JD', false).nobs).toBe(0);
    expect(countShow(['4S', '6D', '9C', 'QD'], 'JD', true).nobs).toBe(0);
  });

  test('[C24] a guess at the count changes no score', () => {
    const s = position({ phase: 'show', dealer: 'opponent', hands: { player: [], opponent: [] }, kept: { player: ['5S', '5H', '5D', 'JC'], opponent: ['AS', '2H', '3D', '4C'] }, starter: '5C', show: { index: 0, step: 0, guess: null } });
    const g = play(s, 'guess:3');
    expect(g.score).toEqual(s.score);
    let t = g;
    while (t.show?.index === 0) t = play(t, 'next');
    expect(t.score.player).toBe(29);
    expect(t.best).toBe(g.best);
  });

  test('[C27] skunk at 90 or fewer, double skunk at 60 or fewer', () => {
    expect([91, 90, 61, 60, 0].map(skunk)).toEqual(['none', 'skunk', 'skunk', 'double', 'double']);
  });

  test("[C28] the player's best hand or crib is kept, and there are no game-rule options", () => {
    const s = position({ phase: 'clear', dealer: 'player', hands: { player: [], opponent: [] }, kept: { player: ['5S', '5H', '5D', 'JC'], opponent: ['AS', '2H', '3D', '4C'] }, crib: ['KS', 'KH', 'KD', 'KC'], starter: '5C' });
    let t = play(s, 'clear');
    while (t.phase === 'show') t = play(t, 'next');
    expect(t.best).toBe(29);
    expect(manifest.options.map((o) => o.key)).toEqual(['level', 'count']);
  });

  for (const level of ['easy', 'medium', 'hard'] as Level[]) {
    test(`[C7][C11] ${level}: the computer's choices are legal, and do not change when the hidden cards do`, () => {
      const faults = new Faults();
      let choices = 0;
      const games = LONG ? (level === 'hard' ? 60 : 300) : level === 'hard' ? 2 : 12;
      for (let seed = 1; seed <= games; seed++) {
        const rng = createRng(seed + 900);
        let s = freeze(engine.create(seed, { level }));
        const moves: Move[] = [];
        while (!engine.outcome(s) && moves.length < 6000) {
          const seat: Seat | null =
            s.phase === 'discard' ? (s.discards.player.length ? 'opponent' : 'player') : s.phase === 'starter' ? (s.dealer === 'player' ? 'opponent' : 'player') : s.phase === 'play' ? s.turn : null;
          let m: Move;
          if (seat) {
            const them = other(seat);
            const choose = (state: CribbageState) => chooseMove(viewFor(state, seat), level, rngFor(seed, 'audit', moves.length));
            m = choose(s);
            choices++;
            // Swap what the seat can't see: their cards and discards, the pack and the seed.
            const hidden = rng.shuffle([...s.deck, ...s.hands[them], ...s.discards[them]]);
            const held = s.hands[them].length;
            const thrown = s.discards[them].length;
            const swapped: CribbageState = {
              ...s,
              seed: s.seed + 12345,
              hands: { ...s.hands, [them]: hidden.slice(0, held) },
              kept: { ...s.kept, [them]: hidden.slice(0, held) },
              discards: { ...s.discards, [them]: hidden.slice(held, held + thrown) },
              crib: [...s.discards[seat], ...hidden.slice(held, held + thrown)],
              deck: hidden.slice(held + thrown),
            };
            if (JSON.stringify(viewFor(swapped, seat)) !== JSON.stringify(viewFor(s, seat))) faults.add('the view shows hidden cards', () => how(seed, { level }, moves));
            if (choose(swapped) !== m) faults.add('E: choice changed with the hidden cards', () => `${how(seed, { level }, moves)} ${m} became ${choose(swapped)}`);
          } else m = engine.legalMoves(s)[0]!;
          const a = engine.apply(s, m);
          if (!a.ok) {
            faults.add('computer chose a refused move', () => `${how(seed, { level }, moves)} then ${m}: ${a.reason}`);
            break;
          }
          s = freeze(a.state);
          moves.push(m);
        }
      }
      console.log(`Cribbage ${level}: ${games} games, ${choices} choices checked`);
      faults.expectNone();
    }, TIMEOUT);
  }
});
