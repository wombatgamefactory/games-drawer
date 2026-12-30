// Pyramid's rules, each test citing its rule number in the rules specification.
import { describe, expect, test } from 'vitest';
import { replay } from '../../src/engine/engine';
import { standardDeck, valueOf } from '../../src/engine/cards';
import { createRng } from '../../src/engine/rng';
import {
  PLACES, availablePiles, cardsLeft, chosenWords, coversOf, pyramidEngine as engine, redealsLeft, removals,
} from '../../src/games/pyramid/engine/pyramid';
import type { PyramidState } from '../../src/games/pyramid/engine/pyramid';
import { stuckMessage } from '../../src/games/pyramid/index';
import { manifest } from '../../src/games/pyramid/manifest';
import { SolitaireSession } from '../../src/solitaire/session';
import { STUCK, WON } from './games';

const list = (text = '') => text.split(' ').filter(Boolean);
/** `cards` fills places by name: { 'p7-1': '9H' }. Stock and waste have the top card last. */
function position(over: { cards?: Record<string, string>; stock?: string; waste?: string; redeals?: number; redealsUsed?: number } = {}): PyramidState {
  return {
    redeals: over.redeals ?? 2,
    redealsUsed: over.redealsUsed ?? 0,
    pyramid: PLACES.map(({ id }) => over.cards?.[id] ?? null),
    stock: list(over.stock),
    waste: list(over.waste),
    gone: [],
  };
}
const play = (state: PyramidState, ...moves: string[]): PyramidState =>
  moves.reduce((s, move) => {
    const applied = engine.apply(s, move);
    if (!applied.ok) throw new Error(`${move}: ${applied.reason}`);
    return applied.state;
  }, state);
const reason = (state: PyramidState, move: string): string => {
  const applied = engine.apply(state, move);
  if (applied.ok) throw new Error(`${move} was allowed`);
  return applied.reason;
};
const at = (pile: string, index = 0) => ({ pile, index });

describe('the deal', () => {
  const state = engine.create(42, { redeals: '2' });
  const deck = createRng(42).shuffle(standardDeck());
  test('P1: one pack, Ace 1 to King 13', () => {
    expect([...state.pyramid, ...state.stock].sort()).toEqual(standardDeck().sort());
    expect(['AS', 'TS', 'JS', 'QS', 'KS'].map(valueOf)).toEqual([1, 10, 11, 12, 13]);
  });
  test('P2: seven rows dealt from the top, left to right, each card covered by the two below', () => {
    expect(PLACES.map((p) => p.row)).toEqual([1, 2, 3, 4, 5, 6, 7].flatMap((r) => Array<number>(r).fill(r)));
    expect(state.pyramid).toEqual(deck.slice(0, 28));
    const names = (id: string) => coversOf(PLACES.findIndex((p) => p.id === id)).map((i) => PLACES[i]!.id);
    expect(names('p1-1')).toEqual(['p2-1', 'p2-2']);
    expect(names('p4-3')).toEqual(['p5-3', 'p5-4']);
    expect(names('p7-7')).toEqual([]);
  });
  test('P3: 24 cards in the stock, only the top one face up; the second pile starts empty', () => {
    expect(state.stock).toHaveLength(24);
    expect(state.stock.at(-1)).toBe(deck[28]);
    expect(state.waste).toEqual([]);
    const stock = engine.piles(state).find((p) => p.id === 'stock')!.cards;
    expect(stock.map((c) => c.faceUp)).toEqual([...Array<boolean>(23).fill(false), true]);
  });
});

describe('moves', () => {
  test('P4: a card is free when both cards over it have gone; the top of each spare pile is free', () => {
    const s = engine.create(3, {});
    expect(availablePiles(s)).toEqual(['p7-1', 'p7-2', 'p7-3', 'p7-4', 'p7-5', 'p7-6', 'p7-7', 'stock']);
    const half = position({ cards: { 'p6-1': '2S', 'p7-2': '3S' }, waste: '4S 5S' });
    expect(availablePiles(half)).toEqual(['p7-2', 'waste']);
    expect(engine.grab(half, at('p6-1'))).toMatchObject({ ok: false, reason: 'That 2 still has a card lying on it. Take that away first.' });
    expect(engine.grab(half, at('waste', 0))).toMatchObject({ ok: false });
    expect(availablePiles(position({ cards: { 'p6-1': '2S' } }))).toEqual(['p6-1']);
  });

  test.each([
    ['pyramid and pyramid', 'p7-1', 'p7-2'],
    ['pyramid and stock', 'p7-1', 'stock'],
    ['pyramid and waste', 'p7-1', 'waste'],
    ['stock and waste', 'stock', 'waste'],
  ])('P5: %s, either way round, for every pair that makes 13', (_name, a, b) => {
    for (const [x, y] of [['A', 'Q'], ['2', 'J'], ['3', 'T'], ['4', '9'], ['5', '8'], ['6', '7']]) {
      for (const [first, second] of [[`${x}S`, `${y}H`], [`${y}S`, `${x}H`]] as const) {
        const cards: Record<string, string> = {};
        const spare = { stock: '', waste: '' };
        for (const [pile, card] of [[a, first], [b, second]] as const) {
          if (pile === 'stock' || pile === 'waste') spare[pile] = `KD ${card}`;
          else cards[pile] = card;
        }
        const s = position({ cards, ...spare });
        for (const move of [`${a}+${b}`, `${b}+${a}`]) {
          const after = play(s, move);
          expect(after.gone.sort()).toEqual([first, second].sort());
        }
        expect(engine.targets(s, at(a, a === 'stock' || a === 'waste' ? 1 : 0)).map((t) => t.pile)).toEqual([b]);
      }
    }
  });
  test('P5: a pair that doesn’t make 13 is explained', () => {
    const s = position({ cards: { 'p7-1': '9H', 'p7-2': '5S', 'p7-3': '8D' }, stock: 'AS', waste: 'KD' });
    expect(reason(s, 'p7-1+p7-2')).toBe('A 9 and a 5 make 14, not 13. The 9 needs a 4.');
    expect(engine.whyNot(s, at('p7-3'), 'stock')).toBe('An 8 and an Ace make 9, not 13. The 8 needs a 5.');
    expect(engine.whyNot(s, at('p7-1'), 'waste')).toBe('A King goes by itself: just tap it.');
    expect(chosenWords('9H')).toBe('9 chosen. Find a 4.');
    expect(chosenWords('5H')).toBe('5 chosen. Find an 8.');
    expect(chosenWords('AH')).toBe('Ace chosen. Find a Queen.');
    expect(chosenWords('2H')).toBe('2 chosen. Find a Jack.');
  });
  test('P6: a free King goes by itself, in one tap, from anywhere', () => {
    const s = position({ cards: { 'p7-1': 'KH' }, stock: '2S KS', waste: 'KD' });
    for (const pile of ['p7-1', 'stock', 'waste']) {
      expect(engine.press(s, pile)).toEqual({ ok: true, move: pile });
      expect(play(s, pile).gone).toHaveLength(1);
    }
    expect(engine.press(position({ cards: { 'p6-1': 'KH', 'p7-1': '2S' } }), 'p6-1')).toBeNull();
    expect(reason(position({ cards: { 'p7-1': '9H' } }), 'p7-1')).toContain('Only a King');
  });
  test('P7: a card can’t be paired with one it is lying on', () => {
    const s = position({ cards: { 'p6-1': '4S', 'p7-1': '9H' } });
    expect(engine.apply(s, 'p7-1+p6-1').ok).toBe(false);
    expect(reason(s, 'p7-1+p6-1')).toBe('Your 9 is lying on that 4, so they can’t pair yet. A card has to be completely free first.');
    expect(engine.targets(s, at('p7-1'))).toEqual([]);
    expect(removals(s)).toEqual([]);
  });
  test('P8: removed cards are gone, and the card beneath comes to the top', () => {
    const s = position({ cards: { 'p7-1': '9H' }, stock: '2S 4S', waste: '7D 6C' });
    const after = play(s, 'p7-1+stock', 'turn');
    expect(after.pyramid.every((c) => c === null)).toBe(true);
    expect(after.stock).toEqual([]);
    expect(after.waste).toEqual(['7D', '6C', '2S']);
    expect(engine.piles(after).find((p) => p.id === 'gone')!.cards.map((c) => c.id)).toEqual(['9H', '4S']);
  });
});

describe('the stock', () => {
  const start = position({ cards: { 'p7-1': '2H' }, stock: '5C 4C 3C' });
  test('P9: one card at a time, while there is one', () => {
    expect(play(start, 'turn').waste).toEqual(['3C']);
    expect(play(start, 'turn', 'turn').waste).toEqual(['3C', '4C']);
    expect(engine.apply(play(start, 'turn', 'turn', 'turn'), 'turn').ok).toBe(false);
  });
  test('P10: the second pile is turned over unshuffled, so the first card turned is on top again', () => {
    const s = play(start, 'turn', 'turn', 'turn', 'redeal');
    expect(s.stock).toEqual(start.stock);
    expect(s.waste).toEqual([]);
    expect(s.redealsUsed).toBe(1);
    expect(reason(start, 'redeal')).toContain('still spare cards');
  });
  test.each([
    ['0', 0],
    ['2', 2],
  ])('P10: redeals %s gives %i', (option, count) => {
    let s = engine.create(5, { redeals: option });
    let redeals = 0;
    for (let i = 0; i < 200; i++) {
      const move = s.stock.length ? 'turn' : 'redeal';
      const applied = engine.apply(s, move);
      if (!applied.ok) break;
      if (move === 'redeal') redeals++;
      s = applied.state;
    }
    expect(redeals).toBe(count);
    expect(redealsLeft(s)).toBe(0);
    expect(engine.press(s, 'spent')).toMatchObject({ ok: false, reason: expect.stringMatching(/once|trips/) });
  });
  test('P10: unlimited redeals never run out; 2 is the default', () => {
    let s = engine.create(5, { redeals: 'unlimited' });
    for (let pass = 0; pass < 8; pass++) {
      while (s.stock.length) s = play(s, 'turn');
      s = play(s, 'redeal');
    }
    expect(redealsLeft(s)).toBe(Infinity);
    expect(engine.create(5, {}).redeals).toBe(2);
    expect(manifest.options[0]!.default).toBe('2');
  });
  test('the stock: tapping an empty one goes round again', () => {
    const s = play(start, 'turn', 'turn', 'turn');
    expect(engine.press(s, 'stock')).toEqual({ ok: true, move: 'redeal' });
    expect(engine.press(start, 'stock')).toBeNull();
    expect(engine.press(start, 'turn')).toEqual({ ok: true, move: 'turn' });
  });
  test('undo goes back across a redeal exactly (G5)', () => {
    const session = SolitaireSession.start(engine, 9, { redeals: '2' });
    const states = [session.state];
    for (let i = 0; i < 24; i++) {
      session.play('turn');
      states.push(session.state);
    }
    session.play('redeal');
    session.play('turn');
    expect(session.state.redealsUsed).toBe(1);
    session.undo();
    session.undo();
    expect(session.state).toEqual(states.at(-1));
    expect(session.state.redealsUsed).toBe(0);
  });
});

describe('undo all the way (G5)', () => {
  test('a resumed game goes back move by move, across the redeal, to the deal', () => {
    const options = { redeals: WON.redeals };
    const states = replay(engine, WON.seed, options, WON.moves);
    const played = WON.moves.indexOf('redeal') + 1;
    // As the game is rebuilt from a save: by replaying its moves.
    const session = SolitaireSession.resume(engine, WON.seed, options, {
      moves: WON.moves.slice(0, played),
      state: states[played]!,
      touched: true,
    });
    for (let i = played; i > 0; i--) {
      expect(session.moveCount).toBe(i);
      expect(session.undo()).toBe(true);
      expect(session.state).toEqual(states[i - 1]);
    }
    expect(session.state).toEqual(engine.create(WON.seed, options));
    expect(session.moveCount).toBe(0);
    expect(session.canUndo).toBe(false);
  });
});

describe('the end', () => {
  test('P11: won when the pyramid is clear, whatever is left in the spare piles', () => {
    const s = position({ cards: { 'p7-1': 'KH' }, stock: '2S', waste: '3S' });
    expect(engine.outcome(s)).toBeNull();
    expect(engine.outcome(play(s, 'p7-1'))).toEqual({ won: true });
    const states = replay(engine, WON.seed, { redeals: WON.redeals }, WON.moves);
    expect(engine.outcome(states.at(-1)!)).toEqual({ won: true });
    expect(states.at(-1)!.redealsUsed).toBeGreaterThan(0);
  });
  // A 2 that only a Jack can take.
  const two = { cards: { 'p7-1': '2H' } };
  test('P12: not stuck while a turn still to come gives a pair', () => {
    expect(engine.stuck(position({ ...two, stock: 'JS 4C 5C', redeals: 0 }))).toBe(false);
    expect(engine.stuck(position({ ...two, stock: '6S 4C 5C', redeals: 0 }))).toBe(true);
  });
  test('P12: looks through every redeal still allowed', () => {
    // The Jack has been passed over: only going round again brings it back.
    const passed = { ...two, waste: 'JS 4C', stock: '' };
    expect(engine.stuck(position({ ...passed, redeals: 2 }))).toBe(false);
    expect(engine.stuck(position({ ...passed, redeals: -1, redealsUsed: 50 }))).toBe(false);
    expect(engine.stuck(position({ ...passed, redeals: 0 }))).toBe(true);
    expect(engine.stuck(position({ ...passed, redeals: 2, redealsUsed: 2 }))).toBe(true);
  });
  test('P12: two spare cards can meet on a later trip', () => {
    // Turning the 6 brings the 7 to the top of the stock beside it.
    expect(engine.stuck(position({ ...two, stock: '4C 7C 6S', redeals: 0 }))).toBe(false);
    // Here they meet only after going round: the 7 is turned last and the 6 first.
    expect(engine.stuck(position({ ...two, stock: '7C 4C 6S', redeals: 0 }))).toBe(true);
    expect(engine.stuck(position({ ...two, stock: '', waste: '6S 4C 7C', redeals: 1 }))).toBe(true);
  });
  test('P12: with no limit, going round once without a pair is stuck', () => {
    expect(engine.stuck(position({ ...two, stock: '4C 5C 3D', redeals: -1 }))).toBe(true);
    expect(engine.hint(position({ ...two, stock: '4C 5C 3D', redeals: -1 }))).toBeNull();
  });
  test('P12: a recorded game ends stuck, and not before', () => {
    const states = replay(engine, STUCK.seed, { redeals: STUCK.redeals }, STUCK.moves);
    expect(states.map((s) => engine.stuck(s)).indexOf(true)).toBe(states.length - 1);
    expect(cardsLeft(states.at(-1)!)).toBeGreaterThan(0);
  });
  test('P12: the notice says how many were left, warmly', () => {
    expect(stuckMessage(3)).toContain('So close. You cleared 25 of the 28 pyramid cards, with just 3 left.');
    expect(stuckMessage(11)).toContain('Well played. You cleared 17 of the 28 pyramid cards, with 11 left.');
    expect(stuckMessage(28)).toContain('all 28');
  });
  test('P13: cards left, then fewest moves and fastest win, kept for each redeal choice', () => {
    expect(manifest.measures.map((m) => [m.key, m.better, m.winsOnly])).toEqual([
      ['cardsLeft', 'lower', false],
      ['moves', 'lower', true],
      ['seconds', 'lower', true],
    ]);
    expect(['0', '2', 'unlimited'].map((redeals) => manifest.settingKey({ redeals }))).toEqual(['redeals-0', 'redeals-2', 'redeals-unlimited']);
    expect(cardsLeft(engine.create(1, {}))).toBe(28);
  });
});

describe('hints', () => {
  test.each(['0', '2', 'unlimited'])('following them with redeals %s always comes to an end', (redeals) => {
    let wins = 0;
    for (let seed = 1; seed <= 40; seed++) {
      let state = engine.create(seed, { redeals });
      const seen = new Set<string>();
      while (!engine.outcome(state) && !engine.stuck(state)) {
        const key = JSON.stringify({ ...state, redealsUsed: state.redeals < 0 ? 0 : state.redealsUsed });
        expect(seen.has(key), `seed ${seed} came back to a position`).toBe(false);
        seen.add(key);
        state = play(state, engine.hint(state)!.move!);
      }
      if (engine.outcome(state)) wins++;
    }
    // Once through the spare cards, hardly any deal can be cleared.
    if (redeals !== '0') expect(wins).toBeGreaterThan(10);
  }, 120_000);
  test('they don’t go round after moves of the player’s own', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const random = createRng(seed * 13);
      let state = engine.create(seed, { redeals: 'unlimited' });
      for (let i = 0; i < 20 && !engine.stuck(state) && !engine.outcome(state); i++) state = play(state, random.pick(engine.legalMoves(state)));
      let count = 0;
      while (!engine.outcome(state) && !engine.stuck(state)) {
        state = play(state, engine.hint(state)!.move!);
        expect(++count, `seed ${seed}`).toBeLessThan(400);
      }
    }
  }, 120_000);
});
