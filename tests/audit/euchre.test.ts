// Independent audit of Euchre (E1 to E26).
import { describe, expect, test } from 'vitest';
import { createRng, rngFor } from '../../src/engine/rng';
import type { Move } from '../../src/engine/engine';
import { chooseMove, levelFor } from '../../src/games/euchre/engine/ai';
import type { Level } from '../../src/games/euchre/engine/ai';
import { euchreDeck } from '../../src/games/euchre/engine/cards';
import { euchreEngine as engine } from '../../src/games/euchre/engine/euchre';
import type { EuchreState, Seat } from '../../src/games/euchre/engine/euchre';
import { viewFor } from '../../src/games/euchre/engine/view';
import { manifest } from '../../src/games/euchre/manifest';
import { Faults, GAMES, LONG, TIMEOUT, freeze, how, suit, walk } from './helpers';
import type { Referee } from './helpers';

// ---------- the referee ----------

const NAMES = ['south', 'west', 'north', 'east'];
const PAIR: Record<string, string> = { S: 'C', C: 'S', H: 'D', D: 'H' };
/** E4 */
const suitIn = (card: string, trumps: string): string => (card[0] === 'J' && suit(card) === PAIR[trumps] ? trumps : suit(card));
/** E2, E3: higher wins; 0 if neither trump nor the suit led. */
function power(card: string, trumps: string, led: string): number {
  const plain = '9TJQKA'.indexOf(card[0]!) + 1;
  if (card === `J${trumps}`) return 200;
  if (card === `J${PAIR[trumps]}`) return 199;
  if (suit(card) === trumps) return 100 + plain;
  return suit(card) === led ? plain : 0;
}
interface Play {
  seat: number;
  card: string;
}
const winner = (trick: Play[], trumps: string): number => {
  const led = suitIn(trick[0]!.card, trumps);
  return [...trick].sort((a, b) => power(b.card, trumps, led) - power(a.card, trumps, led))[0]!.seat;
};

interface Ref {
  seed: number;
  handNo: number;
  dealer: number;
  phase: string;
  turn: number;
  hands: string[][];
  upcard: string;
  trumps: string | null;
  maker: number | null;
  alone: boolean;
  trick: Play[];
  played: number;
  tricks: number[];
  score: number[];
}

const out = (r: Ref): number | null => (r.alone && r.maker !== null ? (r.maker + 2) % 4 : null);
const after = (r: Ref, seat: number): number => {
  const next = (seat + 1) % 4;
  return next === out(r) ? (next + 1) % 4 : next;
};

/** E7 and E8 */
function dealt(seed: number, handNo: number, dealer: number): { hands: string[][]; upcard: string; rest: string[] } {
  const deck = rngFor(seed, 'deal', handNo).shuffle(euchreDeck());
  const hands: string[][] = [[], [], [], []];
  let at = 0;
  [3, 2, 3, 2, 2, 3, 2, 3].forEach((n, i) => {
    hands[(dealer + 1 + i) % 4]!.push(...deck.slice(at, at + n));
    at += n;
  });
  return { hands, upcard: deck[20]!, rest: deck.slice(21) };
}

function legal(r: Ref): Move[] {
  const me = NAMES[r.turn]!;
  switch (r.phase) {
    case 'bid1':
      return [`${me}:pass`, ...(r.turn === (r.dealer + 2) % 4 ? [] : [`${me}:order`]), `${me}:alone`]; // E9, E10
    case 'bid2':
      return [`${me}:pass`, ...['S', 'H', 'C', 'D'].filter((s) => s !== suit(r.upcard)).flatMap((s) => [`${me}:call:${s}`, `${me}:call:${s}:alone`])]; // E14
    case 'discard':
      return r.hands[r.turn]!.map((c) => `${me}:discard:${c}`); // E12
    case 'play': {
      const hand = r.hands[r.turn]!;
      const led = r.trick[0] && suitIn(r.trick[0].card, r.trumps!);
      const follow = led ? hand.filter((c) => suitIn(c, r.trumps!) === led) : [];
      return (follow.length ? follow : hand).map((c) => `${me}:${c}`); // E20
    }
    case 'trickDone':
      return ['clear'];
    case 'handDone':
      return ['next'];
    default:
      return [];
  }
}

function lead(r: Ref): void {
  r.phase = 'play';
  r.turn = ((r.alone ? r.maker! : r.dealer) + 1) % 4; // E18, E19
}

function apply(before: Ref, m: Move): Ref {
  const r = structuredClone(before);
  if (m === 'clear') {
    const w = winner(r.trick, r.trumps!); // E21
    r.tricks[w % 2]!++;
    r.trick = [];
    r.played++;
    r.turn = w;
    r.phase = 'play';
    if (r.played === 5) {
      const makers = r.maker! % 2;
      const took = r.tricks[makers]!;
      if (took < 3) r.score[1 - makers]! += 2; // E22
      else r.score[makers]! += took === 5 ? (r.alone ? 4 : 2) : 1;
      r.phase = 'handDone';
      r.turn = -1;
    }
    return r;
  }
  if (m === 'next') {
    if (r.score.some((x) => x >= 10)) {
      r.phase = 'over'; // E23
      return r;
    }
    r.handNo++;
    r.dealer = (r.dealer + 1) % 4; // E6
    const d = dealt(r.seed, r.handNo, r.dealer);
    Object.assign(r, { hands: d.hands, upcard: d.upcard, trumps: null, maker: null, alone: false, trick: [], played: 0, tricks: [0, 0], phase: 'bid1', turn: (r.dealer + 1) % 4 });
    return r;
  }
  const [, word, a, b] = m.split(':') as [string, string, string?, string?];
  if (r.phase === 'bid1' || r.phase === 'bid2') {
    if (word === 'pass') {
      if (r.turn !== r.dealer) r.turn = (r.turn + 1) % 4;
      else if (r.phase === 'bid1') {
        r.phase = 'bid2';
        r.turn = (r.turn + 1) % 4;
      } else {
        r.phase = 'handDone'; // E15
        r.turn = -1;
      }
      return r;
    }
    r.maker = r.turn;
    if (r.phase === 'bid1') {
      r.trumps = suit(r.upcard);
      r.alone = word === 'alone';
      if (out(r) === r.dealer) lead(r); // E13
      else {
        r.hands[r.dealer]!.push(r.upcard); // E11
        r.phase = 'discard';
        r.turn = r.dealer;
      }
    } else {
      r.trumps = a!;
      r.alone = b === 'alone';
      lead(r);
    }
    return r;
  }
  if (word === 'discard') {
    r.hands[r.turn] = r.hands[r.turn]!.filter((c) => c !== a);
    lead(r);
    return r;
  }
  r.hands[r.turn] = r.hands[r.turn]!.filter((c) => c !== word);
  r.trick.push({ seat: r.turn, card: word });
  if (r.trick.length === (r.alone ? 3 : 4)) {
    r.phase = 'trickDone';
    r.turn = winner(r.trick, r.trumps!);
  } else r.turn = after(r, r.turn);
  return r;
}

const hands = (h: string[][]): string => h.map((x) => [...x].sort().join('')).join('/');
const trickWords = (t: Play[]): string => t.map((p) => p.seat + p.card).join('');
const referee: Referee<EuchreState, Ref> = {
  start: (s, seed) => ({ seed, handNo: 0, dealer: s.dealer, phase: 'bid1', turn: (s.dealer + 1) % 4, ...dealt(seed, 0, s.dealer), trumps: null, maker: null, alone: false, trick: [], played: 0, tricks: [0, 0], score: [0, 0] }),
  legal,
  apply,
  seen: (s) => [s.phase, s.dealer, s.phase === 'handDone' || s.phase === 'over' ? '-' : s.turn, hands(s.hands), s.upcard, s.trumps, s.maker, s.alone, trickWords(s.trick), s.tricks, s.score].join('|'),
  mine: (r) => [r.phase, r.dealer, r.phase === 'handDone' || r.phase === 'over' ? '-' : r.turn, hands(r.hands), r.upcard, r.trumps, r.maker, r.alone, trickWords(r.trick), r.tricks, r.score].join('|'),
  universe() {
    const moves: Move[] = ['clear', 'next'];
    for (const name of NAMES) {
      moves.push(`${name}:pass`, `${name}:order`, `${name}:alone`, `${name}:order:S`);
      for (const s of ['S', 'H', 'C', 'D']) moves.push(`${name}:call:${s}`, `${name}:call:${s}:alone`);
      for (const c of euchreDeck()) moves.push(`${name}:${c}`, `${name}:discard:${c}`);
    }
    return moves;
  },
};

function pick(moves: Move[], _r: Ref, rng: ReturnType<typeof createRng>): Move {
  const pass = moves.find((m) => m.endsWith(':pass'));
  if (pass && rng.next() < 0.65) return pass;
  return rng.pick(moves);
}

// ---------- hand-built positions ----------

const base = engine.create(1, {});
function position(part: Partial<EuchreState>): EuchreState {
  return { ...base, phase: 'play', dealer: 3, turn: 0, leader: 0, hands: [[], [], [], []], trumps: 'H', maker: 0, alone: false, trick: [], done: [], tricks: [0, 0], score: [0, 0], bids: [], discard: null, ...part };
}
function play(s: EuchreState, m: Move): EuchreState {
  const a = engine.apply(s, m);
  if (!a.ok) throw new Error(`${m} refused: ${a.reason}`);
  return a.state;
}

const DECK = [...euchreDeck()].sort().join();

describe('Euchre', () => {
  test('[E1][G2] 24 cards, nine to Ace, no Joker', () => {
    const want = ['S', 'H', 'D', 'C'].flatMap((s) => ['9', 'T', 'J', 'Q', 'K', 'A'].map((r) => r + s));
    expect(DECK).toBe(want.sort().join());
  });

  test('[E5][E7][E8][G1][G3] a random first dealer, packets of 3-2-3-2 then 2-3-2-3, one card turned up', () => {
    const dealers = [0, 0, 0, 0];
    for (let seed = 1; seed <= 2000; seed++) {
      const s = engine.create(seed, {});
      expect(s).toEqual(engine.create(seed, {}));
      dealers[s.dealer]!++;
      const d = dealt(seed, 0, s.dealer);
      expect(s.hands).toEqual(d.hands);
      expect([s.upcard, ...s.kitty]).toEqual([d.upcard, ...d.rest]);
      expect(s.kitty).toHaveLength(3);
      expect(s.hands.map((h) => h.length)).toEqual([5, 5, 5, 5]);
      expect([...s.hands.flat(), s.upcard, ...s.kitty].sort().join()).toBe(DECK);
      expect([s.phase, s.turn]).toEqual(['bid1', (s.dealer + 1) % 4]);
    }
    for (const n of dealers) expect(n).toBeGreaterThan(400);
  });

  test(`[E6][E9]-[E24][G4] ${GAMES} games of random play agree with the referee`, () => {
    const faults = new Faults();
    const counts: Record<string, number> = { thrown: 0, lone: 0, dealersPartner: 0, march: 0, loneMarch: 0, euchred: 0, hands: 0 };
    const totals = walk(
      {
        engine,
        referee,
        options: { level: 'medium' },
        games: GAMES,
        maxSteps: 4000,
        pick,
        refusalsEvery: LONG ? 7 : 29,
        each(state, ref, context) {
          if (state.phase !== 'over' && !engine.legalMoves(state).length) faults.add('no legal action', context);
          const done = state.done.flatMap((t) => t.plays);
          const all = [...state.hands.flat(), ...state.trick.map((p) => p.card), ...done.map((p) => p.card), ...state.kitty, ...(state.discard ? [state.discard] : [])];
          const picked = state.phase !== 'bid1' && state.bids.some((b) => b.round === 1 && b.kind !== 'pass') && !(state.alone && (state.maker! + 2) % 4 === state.dealer);
          if (!picked) all.push(state.upcard);
          if (all.sort().join() !== DECK) faults.add('cards lost or doubled', context);
          if (state.phase === 'handDone') {
            counts.hands!++;
            const last = state.last!;
            if (last.kind === 'thrown') counts.thrown!++;
            else {
              if (state.tricks[0] + state.tricks[1] !== 5) faults.add('E24 not five tricks', context);
              if (last.alone) counts.lone!++;
              if (last.alone && (last.maker + 2) % 4 === state.dealer) counts.dealersPartner!++;
              if (last.makerTricks === 5) counts[last.alone ? 'loneMarch' : 'march']!++;
              if (last.makerTricks < 3) counts.euchred!++;
            }
          }
          if (state.phase === 'over' && !ref.score.some((x) => x >= 10)) faults.add('E23 over too soon', context);
        },
      },
      faults,
    );
    console.log(`Euchre: ${GAMES} games, ${totals.steps} moves, ${JSON.stringify(counts)}`);
    faults.expectNone();
    expect(totals.finished).toBe(GAMES);
    for (const key of Object.keys(counts)) expect(counts[key]).toBeGreaterThan(0);
  }, TIMEOUT);

  test('[E2][E3][E20][E21] worked trick examples T1 to T7', () => {
    const TRICKS: [string, string, string, number][] = [
      ['T1', 'H', 'AH JD 9H KH', 1], ['T2', 'H', 'JD AD JH QH', 2], ['T3', 'S', 'AC JC 9S KC', 1], ['T4', 'D', 'KH JH AH 9D', 1],
      ['T5', 'C', 'AS JS 9C TS', 1], ['T6', 'S', 'AD JC JS AS', 2], ['T7', 'H', 'AD KD JD 9H', 2],
    ];
    const wrong: string[] = [];
    for (const [name, trumps, line, want] of TRICKS) {
      let s = position({ trumps: trumps as 'S', hands: line.split(' ').map((c) => [c]) });
      line.split(' ').forEach((c, seat) => (s = play(s, `${NAMES[seat]}:${c}`)));
      const next = play(s, 'clear');
      if (next.done[0]!.winner !== want) wrong.push(`${name}: engine seat ${next.done[0]!.winner}, rules ${want}`);
    }
    expect(wrong).toEqual([]);
  });

  test('[E4][E20] follow-suit examples L1 to L4', () => {
    const TESTS: [string, string, string, string, string][] = [
      ['L1', 'H', 'JD', 'AD 9H KS', '9H'], ['L2', 'H', 'KD', 'JD AS 9C', 'JD AS 9C'], ['L3', 'H', 'KD', 'JD 9D 9C', '9D'], ['L4', 'C', '9C', 'JS AS AH', 'JS'],
    ];
    for (const [, trumps, led, hand, want] of TESTS) {
      const s = position({ trumps: trumps as 'S', turn: 1, trick: [{ seat: 0, card: led }], hands: [[], hand.split(' '), [], []] });
      expect(engine.legalMoves(s)).toEqual(want.split(' ').map((c) => `west:${c}`));
      for (const c of hand.split(' ')) expect(engine.apply(s, `west:${c}`).ok).toBe(want.includes(c));
    }
  });

  test('[E2][E4] the left bower in every role, with each suit as trumps', () => {
    for (const trumps of ['S', 'H', 'C', 'D'] as const) {
      const left = `J${PAIR[trumps]}`;
      const printed = PAIR[trumps]!;
      const side = ['S', 'H', 'C', 'D'].find((s) => s !== trumps && s !== printed)!;
      // Led: it leads trumps, so a trump must follow, and a card of its printed suit need not.
      let s = position({ trumps, hands: [[left], [`9${trumps}`, `A${printed}`], [`A${trumps}`, `A${side}`], [`A${printed}`, `K${side}`]] });
      s = play(s, `south:${left}`);
      expect(engine.legalMoves(s)).toEqual([`west:9${trumps}`]);
      s = play(s, `west:9${trumps}`);
      s = play(s, `north:A${trumps}`);
      expect(engine.legalMoves(s).sort()).toEqual([`east:A${printed}`, `east:K${side}`].sort()); // void in trumps: anything
      // It beats the trump Ace and loses to the right bower.
      s = play(s, `east:K${side}`);
      expect(play(s, 'clear').done[0]!.winner).toBe(0);
      let bowers = position({ trumps, hands: [[left], [`J${trumps}`], [`A${trumps}`], [`K${trumps}`]] });
      for (const [seat, c] of [left, `J${trumps}`, `A${trumps}`, `K${trumps}`].entries()) bowers = play(bowers, `${NAMES[seat]}:${c}`);
      expect(play(bowers, 'clear').done[0]!.winner).toBe(1);
      // Its printed suit led: it does not follow while another card of that suit is held.
      const f = position({ trumps, turn: 1, trick: [{ seat: 0, card: `A${printed}` }], hands: [[], [left, `9${printed}`], [], []] });
      expect(engine.legalMoves(f)).toEqual([`west:9${printed}`]);
      // Trumps led: it must follow, being the only trump.
      const g = position({ trumps, turn: 1, trick: [{ seat: 0, card: `A${trumps}` }], hands: [[], [left, `9${printed}`], [], []] });
      expect(engine.legalMoves(g)).toEqual([`west:${left}`]);
      // Played to a side-suit trick by a void hand, it wins as a trump.
      let t = position({ trumps, hands: [[`A${side}`], [left], [`K${side}`], [`Q${side}`]] });
      for (const [seat, c] of [`A${side}`, left, `K${side}`, `Q${side}`].entries()) t = play(t, `${NAMES[seat]}:${c}`);
      expect(play(t, 'clear').done[0]!.winner).toBe(1);
      // The dealer may throw it away.
      const d = position({ phase: 'discard', turn: 3, hands: [[], [], [], [left, '9S', '9H', '9C', '9D', 'AS']], trumps });
      expect(engine.legalMoves(d)).toContain(`east:discard:${left}`);
    }
  });

  test("[E10][E11][E13][E16][E19] the dealer's partner may only go alone; no pick-up, and left of the maker leads", () => {
    for (let dealer = 0; dealer < 4; dealer++) {
      const partner = (dealer + 2) % 4;
      const d = dealt(5, 0, dealer);
      let s = position({ phase: 'bid1', dealer: dealer as Seat, turn: ((dealer + 1) % 4) as Seat, hands: d.hands, upcard: d.upcard, trumps: null, maker: null });
      s = play(s, `${NAMES[(dealer + 1) % 4]}:pass`);
      expect(engine.legalMoves(s)).toEqual([`${NAMES[partner]}:pass`, `${NAMES[partner]}:alone`]);
      expect(engine.apply(s, `${NAMES[partner]}:order`).ok).toBe(false);
      s = play(s, `${NAMES[partner]}:alone`);
      expect([s.phase, s.trumps, s.alone, s.discard]).toEqual(['play', d.upcard[1], true, null]);
      expect(s.turn).toBe((partner + 1) % 4);
      expect(s.hands).toEqual(d.hands);
      // The dealer never gets a turn.
      let guard = 0;
      while (s.phase !== 'handDone') {
        expect(s.phase === 'trickDone' || s.turn !== dealer).toBe(true);
        s = play(s, engine.legalMoves(s)[0]!);
        expect(++guard).toBeLessThan(30);
      }
      expect(s.hands[dealer]).toEqual(d.hands[dealer]);
    }
  });

  test('[E14][E15][E6] a thrown-in hand scores nothing and the deal passes on', () => {
    let s = engine.create(11, {});
    const dealer = s.dealer;
    for (let i = 0; i < 8; i++) s = play(s, engine.legalMoves(s)[0]!.replace(/:.*/, ':pass'));
    expect([s.phase, s.score, s.trumps]).toEqual(['handDone', [0, 0], null]);
    s = play(s, 'next');
    expect([s.phase, s.dealer, s.turn, s.score]).toEqual(['bid1', (dealer + 1) % 4, (dealer + 2) % 4, [0, 0]]);
  });

  test('[E17] once trumps are made, nobody else may bid, defending alone included', () => {
    let s = engine.create(12, {});
    const bidder = engine.legalMoves(s)[0]!.split(':')[0]!;
    s = play(s, `${bidder}:order`);
    expect(s.phase).toBe('discard');
    for (const name of NAMES) for (const word of ['alone', 'order', 'pass']) expect(engine.apply(s, `${name}:${word}`).ok).toBe(false);
  });

  test('[E23] ten or more wins', () => {
    const s = position({ phase: 'handDone', score: [10, 9], last: { kind: 'thrown', dealer: 3 } });
    const over = play(s, 'next');
    expect([over.phase, engine.outcome(over)]).toEqual(['over', { won: true }]);
    expect(play(position({ phase: 'handDone', score: [9, 9], last: { kind: 'thrown', dealer: 3 } }), 'next').phase).toBe('bid1');
    expect(engine.outcome(play(position({ phase: 'handDone', score: [8, 11], last: { kind: 'thrown', dealer: 3 } }), 'next'))).toEqual({ won: false });
  });

  test('[E25] one set of records at each level, no rule options', () => {
    expect(manifest.options.map((o) => o.key)).toEqual(['level']);
  });

  for (const level of ['easy', 'medium', 'hard'] as Level[]) {
    test(`[E26] ${level}: every seat's choice is legal and does not change when the hidden cards do`, () => {
      const faults = new Faults();
      let choices = 0;
      let games = 0;
      const wanted = LONG ? (level === 'hard' ? 20 : 300) : level === 'hard' ? 1 : 6;
      for (let seed = 1; seed <= wanted; seed++) {
        const rng = createRng(seed + 40);
        let s = freeze(engine.create(seed, { level }));
        const moves: Move[] = [];
        games++;
        while (!engine.outcome(s) && moves.length < 3000) {
          let m: Move;
          if (s.phase === 'bid1' || s.phase === 'bid2' || s.phase === 'discard' || s.phase === 'play') {
            const seat = s.turn;
            const at = levelFor(seat, level);
            m = chooseMove(viewFor(s, seat), at);
            choices++;
            // Deal the unseen cards again among the other hands, the kitty and an unseen discard.
            const hideDiscard = seat !== s.dealer && s.discard !== null;
            const picked = s.trumps !== null && s.bids.some((b) => b.round === 1 && b.kind !== 'pass');
            const pool = rng.shuffle([...s.hands.filter((_h, i) => i !== seat).flat(), ...s.kitty, ...(hideDiscard ? [s.discard!] : [])].filter((c) => !(picked && c === s.upcard)));
            const keep = (list: string[]) => list.map((c) => (picked && c === s.upcard ? c : pool.pop()!));
            const swapped: EuchreState = {
              ...s,
              seed: s.seed + 999,
              hands: s.hands.map((h, i) => (i === seat ? h : keep(h))),
              kitty: s.kitty.map(() => pool.pop()!),
              discard: hideDiscard ? pool.pop()! : s.discard,
            };
            const again = chooseMove(viewFor(swapped, seat), at);
            if (JSON.stringify(viewFor(swapped, seat)) !== JSON.stringify(viewFor(s, seat))) faults.add('the view shows hidden cards', () => how(seed, { level }, moves));
            if (again !== m) faults.add('E26: choice changed with the hidden cards', () => `${how(seed, { level }, moves)} ${m} became ${again}`);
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
      console.log(`Euchre ${level}: ${games} games, ${choices} choices checked`);
      faults.expectNone();
    }, TIMEOUT);
  }
});
