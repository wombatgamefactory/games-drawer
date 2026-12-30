// Cribbage against the rules specification, section 5 (C1-C28, H1-H15, Q1-Q9).
import { describe, expect, test } from 'vitest';
import { standardDeck, valueOf } from '../../src/engine/cards';
import { replay } from '../../src/engine/engine';
import { createRng, rngFor } from '../../src/engine/rng';
import { rankPoints } from '../../src/games/cribbage/engine/ai';
import { cribbageEngine, showing, skunk } from '../../src/games/cribbage/engine/cribbage';
import type { Seat } from '../../src/games/cribbage/engine/cribbage';
import { countShow, pegScores, pips } from '../../src/games/cribbage/engine/score';
import type { ItemKind } from '../../src/games/cribbage/engine/score';
import { calls, pegCall } from '../../src/games/cribbage/engine/words';
import { apply, cards, pegging, playGame, position, refusal } from './helpers';

test('C1: Ace is 1 and low, pictures are 10, and Ace is never high in a run', () => {
  expect(['AS', '2S', '9S', 'TS', 'JS', 'QS', 'KS'].map(pips)).toEqual([1, 2, 9, 10, 10, 10, 10]);
  expect(countShow(cards('QS KH AD 7C'), '3S', false).runs).toBe(0);
  expect(countShow(cards('AS 2H 3D 9C'), 'KS', false).runs).toBe(3);
});

// H1-H15: the breakdown and the cards of every combination, not only the total.
interface Row {
  id: string;
  hand: string;
  starter: string;
  crib?: boolean;
  parts: [fifteens: number, pairs: number, runs: number, flush: number, nobs: number];
  total: number;
  items: [ItemKind, string][];
}

const SHOW: Row[] = [
  {
    id: 'H1', hand: '5S 5H 5D JC', starter: '5C', parts: [16, 12, 0, 0, 1], total: 29,
    items: [
      ['fifteen', '5S JC'], ['fifteen', '5H JC'], ['fifteen', '5D JC'], ['fifteen', 'JC 5C'],
      ['fifteen', '5S 5H 5D'], ['fifteen', '5S 5H 5C'], ['fifteen', '5S 5D 5C'], ['fifteen', '5H 5D 5C'],
      ['pair', '5S 5H 5D 5C'], ['nobs', 'JC 5C'],
    ],
  },
  {
    id: 'H2', hand: '3S 3H 4D 4C', starter: '5S', parts: [4, 4, 12, 0, 0], total: 20,
    items: [
      ['fifteen', '3S 3H 4D 5S'], ['fifteen', '3S 3H 4C 5S'], ['pair', '3S 3H'], ['pair', '4D 4C'],
      ['run', '3S 4D 5S'], ['run', '3S 4C 5S'], ['run', '3H 4D 5S'], ['run', '3H 4C 5S'],
    ],
  },
  {
    id: 'H3', hand: '7S 8H 8D 9C', starter: '9S', parts: [4, 4, 12, 0, 0], total: 20,
    items: [
      ['fifteen', '7S 8H'], ['fifteen', '7S 8D'], ['pair', '8H 8D'], ['pair', '9C 9S'],
      ['run', '7S 8H 9C'], ['run', '7S 8H 9S'], ['run', '7S 8D 9C'], ['run', '7S 8D 9S'],
    ],
  },
  { id: 'H4', hand: '2H 4H 6H 8H', starter: 'KS', parts: [0, 0, 0, 4, 0], total: 4, items: [['flush', '2H 4H 6H 8H']] },
  {
    id: 'H5', hand: 'AH 3H 8H QH', starter: '6H', parts: [2, 0, 0, 5, 0], total: 7,
    items: [['fifteen', 'AH 8H 6H'], ['flush', 'AH 3H 8H QH 6H']],
  },
  { id: 'H6', hand: '2C 4C 6C 8C', starter: 'KD', crib: true, parts: [0, 0, 0, 0, 0], total: 0, items: [] },
  { id: 'H7', hand: '2C 4C 6C 8C', starter: 'KC', crib: true, parts: [0, 0, 0, 5, 0], total: 5, items: [['flush', '2C 4C 6C 8C KC']] },
  { id: 'H8', hand: '2S 4H 6D 8C', starter: 'QS', parts: [0, 0, 0, 0, 0], total: 0, items: [] },
  {
    id: 'H9', hand: 'JH 4S 5D 6C', starter: 'QH', parts: [6, 0, 3, 0, 1], total: 10,
    items: [['fifteen', 'JH 5D'], ['fifteen', '5D QH'], ['fifteen', '4S 5D 6C'], ['run', '4S 5D 6C'], ['nobs', 'JH QH']],
  },
  { id: 'H10', hand: '4S 6D 9C QH', starter: 'JD', parts: [2, 0, 0, 0, 0], total: 2, items: [['fifteen', '6D 9C']] },
  {
    id: 'H11', hand: '5S TH JD QC', starter: 'KS', parts: [8, 0, 4, 0, 0], total: 12,
    items: [['fifteen', '5S TH'], ['fifteen', '5S JD'], ['fifteen', '5S QC'], ['fifteen', '5S KS'], ['run', 'TH JD QC KS']],
  },
  {
    id: 'H12', hand: 'JS QS QH KD', starter: 'QC', parts: [0, 6, 9, 0, 0], total: 15,
    items: [['pair', 'QS QH QC'], ['run', 'JS QS KD'], ['run', 'JS QH KD'], ['run', 'JS QC KD']],
  },
  {
    id: 'H13', hand: 'AS 2H 3D 4C', starter: '5S', parts: [2, 0, 5, 0, 0], total: 7,
    items: [['fifteen', 'AS 2H 3D 4C 5S'], ['run', 'AS 2H 3D 4C 5S']],
  },
  {
    id: 'H14', hand: '6S 7H 7D 8C', starter: '2S', parts: [8, 2, 6, 0, 0], total: 16,
    items: [
      ['fifteen', '7H 8C'], ['fifteen', '7D 8C'], ['fifteen', '6S 7H 2S'], ['fifteen', '6S 7D 2S'],
      ['pair', '7H 7D'], ['run', '6S 7H 8C'], ['run', '6S 7D 8C'],
    ],
  },
  {
    id: 'H15', hand: 'JD 5S 5H TC', starter: '5D', parts: [14, 6, 0, 0, 1], total: 21,
    items: [
      ['fifteen', 'JD 5S'], ['fifteen', 'JD 5H'], ['fifteen', 'JD 5D'], ['fifteen', '5S TC'], ['fifteen', '5H TC'],
      ['fifteen', 'TC 5D'], ['fifteen', '5S 5H 5D'], ['pair', '5S 5H 5D'], ['nobs', 'JD 5D'],
    ],
  },
];

describe('C19-C23: the show', () => {
  for (const row of SHOW) {
    test(`${row.id}: ${row.hand} with ${row.starter} is ${row.total} (C20-C23)`, () => {
      const count = countShow(cards(row.hand), row.starter, row.crib ?? false);
      expect([count.fifteens, count.pairs, count.runs, count.flush, count.nobs]).toEqual(row.parts);
      expect(count.total).toBe(row.total);
      expect(count.items.map((item) => [item.kind, item.cards.join(' ')])).toEqual(row.items);

      // Stepping through it in the engine pegs exactly these points, one combination at a time.
      let state = position({
        phase: 'show',
        dealer: 'opponent',
        starter: row.starter,
        kept: { player: row.crib ? cards('AS 2H 9D KD') : cards(row.hand), opponent: cards('AS 2H 9D KD') },
        crib: row.crib ? cards(row.hand) : cards('AS 2H 9D KD'),
        show: { index: row.crib ? 2 : 0, step: 0, guess: null },
      });
      const scorer: Seat = row.crib ? 'opponent' : 'player';
      let running = 0;
      for (const item of count.items) {
        state = apply(state, 'next');
        running += item.points;
        expect(state.score[scorer]).toBe(running);
      }
      expect(state.score[scorer]).toBe(row.total);
    });
  }

  test('H10, C9, C23: a Jack starter is two for his heels to the dealer at the cut, and no nobs', () => {
    const state = position({ phase: 'starter', dealer: 'opponent', turn: 'player', deck: standardDeck().slice(0, 40) });
    const at = state.deck.indexOf('JS');
    const after = apply(state, `lift:${at}`);
    expect(after.starter).toBe('JS');
    expect(after.score).toEqual({ player: 0, opponent: 2 });
    expect(after.events).toEqual([{ by: 'opponent', points: 2, what: 'his heels' }]);
    expect(countShow(cards('4S 6D 9C QH'), 'JD', false).nobs).toBe(0);
  });

  test('C20: the calls add up in words', () => {
    expect(calls(countShow(cards('JH 4S 5D 6C'), 'QH', false).items)).toEqual([
      'Fifteen two', 'Fifteen four', 'Fifteen six', 'A run of three makes nine', 'One for his nob makes ten',
    ]);
    expect(calls(countShow(cards('JS QS QH KD'), 'QC', false).items)).toEqual([
      'Three of a kind for six', 'A run of three makes nine', 'A run of three makes twelve', 'A run of three makes fifteen',
    ]);
    expect(pegCall({ what: 'run 4', points: 4 })).toBe('A run of four');
    expect(pegCall({ what: 'fifteen 2', points: 2 })).toBe('Fifteen for two');
  });

  test('C19: non-dealer, then dealer, then the dealer’s crib; C25: then the deal passes', () => {
    let state = position({
      phase: 'show', dealer: 'player', starter: '5C',
      kept: { player: cards('2H 4H 6H 8H'), opponent: cards('JH 4S 5D 6C') },
      crib: cards('AS 2H 9D KD'),
      show: { index: 0, step: 0, guess: null },
    });
    const order: string[] = [];
    while (state.phase === 'show') {
      const hand = showing(state)!;
      const label = `${hand.owner}${hand.crib ? ' crib' : ''}`;
      if (order.at(-1) !== label) order.push(label);
      state = apply(state, 'next');
    }
    expect(order).toEqual(['opponent', 'player', 'player crib']);
    expect(state).toMatchObject({ phase: 'deal', dealer: 'opponent' });
  });

  test('C19, C26: the game stops the instant someone reaches 121, and the score stops there', () => {
    const state = position({
      phase: 'show', dealer: 'player', starter: '5C', score: { player: 118, opponent: 117 },
      kept: { opponent: cards('5S 5H 5D JC'), player: cards('2H 4H 6H 8H') },
      crib: cards('AS 2H 9D KD'),
      show: { index: 0, step: 0, guess: null },
    });
    const one = apply(state, 'next');
    expect(one.score.opponent).toBe(119);
    const three = apply(one, 'next');
    expect(three).toMatchObject({ phase: 'over', winner: 'opponent', score: { player: 118, opponent: 121 } });
    expect(refusal(three, 'next')).toBeTruthy();
    expect(cribbageEngine.legalMoves(three)).toEqual([]);
  });

  test('C28: the player’s best hand or crib is remembered, only for hands actually counted', () => {
    let state = position({
      phase: 'show', dealer: 'player', starter: '5C',
      kept: { opponent: cards('JH 4S 6D 9C'), player: cards('5S 5H 5D JC') },
      crib: cards('AS 2H 9D KD'),
      show: { index: 0, step: 0, guess: null },
    });
    expect(state.best).toBe(0);
    while (state.phase === 'show') state = apply(state, 'next');
    expect(state.best).toBe(29);
  });
});

// Q1-Q9: every step, its total, its points and what they are for. Charles (the player) leads.
type Step = [who: 'C' | 'J', action: string, total: number, points?: number, what?: string];
const PEG: { id: string; charles: string; jean: string; steps: Step[]; pegged: [number, number] }[] = [
  {
    id: 'Q1', charles: 'KS KH 2D 2C', jean: '9S 8H 7D 6C', pegged: [3, 6],
    steps: [
      ['C', 'KS', 10], ['J', '6C', 16], ['C', 'KH', 26], ['J', 'go', 26], ['C', '2D', 28], ['C', '2C', 30, 2, 'pair'], ['C', 'awarded', 30, 1, 'go'],
      ['J', '8H', 8], ['J', '7D', 15, 2, 'fifteen 2'], ['J', '9S', 24, 3, 'run 3'], ['J', 'awarded', 24, 1, 'last card'],
    ],
  },
  {
    id: 'Q2', charles: '9S 6H TD TC', jean: '7D 6C 5H 4S', pegged: [3, 6],
    steps: [
      ['C', '9S', 9], ['J', '6C', 15, 2, 'fifteen 2'], ['C', '6H', 21, 2, 'pair'], ['J', '5H', 26], ['C', 'go', 26], ['J', '4S', 30, 3, 'run 3'],
      ['J', 'awarded', 30, 1, 'go'], ['C', 'TD', 10], ['J', '7D', 17], ['C', 'TC', 27], ['C', 'awarded', 27, 1, 'last card'],
    ],
  },
  {
    id: 'Q3', charles: '4S 3H KD QC', jean: '2D 5C 6S 9H', pegged: [3, 6],
    steps: [
      ['C', '4S', 4], ['J', '2D', 6], ['C', '3H', 9, 3, 'run 3'], ['J', '5C', 14, 4, 'run 4'], ['C', 'KD', 24], ['J', '6S', 30], ['J', 'awarded', 30, 1, 'go'],
      ['C', 'QC', 10], ['J', '9H', 19], ['J', 'awarded', 19, 1, 'last card'],
    ],
  },
  {
    id: 'Q4', charles: '7S 7H JC KD', jean: '7D 7C QS 2H', pegged: [10, 15],
    steps: [
      ['C', '7S', 7], ['J', '7D', 14, 2, 'pair'], ['C', '7H', 21, 6, 'pair royal'], ['J', '7C', 28, 12, 'double pair royal'], ['C', 'go', 28],
      ['J', '2H', 30], ['J', 'awarded', 30, 1, 'go'], ['C', 'JC', 10], ['J', 'QS', 20], ['C', 'KD', 30, 3, 'run 3'], ['C', 'awarded', 30, 1, 'last card'],
    ],
  },
  {
    id: 'Q5', charles: 'TS 5H 9D AC', jean: 'KS 6D 8C 3H', pegged: [3, 1],
    steps: [
      ['C', 'TS', 10], ['J', '6D', 16], ['C', '9D', 25], ['J', '3H', 28], ['C', 'AC', 29], ['C', 'awarded', 29, 1, 'go'],
      ['J', 'KS', 10], ['C', '5H', 15, 2, 'fifteen 2'], ['J', '8C', 23], ['J', 'awarded', 23, 1, 'last card'],
    ],
  },
  {
    id: 'Q6', charles: '4H 6D 2S 3C', jean: '5C AS 9D KH', pegged: [6, 1],
    steps: [
      ['C', '4H', 4], ['J', '5C', 9], ['C', '6D', 15, 5, 'fifteen 2; run 3'], ['J', 'AS', 16], ['C', '2S', 18], ['J', '9D', 27], ['C', '3C', 30],
      ['C', 'awarded', 30, 1, 'go'], ['J', 'KH', 10], ['J', 'awarded', 10, 1, 'last card'],
    ],
  },
  {
    id: 'Q7', charles: '8S QH 3D 3S', jean: '7C JD 3H 3C', pegged: [4, 5],
    steps: [
      ['C', '8S', 8], ['J', '7C', 15, 2, 'fifteen 2'], ['C', 'QH', 25], ['J', '3H', 28], ['C', '3D', 31, 4, 'pair; 31 for 2'],
      ['J', 'JD', 10], ['C', '3S', 13], ['J', '3C', 16, 2, 'pair'], ['J', 'awarded', 16, 1, 'last card'],
    ],
  },
  {
    id: 'Q8', charles: 'AS AH 2D 3C', jean: 'KS KH QD JC', pegged: [1, 1],
    steps: [
      ['C', 'AS', 1], ['J', 'KS', 11], ['C', 'AH', 12], ['J', 'KH', 22], ['C', '2D', 24], ['J', 'go', 24], ['C', '3C', 27], ['C', 'awarded', 27, 1, 'go'],
      ['J', 'QD', 10], ['J', 'JC', 20], ['J', 'awarded', 20, 1, 'last card'],
    ],
  },
  {
    id: 'Q9', charles: '8S 7H 5H TS', jean: '7C 6D 5C 4S', pegged: [2, 6],
    steps: [
      ['C', '8S', 8], ['J', '7C', 15, 2, 'fifteen 2'], ['C', '7H', 22, 2, 'pair'], ['J', '6D', 28], ['J', 'awarded', 28, 1, 'go'],
      ['C', '5H', 5], ['J', '5C', 10, 2, 'pair'], ['C', 'TS', 20], ['J', '4S', 24], ['J', 'awarded', 24, 1, 'last card'],
    ],
  },
];

describe('C10-C18: the play', () => {
  const seatOf = (who: 'C' | 'J'): Seat => (who === 'C' ? 'player' : 'opponent');

  for (const example of PEG) {
    test(`${example.id}: every step, total and score (C10-C18)`, () => {
      let state = pegging(example.charles, example.jean);
      const pegged = { player: 0, opponent: 0 };
      // An "awarded" line is part of the same move as the card before it, as is the card's own score.
      for (let i = 0; i < example.steps.length; i++) {
        const [who, action, total] = example.steps[i]!;
        const seat = seatOf(who);
        const rows = [example.steps[i]!];
        if (example.steps[i + 1]?.[1] === 'awarded') rows.push(example.steps[++i]!);
        expect(state.phase, `before ${who} ${action}`).toBe('play');
        expect(state.turn, `whose turn for ${action}`).toBe(seat);
        state = apply(state, action === 'go' ? `${seat}:go` : `${seat}:play:${action}`);
        expect(state.total, `total after ${action}`).toBe(total);
        const expected = rows.flatMap(([w, , , points, what]) =>
          points ? what!.split('; ').map((part) => ({ by: seatOf(w), what: part })) : [],
        );
        expect(state.events.map(({ by, what }) => ({ by, what })), `scores for ${action}`).toEqual(expected);
        for (const [w, , , points] of rows) {
          const scored = state.events.filter((e) => e.by === seatOf(w));
          if (points) expect(scored.reduce((sum, e) => sum + e.points, 0)).toBe(rows.reduce((sum, r) => sum + (r[3] ?? 0), 0));
        }
        pegged[seat] += state.events.reduce((sum, e) => sum + e.points, 0);
        expect(state.score, `score after ${action}`).toEqual(pegged);
        if (state.phase === 'clear') {
          state = apply(state, 'clear');
          expect(state.total).toBe(0);
        }
      }
      expect([pegged.player, pegged.opponent]).toEqual(example.pegged);
      expect(state.phase).toBe('show');
    });
  }

  test('C11: a card that would pass 31 is refused, and "Go" is refused while a card fits', () => {
    const state = { ...pegging('KS KH 2D 2C', '9S 8H 7D 6C'), total: 26 };
    expect(refusal(state, 'player:play:KS')).toContain('31');
    expect(refusal(state, 'player:go')).toBeTruthy();
    expect(refusal(state, 'opponent:play:9S')).toContain('turn');
    expect(cribbageEngine.legalMoves(state)).toEqual(['player:play:2D', 'player:play:2C']);
    expect(cribbageEngine.legalMoves({ ...state, total: 30 })).toEqual(['player:go']);
  });

  test('C13: a player with no cards is passed over without saying anything', () => {
    let state = pegging('2S', 'AH 3H 4H');
    state = apply(state, 'player:play:2S');
    state = apply(state, 'opponent:play:AH');
    expect(state.turn).toBe('opponent');
  });

  test('C16, C17: runs are the longest tail of consecutive ranks in any order', () => {
    const what = (ranks: number[]) => pegScores(ranks).map((s) => s.what);
    expect(what([4, 2, 3])).toEqual(['run 3']);
    expect(what([4, 2, 3, 3])).toEqual(['pair']);
    expect(what([4, 2, 3, 5])).toEqual(['run 4']);
    expect(what([9, 4, 2, 3])).toEqual(['run 3']);
    // Pairs go by rank: a ten and a Queen are not a pair.
    expect(what([10, 12])).toEqual([]);
  });

  test('C9, C26: his heels can win the game', () => {
    const state = position({ phase: 'starter', dealer: 'player', score: { player: 120, opponent: 0 }, deck: standardDeck().slice(0, 40) });
    const after = apply(state, `lift:${state.deck.indexOf('JS')}`);
    expect(after).toMatchObject({ phase: 'over', winner: 'player', score: { player: 121, opponent: 0 } });
    expect(cribbageEngine.outcome(after)).toEqual({ won: true });
  });

  test('C26: pegging ends the game at once, and the back peg shows the score before', () => {
    const state = { ...pegging('5S 2D 3D 4D', 'TH 9H 8H 7H', 'player'), score: { player: 110, opponent: 120 } };
    let next = apply(state, 'opponent:play:TH');
    next = apply(next, 'player:play:5S');
    expect(next).toMatchObject({ score: { player: 112 }, back: { player: 110 }, winner: null });
    const last = apply({ ...next, score: { player: 112, opponent: 120 }, turn: 'opponent', hands: { player: ['2D'], opponent: ['TH', '9H'] }, seq: [{ by: 'player', card: '5S' }], total: 5 }, 'opponent:play:TH');
    expect(last).toMatchObject({ phase: 'over', winner: 'opponent', score: { opponent: 121 } });
  });
});

describe('dealing and discarding', () => {
  test('C3, C4: the lower rank deals first; equal ranks cut again', () => {
    let tied = 0;
    for (let seed = 1; seed <= 200; seed++) {
      let state = apply(cribbageEngine.create(seed, {}), 'cut');
      while (state.phase === 'start') {
        expect(valueOf(state.cuts!.player)).toBe(valueOf(state.cuts!.opponent));
        expect(cribbageEngine.legalMoves(state)).toEqual(['cut']);
        tied++;
        state = apply(state, 'cut');
      }
      const { player, opponent } = state.cuts!;
      expect(state.dealer).toBe(valueOf(player) < valueOf(opponent) ? 'player' : 'opponent');
    }
    expect(tied).toBeGreaterThan(0);
  });

  test('C5: after an earlier game the opening move names the dealer, and replays', () => {
    const state = apply(cribbageEngine.create(9, {}), 'deal:opponent');
    expect(state).toMatchObject({ phase: 'discard', dealer: 'opponent', handNo: 1 });
    expect(replay(cribbageEngine, 9, {}, ['deal:opponent']).at(-1)).toEqual(state);
    expect(refusal(state, 'deal:player')).toBeTruthy();
  });

  test('C6: all 52 shuffled for each deal, six each, one at a time, non-dealer first', () => {
    for (const dealer of ['player', 'opponent'] as const) {
      const state = apply(cribbageEngine.create(4, {}), `deal:${dealer}`);
      const deck = rngFor(4, 'deal', 1).shuffle(standardDeck());
      const first = dealer === 'player' ? 'opponent' : 'player';
      expect([...state.hands[first]].sort()).toEqual([0, 2, 4, 6, 8, 10].map((i) => deck[i]!).sort());
      expect([...state.hands[dealer]].sort()).toEqual([1, 3, 5, 7, 9, 11].map((i) => deck[i]!).sort());
      expect(state.deck).toEqual(deck.slice(12));
    }
  });

  test('C7, C8: two cards each to the crib; the cut takes card n of the remaining 40', () => {
    let state = apply(cribbageEngine.create(4, {}), 'deal:opponent');
    const [a, b] = state.hands.player;
    expect(refusal(state, `player:discard:${a},${a}`)).toContain('two cards');
    state = apply(state, `player:discard:${a},${b}`);
    expect(state.phase).toBe('discard');
    expect(refusal(state, `player:discard:${a},${b}`)).toBeTruthy();
    state = apply(state, `opponent:discard:${state.hands.opponent[0]},${state.hands.opponent[1]}`);
    expect(state).toMatchObject({ phase: 'starter', turn: 'player' });
    expect(state.crib).toHaveLength(4);
    expect(state.hands.player).toHaveLength(4);
    expect(refusal(state, 'lift:3')).toBeTruthy();
    expect(refusal(state, 'lift:37')).toBeTruthy();
    const after = apply(state, 'lift:17');
    expect(after.starter).toBe(state.deck[17]);
    // C10: the non-dealer leads.
    expect(after).toMatchObject({ phase: 'play', turn: 'player' });
  });

  test('a move never changes the state it was given', () => {
    const state = apply(cribbageEngine.create(4, {}), 'deal:opponent');
    const before = JSON.stringify(state);
    apply(state, `player:discard:${state.hands.player[0]},${state.hands.player[1]}`);
    expect(JSON.stringify(state)).toBe(before);
  });

  test('your own count can be given once, before the app counts, and changes no score', () => {
    const state = position({
      phase: 'show', dealer: 'opponent', starter: '5C', kept: { player: cards('5S 5H 5D JC'), opponent: cards('AS 2H 9D KD') },
      crib: cards('AS 2H 9D KD'), show: { index: 0, step: 0, guess: null },
    });
    const guessed = apply(state, 'guess:12');
    expect(guessed).toMatchObject({ score: state.score, show: { guess: 12, step: 0 } });
    expect(refusal(guessed, 'guess:13')).toBeTruthy();
    expect(refusal(apply(state, 'next'), 'guess:13')).toBeTruthy();
    // Not the computer's hand.
    expect(refusal({ ...state, dealer: 'player' }, 'guess:2')).toBeTruthy();
  });
});

test('C27: skunk at 90 or fewer, double skunk at 60 or fewer', () => {
  expect([91, 90, 61, 60, 0].map(skunk)).toEqual(['none', 'skunk', 'skunk', 'double', 'double']);
});

test('C2, C24: a whole game is pegged by the app, to 121, and replays from its moves', () => {
  for (let seed = 1; seed <= 10; seed++) {
    const { state, moves } = playGame(seed, { player: 'easy', opponent: 'medium' });
    expect(Math.max(state.score.player, state.score.opponent)).toBe(121);
    expect(Math.min(state.score.player, state.score.opponent)).toBeLessThan(121);
    expect(replay(cribbageEngine, seed, {}, moves).at(-1)).toEqual(state);
    expect(JSON.parse(JSON.stringify(state))).toEqual(state);
  }
});

test('the quick count of ranks agrees with the full count (C20)', () => {
  const random = createRng(5);
  for (let i = 0; i < 4000; i++) {
    const five = random.shuffle(standardDeck()).slice(0, 5);
    const full = countShow(five.slice(0, 4), five[4]!, false);
    expect(rankPoints(valueOf(five[0]!), valueOf(five[1]!), valueOf(five[2]!), valueOf(five[3]!), valueOf(five[4]!)), five.join(' ')).toBe(
      full.fifteens + full.pairs + full.runs,
    );
  }
});
