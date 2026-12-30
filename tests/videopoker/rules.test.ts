// The rules of section 7: the worked examples V-1 to V-10 and each numbered rule.
import { describe, expect, test } from 'vitest';
import { standardDeck } from '../../src/engine/cards';
import { replay } from '../../src/engine/engine';
import { evaluate, HAND_NAMES, HANDS, pays, payingCards } from '../../src/games/videopoker/engine/hands';
import { canFinish, deckFor, drawMove, START_COINS, videoPokerEngine as engine } from '../../src/games/videopoker/engine/videopoker';
import type { VideoPokerState } from '../../src/games/videopoker/engine/videopoker';
import { findGame, playGame, sensible } from './players';

const hand = (text: string) => text.split(' ');

const EXAMPLES: [string, string, number, number, string][] = [
  ['V-1', 'AS KS QS JS TS', 5, 4000, 'royal'],
  ['V-2', 'AS KS QS JS TS', 4, 1000, 'royal'],
  ['V-3', '5H 4H 3H 2H AH', 1, 50, 'straightFlush'],
  ['V-4', 'KS AH 2D 3C 4S', 3, 0, 'nothing'],
  ['V-5', 'TS TH TD TC 2S', 2, 50, 'fourOfAKind'],
  ['V-6', 'JS JH 4D 4C 4S', 5, 45, 'fullHouse'],
  ['V-7', 'JS JH 4D 7C 9S', 5, 5, 'jacksOrBetter'],
  ['V-8', 'TS TH 4D 7C 9S', 5, 0, 'nothing'],
  ['V-9', '2C 9C JC QC KC', 2, 12, 'flush'],
  ['V-10', 'AS KD QH JC TS', 1, 4, 'straight'],
];

describe('worked examples', () => {
  for (const [name, cards, bet, coins, kind] of EXAMPLES) {
    test(`${name}: ${cards} for ${bet} pays ${coins}`, () => {
      expect(HANDS[evaluate(hand(cards))]).toBe(kind);
      expect(pays(evaluate(hand(cards)), bet)).toBe(coins);
    });
  }
});

/** Apply moves, insisting each is taken. */
function after(state: VideoPokerState, ...moves: string[]): VideoPokerState {
  for (const move of moves) {
    const applied = engine.apply(state, move);
    if (!applied.ok) throw new Error(`${move}: ${applied.reason}`);
    state = applied.state;
  }
  return state;
}
const fresh = (seed = 7) => engine.create(seed, {});
const refused = (state: VideoPokerState, move: string) => {
  const applied = engine.apply(state, move);
  expect(applied.ok, move).toBe(false);
  if (!applied.ok) expect(applied.reason).toBeTruthy();
};

describe('the rules', () => {
  test('V1: every game starts with 20 coins', () => {
    expect(fresh().coins).toBe(START_COINS);
    expect(START_COINS).toBe(20);
  });

  test('V2: each hand is a fresh 52-card shuffle from the seed and hand number', () => {
    for (const n of [1, 2, 3]) expect(new Set(deckFor(7, n))).toEqual(new Set(standardDeck()));
    expect(deckFor(7, 1)).not.toEqual(deckFor(7, 2));
    expect(deckFor(7, 2)).toEqual(deckFor(7, 2));
    const two = after(fresh(), 'coin', 'deal', 'draw:-', 'coin', 'deal');
    expect(two.cards).toEqual(deckFor(7, 2).slice(0, 5));
  });

  test('V3: the fifth coin deals by itself; a coin can be taken back until the deal', () => {
    const four = after(fresh(), 'coin', 'coin', 'coin', 'coin');
    expect(four).toMatchObject({ phase: 'bet', bet: 4, coins: 16, cards: [] });
    expect(after(four, 'back')).toMatchObject({ bet: 3, coins: 17 });
    const five = after(four, 'coin');
    expect(five).toMatchObject({ phase: 'draw', bet: 5, coins: 15, hands: 1 });
    expect(five.cards).toHaveLength(5);
    refused(five, 'back');
    refused(five, 'coin');
    refused(fresh(), 'deal');
    refused(fresh(), 'back');
    refused(fresh(), 'again');
  });

  test('V3: never more coins than the bank holds; the last one deals', () => {
    const low = { ...fresh(), coins: 2 };
    expect(after(low, 'coin')).toMatchObject({ phase: 'bet', bet: 1 });
    expect(after(low, 'coin', 'coin')).toMatchObject({ phase: 'draw', bet: 2, coins: 0 });
  });

  test('V3: Same again puts in as many as last time, if the bank has them', () => {
    const done = after(fresh(), 'coin', 'coin', 'deal', 'draw:-');
    expect(after(done, 'again')).toMatchObject({ phase: 'draw', bet: 2, coins: done.coins - 2 });
    refused({ ...done, coins: 1 }, 'again');
  });

  test('V4: held cards stay, the others are replaced once from the same pack', () => {
    const dealt = after(fresh(), 'coin', 'deal');
    const deck = deckFor(7, 1);
    const drawn = after(dealt, drawMove([3, 1]));
    expect(drawn.cards).toEqual([deck[5], deck[1], deck[6], deck[3], deck[7]]);
    refused(drawn, 'draw:-');
    expect(after(dealt, 'draw:01234').cards).toEqual(dealt.cards);
    expect(after(dealt, 'draw:-').cards).toEqual(deck.slice(5, 10));
    for (const bad of ['draw:', 'draw:5', 'draw:10', 'draw:00']) refused(dealt, bad);
  });

  test('V5: the table pays for each coin, and a royal flush extra with five', () => {
    const table = [250, 50, 25, 9, 6, 4, 3, 2, 1, 0];
    table.forEach((each, rank) => {
      for (const bet of [1, 2, 3, 4]) expect(pays(rank, bet), HAND_NAMES[HANDS[rank]!]).toBe(each * bet);
      expect(pays(rank, 5)).toBe(rank === 0 ? 4000 : each * 5);
    });
  });

  test('V6: the Ace is high or low in a straight, never in the middle', () => {
    expect(HANDS[evaluate(hand('AS 2D 3C 4S 5H'))]).toBe('straight');
    for (const wrapped of ['QS KH AD 2C 3S', 'KS AH 2D 3C 4S', 'JS QH KD AC 2S']) expect(HANDS[evaluate(hand(wrapped))]).toBe('nothing');
  });

  test('only the cards that pay are marked', () => {
    expect(payingCards(hand('JS JH 4D 7C 9S'))).toEqual(['JS', 'JH']);
    expect(payingCards(hand('TS TH 4D 7C 9S'))).toEqual([]);
    expect(payingCards(hand('2C 9C JC QC KC'))).toHaveLength(5);
  });

  test('V7: reaching 40 asks Finish or Keep playing, and the win can’t be lost', () => {
    const game = findGame(5, (_, last) => last.won);
    const at = game.states.find((s) => s.phase === 'won')!;
    expect(at.coins).toBeGreaterThanOrEqual(40);
    expect(engine.outcome(at)).toBeNull();
    expect(engine.legalMoves(at)).toEqual(['keep', 'finish']);
    refused(at, 'coin');
    expect(engine.outcome(after(at, 'finish'))).toEqual({ won: true });

    const on = after(at, 'keep');
    expect(on).toMatchObject({ phase: 'bet', won: true });
    expect(canFinish(on)).toBe(true);
    // Finish with coins put in: they go back to the bank.
    expect(after(on, 'coin', 'finish')).toMatchObject({ phase: 'over', coins: on.coins, bet: 0 });
    // Not in the middle of a hand.
    refused(after(on, 'again'), 'finish');

    const broke = findGame(5, (_, last) => last.won && last.coins === 0, true);
    expect(engine.outcome(broke.states.at(-1)!)).toEqual({ won: true });
    // It is asked only once.
    expect(broke.states.filter((s) => s.phase === 'won')).toHaveLength(1);
  });

  test('V8: coins run out before 40 ends the game without a win', () => {
    const lost = findGame(5, (_, last) => !last.won);
    expect(lost.states.at(-1)).toMatchObject({ phase: 'over', coins: 0 });
    expect(engine.outcome(lost.states.at(-1)!)).toEqual({ won: false });
    expect(engine.legalMoves(lost.states.at(-1)!)).toEqual([]);
    refused(fresh(), 'finish');
  });

  test('V9: the most coins and the best hand are kept', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const game = playGame(seed, 3, sensible);
      const last = game.states.at(-1)!;
      expect(last.most).toBe(Math.max(...game.states.map((s) => s.coins)));
      const finals = game.states.filter((_, i) => i > 0 && game.moves[i - 1]!.startsWith('draw'));
      expect(last.best).toBe(Math.min(...finals.map((s) => evaluate(s.cards))));
    }
  });

  test('seed and moves rebuild the game', () => {
    const game = playGame(99, 2, sensible, true);
    expect(replay(engine, 99, {}, game.moves).at(-1)).toEqual(game.states.at(-1));
  });
});
