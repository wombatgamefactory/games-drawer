// The computer players: fair (E26), sensible as a partner, and legal. The big matches are in long-match.test.ts.
import { describe, expect, test } from 'vitest';
import { createRng } from '../../src/engine/rng';
import { chooseMove, levelFor } from '../../src/games/euchre/engine/ai';
import type { Level } from '../../src/games/euchre/engine/ai';
import { euchreEngine, sittingOut } from '../../src/games/euchre/engine/euchre';
import type { EuchreState, Seat } from '../../src/games/euchre/engine/euchre';
import { viewFor } from '../../src/games/euchre/engine/view';
import { newFigures, playGame } from './matches';
import { position } from './positions';

const LEVELS: Level[] = ['easy', 'medium', 'hard'];
const choose = (state: EuchreState, level: Level) => chooseMove(viewFor(state, state.turn), level);

/** The same position with every card the seat to play can't see moved somewhere else. */
function shuffleHidden(state: EuchreState, seed: number): EuchreState {
  const me = state.turn;
  const inBidding1 = state.phase === 'bid1';
  const hidden: string[] = state.hands.flatMap((hand, seat) => (seat === me ? [] : hand));
  // The up-card is public: leave it where it is.
  const pool = createRng(seed).shuffle([...hidden.filter((c) => c !== state.upcard), ...state.kitty, ...(me !== state.dealer && state.discard ? [state.discard] : [])]);
  const hands = state.hands.map((hand, seat) => (seat === me ? hand : hand.map((c) => (c === state.upcard ? c : pool.pop()!))));
  const discard = me !== state.dealer && state.discard ? pool.pop()! : state.discard;
  if (inBidding1) expect(hidden).not.toContain(state.upcard);
  return { ...state, seed: state.seed + 1, hands, discard, kitty: pool.splice(0, 3) };
}

test.each(LEVELS)('E26: the %s choice does not change when the hidden cards do', (level) => {
  let decisions = 0;
  for (let seed = 1; seed <= (level === 'hard' ? 1 : 4); seed++) {
    let state = euchreEngine.create(seed, {});
    for (let i = 0; i < (level === 'hard' ? 90 : 300) && !euchreEngine.outcome(state); i++) {
      let move = state.phase === 'trickDone' ? 'clear' : 'next';
      if (state.phase !== 'trickDone' && state.phase !== 'handDone') {
        move = choose(state, level);
        const other = shuffleHidden(state, i + 99);
        expect(other).not.toEqual(state);
        expect(choose(other, level), `seed ${seed}, move ${i}`).toBe(move);
        decisions++;
      }
      const applied = euchreEngine.apply(state, move);
      expect(applied.ok, move).toBe(true);
      if (applied.ok) state = applied.state;
    }
  }
  expect(decisions).toBeGreaterThan(30);
});

test('the partner is never worse than Medium; opponents play at the chosen level', () => {
  expect(([0, 1, 2, 3] as Seat[]).map((seat) => levelFor(seat, 'easy'))).toEqual(['easy', 'easy', 'medium', 'easy']);
  expect(levelFor(2, 'hard')).toBe('hard');
});

describe('a partner worth having', () => {
  const better: Level[] = ['medium', 'hard'];

  test.each(better)('%s: does not trump the player’s winning Ace', (level) => {
    // You lead the Ace of clubs, Left follows, and North has no clubs but two trumps and a low diamond.
    const state = position({ trumps: 'H', maker: 1, dealer: 3, leader: 0, trick: 'AC 9C', hands: ['KD QS', 'KS 9S', 'QH 9H 9D', 'KC TS QD'] });
    expect(state.turn).toBe(2);
    expect(choose(state, level)).toBe('north:9D');
  });

  test.each(better)('%s: does not overtake a trick you have certainly won', (level) => {
    // East leads a diamond, you trump it with the King and Left follows. North could trump higher, but is last.
    const state = position({ trumps: 'S', maker: 0, dealer: 1, leader: 3, trick: '9D KS TD', hands: ['9C TC QC KC', 'AC QH KH AH', 'AS 9H TH 9S QS', 'AD KD QD JD'] });
    expect(state.turn).toBe(2);
    expect(['north:9H', 'north:TH']).toContain(choose(state, level));
  });

  test.each(better)('%s: supports you when you have called trumps', (level) => {
    const state = position({ trumps: 'H', maker: 0, dealer: 3, leader: 2, turn: 2, hands: ['AH KH 9C TC QD', '9S TS QS 9D TD', 'QH 9H KC AD JC', 'KS AS QC JS KD'] });
    // Medium leads trumps straight back. Hard may cash its off-suit Ace first, but never leads rubbish.
    expect(level === 'medium' ? ['north:QH'] : ['north:QH', 'north:9H', 'north:AD']).toContain(choose(state, level));
  });

  test.each(better)('%s: calls on a fair hand and passes on a poor one', (level) => {
    const bid = (north: string) =>
      choose(position({ phase: 'bid2', dealer: 3, turn: 2, upcard: '9D', hands: ['9S TS QC KD TD', '9H TH 9C TC QD', north, 'QS KS QH KH AD'] }), level);
    expect(bid('JC JS AC KC AH')).toMatch(/^north:call:C/);
    expect(bid('9S TS QH 9C QD')).toBe('north:pass');
  });

  test.each(better)('%s: as the dealer’s partner goes alone with a very strong hand, and passes without one', (level) => {
    const bid = (north: string) =>
      choose(position({ phase: 'bid1', dealer: 0, turn: 2, upcard: '9H', hands: ['9S TS QC KD TD', 'TH 9C TC QD QS', north, 'KS QH KH AD 9D'] }), level);
    expect(bid('JH JD AH KH AS')).toBe('north:alone');
    expect(bid('QH 9C AC KS 9S')).toBe('north:pass');
  });

  test('as the dealer, throws away a lonely low card and keeps the trumps', () => {
    const state = position({ phase: 'discard', dealer: 2, turn: 2, trumps: 'H', maker: 1, hands: ['', '', 'JH AH 9H AS KS 9D', ''] });
    for (const level of better) expect(choose(state, level)).toBe('north:discard:9D');
  });
});

test('every level finishes legal games, and Medium hardly ever takes a trick its partner has won', () => {
  const figures = newFigures();
  for (let seed = 1; seed <= 60; seed++) playGame(seed, ['medium', 'medium', 'medium', 'medium'], figures);
  for (let seed = 1; seed <= 20; seed++) playGame(seed, ['easy', 'easy', 'easy', 'easy'], newFigures());
  playGame(1, ['hard', 'medium', 'hard', 'easy'], newFigures());
  expect(figures.games).toBe(60);
  expect(figures.sure).toBeGreaterThan(1000);
  expect(figures.taken / figures.sure).toBeLessThan(0.01);
});

test('a Medium pair clearly beats an Easy pair, sitting either way', () => {
  let wins = 0;
  for (let seed = 1; seed <= 50; seed++) {
    if (playGame(seed, ['medium', 'easy', 'medium', 'easy'], newFigures()).score[0] >= 10) wins++;
    if (playGame(seed, ['easy', 'medium', 'easy', 'medium'], newFigures()).score[1] >= 10) wins++;
  }
  expect(wins).toBeGreaterThan(70);
});

test('nobody is asked to play from a hand that is sitting out', () => {
  let state = euchreEngine.create(3, {});
  for (let i = 0; i < 600 && !euchreEngine.outcome(state); i++) {
    if (state.phase === 'play') expect(state.turn).not.toBe(sittingOut(state));
    const move = state.phase === 'trickDone' ? 'clear' : state.phase === 'handDone' ? 'next' : choose(state, 'medium');
    const applied = euchreEngine.apply(state, move);
    if (!applied.ok) throw new Error(applied.reason);
    state = applied.state;
  }
});
