// Rules E1 to E26. In the worked examples Charles is south, Loretta west, Jean north and Alan east.
import { describe, expect, test } from 'vitest';
import { replay } from '../../src/engine/engine';
import { effectiveSuit, euchreDeck, legalCards, sortHand, strengthInSuit, winningPlay } from '../../src/games/euchre/engine/cards';
import { dealFrom, euchreEngine, pointsFor, SEATS, sittingOut } from '../../src/games/euchre/engine/euchre';
import type { EuchreState, Seat } from '../../src/games/euchre/engine/euchre';
import { viewFor } from '../../src/games/euchre/engine/view';
import { manifest } from '../../src/games/euchre/manifest';
import { cards, play, position, turnMove } from './positions';

const NAMES = ['Charles', 'Loretta', 'Jean', 'Alan'] as const;
const reason = (state: EuchreState, move: string): string => {
  const applied = euchreEngine.apply(state, move);
  return applied.ok ? '' : applied.reason;
};

describe('the pack and ranking', () => {
  test('E1: 24 cards, 9 to Ace, no Joker', () => {
    expect(new Set(euchreDeck()).size).toBe(24);
    expect(euchreDeck().every((c) => '9TJQKA'.includes(c[0]!))).toBe(true);
  });

  test.each([
    ['S', 'JS', 'JC'],
    ['C', 'JC', 'JS'],
    ['H', 'JH', 'JD'],
    ['D', 'JD', 'JH'],
  ] as const)('E2: with %s trumps the right bower is %s and the left %s, then A K Q 10 9', (trumps, right, left) => {
    const inSuit = euchreDeck().filter((c) => effectiveSuit(c, trumps) === trumps);
    expect(inSuit).toHaveLength(7);
    const order = [...inSuit].sort((a, b) => strengthInSuit(b, trumps) - strengthInSuit(a, trumps));
    expect(order).toEqual([right, left, ...['A', 'K', 'Q', 'T', '9'].map((r) => r + trumps)]);
  });

  test('E3: the suit of the same colour as trumps has no Jack; the others rank A K Q J 10 9', () => {
    expect(euchreDeck().filter((c) => effectiveSuit(c, 'H') === 'D')).toHaveLength(5);
    expect(sortHand(cards('9S JS AS TS QS KS'), 'H')).toEqual(cards('AS KS QS JS TS 9S'));
  });

  test('E4: the hand is sorted with the left bower among the trumps', () => {
    expect(sortHand(cards('AS JD AD QH JH 9C'), 'H')).toEqual(cards('JH JD QH 9C AD AS'));
  });
});

describe('the tricks of the specification', () => {
  test.each([
    ['T1', 'H', 'AH JD 9H KH', 1],
    ['T2', 'H', 'JD AD JH QH', 2],
    ['T3', 'S', 'AC JC 9S KC', 1],
    ['T4', 'D', 'KH JH AH 9D', 1],
    ['T5', 'C', 'AS JS 9C TS', 1],
    ['T6', 'S', 'AD JC JS AS', 2],
    ['T7', 'H', 'AD KD JD 9H', 2],
  ] as const)('%s (E4, E20, E21): %s trumps, %s', (_no, trumps, text, winner) => {
    const played = cards(text);
    // Each holds the card to be played and one that can't interfere with following suit.
    let state = position({ trumps, maker: 0, leader: 0, hands: played as [string, string, string, string] });
    for (const card of played) state = play(state, turnMove(state, card));
    expect(state.phase).toBe('trickDone');
    expect(winningPlay(state.trick, trumps).seat, NAMES[winner]).toBe(winner);
    state = play(state, 'clear');
    expect([state.turn, state.leader]).toEqual([winner, winner]);
    expect(state.tricks).toEqual(winner % 2 === 0 ? [1, 0] : [0, 1]);
  });

  test.each([
    ['L1', 'H', 'JD', 'AD 9H KS', '9H'],
    ['L2', 'H', 'KD', 'JD AS 9C', 'JD AS 9C'],
    ['L3', 'H', 'KD', 'JD 9D 9C', '9D'],
    ['L4', 'C', '9C', 'JS AS AH', 'JS'],
  ] as const)('%s (E4, E20): %s trumps, %s led, holding %s', (_no, trumps, led, hand, legal) => {
    expect(legalCards(cards(hand), led, trumps)).toEqual(cards(legal));
    const state = position({ trumps, maker: 0, leader: 0, trick: led, hands: ['', hand, '', ''] });
    expect(euchreEngine.legalMoves(state)).toEqual(cards(legal).map((c) => `west:${c}`));
  });

  test('E20: a refused card is explained, counting the left bower', () => {
    const state = position({ trumps: 'H', maker: 1, leader: 1, trick: 'AH KH 9S', hands: ['JD AS 9C', '', '', ''] });
    expect(reason(state, 'south:AS')).toBe('You must follow hearts. Your Jack of Diamonds counts as a heart.');
    const diamonds = position({ trumps: 'H', maker: 1, leader: 1, trick: 'AD KD 9S', hands: ['JD 9D 9C', '', '', ''] });
    expect(reason(diamonds, 'south:JD')).toBe('You must follow diamonds. The Jack of Diamonds is a trump here, not a diamond.');
  });

  test('E20: with no card of the suit led there is no need to trump or to beat', () => {
    expect(legalCards(cards('JH 9S AC'), 'KD', 'H')).toEqual(cards('JH 9S AC'));
  });
});

describe('the deal', () => {
  test('E7: packets of 3, 2, 3, 2 then 2, 3, 2, 3 from the dealer’s left; then the up-card', () => {
    const deck = euchreDeck();
    const at = (...n: number[]) => n.map((i) => deck[i]);
    const { hands, upcard, kitty } = dealFrom(deck, 3); // south is first
    expect(hands[0]).toEqual(at(0, 1, 2, 10, 11));
    expect(hands[1]).toEqual(at(3, 4, 12, 13, 14));
    expect(hands[2]).toEqual(at(5, 6, 7, 15, 16));
    expect(hands[3]).toEqual(at(8, 9, 17, 18, 19));
    expect(upcard).toBe(deck[20]);
    expect(kitty).toEqual(at(21, 22, 23));
  });

  test('E5: the first dealer is chosen at random', () => {
    const dealers = new Set(Array.from({ length: 40 }, (_, seed) => euchreEngine.create(seed, {}).dealer));
    expect([...dealers].sort()).toEqual([0, 1, 2, 3]);
  });

  test('E8: five cards each, one turned up and three unseen', () => {
    const state = euchreEngine.create(5, {});
    expect(state.hands.map((h) => h.length)).toEqual([5, 5, 5, 5]);
    expect(new Set([...state.hands.flat(), state.upcard, ...state.kitty]).size).toBe(24);
  });
});

const bidding = (given: Parameters<typeof position>[0] = {}) =>
  position({
    phase: 'bid1', dealer: 0, turn: 1, upcard: 'QH',
    hands: ['9C TC 9D TD 9S', 'AH KH 9H AS KS', 'JH JD TH AC KC', 'QS TS AD KD QC'],
    ...given,
  });

describe('bidding', () => {
  test('E9: from the dealer’s left, and the first to accept is the maker', () => {
    const state = play(bidding(), 'west:order');
    expect(state).toMatchObject({ trumps: 'H', maker: 1, alone: false, phase: 'discard', turn: 0 });
    expect(reason(bidding(), 'north:order')).toBe('It isn’t your turn yet.');
  });

  test('E10: the dealer’s partner may accept only by going alone', () => {
    const state = play(bidding(), 'west:pass');
    expect(euchreEngine.legalMoves(state)).toEqual(['north:pass', 'north:alone']);
    expect(reason(state, 'north:order')).toBe('Your partner dealt, so you can only accept Hearts by playing alone.');
  });

  test('E10, E13, E19: turned down alone, the dealer sits out, picks nothing up, and the left of the maker leads', () => {
    const state = play(bidding(), 'west:pass', 'north:alone');
    expect(state).toMatchObject({ trumps: 'H', maker: 2, alone: true, phase: 'play', discard: null, leader: 3, turn: 3 });
    expect(sittingOut(state)).toBe(0);
    expect(state.hands[0]).toHaveLength(5);
    expect(state.hands[0]).not.toContain('QH');
    expect(reason(state, 'south:9C')).toBe('It isn’t your turn yet.');
    // A lone hand has three cards to a trick, and play skips the dealer (E20, E21).
    const trick = play(state, 'east:AD', 'west:AS', 'north:AC');
    expect(trick.phase).toBe('trickDone');
    expect(trick.trick).toHaveLength(3);
  });

  test('E11, E12: the dealer takes the up-card and may throw away any of six, that one included', () => {
    const state = play(bidding(), 'west:order');
    expect(state.hands[0]).toHaveLength(6);
    expect(euchreEngine.legalMoves(state)).toEqual(cards('9C TC 9D TD 9S QH').map((c) => `south:discard:${c}`));
    const kept = play(state, 'south:discard:9S');
    expect(kept.hands[0]).toContain('QH');
    expect(kept).toMatchObject({ phase: 'play', leader: 1, turn: 1, discard: '9S' }); // E18
    const thrown = play(state, 'south:discard:QH');
    expect(thrown.hands[0]).toEqual(cards('9C TC 9D TD 9S'));
    expect(viewFor(thrown, 0).discard).toBe('QH');
    expect(viewFor(thrown, 1).discard).toBeNull();
  });

  test('E16, E19: an opponent of the dealer going alone leads off from the maker’s left, and the dealer still picks up', () => {
    const state = play(bidding(), 'west:alone', 'south:discard:9S');
    expect(state).toMatchObject({ maker: 1, alone: true, leader: 2, turn: 2 });
    expect(sittingOut(state)).toBe(3);
  });

  test('E14: after four passes a different suit is named; anyone may play with partner, and nobody picks up', () => {
    const second = play(bidding(), 'west:pass', 'north:pass', 'east:pass', 'south:pass');
    expect(second).toMatchObject({ phase: 'bid2', turn: 1 });
    expect(reason(second, 'west:call:H')).toBe('Hearts was turned down, so it can’t be trumps this hand.'.replace('was', 'was'));
    // North is the dealer's partner and may now play with partner.
    const state = play(second, 'west:pass', 'north:call:C');
    expect(state).toMatchObject({ trumps: 'C', maker: 2, alone: false, phase: 'play', leader: 1 });
    expect(state.hands.map((h) => h.length)).toEqual([5, 5, 5, 5]);
  });

  test('E17: only the maker’s side plays alone: nothing but cards once trumps are chosen', () => {
    const state = play(bidding(), 'west:order', 'south:discard:9S');
    expect(reason(state, 'north:alone')).not.toBe('');
    expect(state.alone).toBe(false);
  });

  test('E15, E6: eight passes throw the hand in with no score, and the deal passes on', () => {
    const passes = ['west', 'north', 'east', 'south'].map((s) => `${s}:pass`);
    const state = play(bidding(), ...passes, ...passes);
    expect(state).toMatchObject({ phase: 'handDone', last: { kind: 'thrown', dealer: 0 }, score: [0, 0] });
    const next = play(state, 'next');
    expect(next).toMatchObject({ phase: 'bid1', dealer: 1, turn: 2, handNo: 1 });
  });
});

/** Four tricks gone and the fifth on the table: `makerTricks` of the five will be the makers'. */
function lastTrick(maker: Seat, alone: boolean, makerTricks: number, score: [number, number] = [0, 0]): EuchreState {
  // The maker wins the last trick if the makers are to have any at all.
  const makersWin = makerTricks > 0;
  const makers = maker % 2;
  const tricks: [number, number] = [0, 0];
  const before = makerTricks - (makersWin ? 1 : 0);
  tricks[makers] = before;
  tricks[1 - makers] = 4 - before;
  const winner = (makersWin ? maker : (maker + 1) % 4) as Seat;
  const base = position({ trumps: 'S', maker, alone, leader: winner, trick: alone ? 'AS 9H 9D' : 'AS 9H 9D 9C', phase: 'trickDone', score, hands: ['', '', '', ''] });
  const done = Array.from({ length: 4 }, (_, i) => ({ plays: [], winner: (i < before ? maker : (maker + 1) % 4) as Seat }));
  return { ...base, done, tricks };
}

describe('scoring', () => {
  test.each([
    ['makers with three', 0, false, 3, [1, 0]],
    ['makers with four', 1, false, 4, [0, 1]],
    ['a march', 0, false, 5, [2, 0]],
    ['a lone maker with three', 2, true, 3, [1, 0]],
    ['a lone march', 1, true, 5, [0, 4]],
    ['euchred', 0, false, 2, [0, 2]],
    ['euchred alone', 3, true, 0, [2, 0]],
  ] as const)('E22: %s', (_what, maker, alone, tricks, score) => {
    const state = play(lastTrick(maker, alone, tricks), 'clear');
    expect(state.score).toEqual(score);
    expect(state).toMatchObject({ phase: 'handDone', last: { kind: 'played', maker, alone, makerTricks: tricks } });
    expect(state.tally.loneMarches[maker % 2]).toBe(alone && tricks === 5 ? 1 : 0);
    expect(state.tally.euchres[1 - (maker % 2)]).toBe(tricks < 3 ? 1 : 0);
  });

  test('E22: the table of points', () => {
    expect([0, 1, 2, 3, 4, 5].map((n) => pointsFor(n, false).points)).toEqual([2, 2, 2, 1, 1, 2]);
    expect([0, 1, 2, 3, 4, 5].map((n) => pointsFor(n, true).points)).toEqual([2, 2, 2, 1, 1, 4]);
  });

  test('E23: ten wins; nine plays on', () => {
    const won = play(lastTrick(0, false, 3, [9, 8]), 'clear');
    expect(euchreEngine.outcome(won)).toBeNull();
    const over = play(won, 'next');
    expect(over.phase).toBe('over');
    expect(euchreEngine.outcome(over)).toEqual({ won: true });
    expect(euchreEngine.outcome(play(lastTrick(1, true, 5, [9, 8]), 'clear', 'next'))).toEqual({ won: false });
    expect(play(lastTrick(0, false, 3, [8, 9]), 'clear', 'next').phase).toBe('bid1');
  });

  test('E24: all five tricks are played even when the score is settled', () => {
    let state = position({ trumps: 'S', maker: 0, hands: ['JS JC AS KS QS', '9H TH JH QH KH', '9D TD QD KD AD', '9C TC QC KC AC'] });
    for (let trick = 0; trick < 3; trick++) {
      for (let i = 0; i < 4; i++) state = play(state, turnMove(state, euchreEngine.legalMoves(state)[0]!.split(':')[1]!));
      state = play(state, 'clear');
    }
    expect(state).toMatchObject({ phase: 'play', tricks: [3, 0], score: [0, 0] });
  });
});

describe('the game as a whole', () => {
  test('G3: seed and move list rebuild the game, and E25: there are no rule options', () => {
    let state = euchreEngine.create(77, {});
    const moves: string[] = [];
    for (let i = 0; i < 400 && !euchreEngine.outcome(state); i++) {
      const legal = euchreEngine.legalMoves(state);
      moves.push(legal[(i * 7) % legal.length]!);
      state = play(state, moves.at(-1)!);
    }
    expect(replay(euchreEngine, 77, { level: 'hard' }, moves).at(-1)).toEqual(state);
    expect(manifest.options.map((o) => o.key)).toEqual(['level']);
    expect(manifest.measures.filter((m) => m.personalBest)).toEqual([expect.objectContaining({ key: 'margin', better: 'higher' })]);
  });

  test('E26: a view holds only what the seat may know', () => {
    const state = play(bidding(), 'west:order', 'south:discard:9S');
    for (const [seat, name] of SEATS.entries()) {
      const text = JSON.stringify(viewFor(state, seat as Seat));
      expect(text, name).not.toContain('"seed"');
      for (const [other, hand] of state.hands.entries()) {
        if (other === seat) continue;
        for (const card of hand) if (card !== state.upcard) expect(text.includes(card), `${name} can see ${card}`).toBe(seat === 0 && card === '9S');
      }
    }
  });
});
