// Klondike's rules, each test citing its rule number in the rules specification.
import { describe, expect, test } from 'vitest';
import { replay } from '../../src/engine/engine';
import { klondikeEngine as engine, reachableWaste } from '../../src/games/klondike/engine/klondike';
import type { KlondikeState } from '../../src/games/klondike/engine/klondike';
import { manifest } from '../../src/games/klondike/manifest';
import { STUCK, WON_DRAW_1, WON_DRAW_3 } from './games';

/** Columns as "down cards|up cards", bottom first: "3S 4H|9C 8D". */
function position(over: { draw?: 1 | 3; stock?: string; waste?: string; home?: Partial<KlondikeState['home']>; columns?: string[] } = {}): KlondikeState {
  const list = (text = '') => text.split(' ').filter(Boolean);
  return {
    draw: over.draw ?? 1,
    stock: list(over.stock),
    waste: list(over.waste),
    home: { S: 0, H: 0, D: 0, C: 0, ...over.home },
    columns: Array.from({ length: 7 }, (_, i) => {
      const [down, up] = (over.columns?.[i] ?? '|').split('|');
      return { down: list(down), up: list(up) };
    }),
  };
}
const play = (state: KlondikeState, ...moves: string[]): KlondikeState =>
  moves.reduce((s, move) => {
    const applied = engine.apply(s, move);
    if (!applied.ok) throw new Error(`${move}: ${applied.reason}`);
    return applied.state;
  }, state);
const reason = (state: KlondikeState, move: string): string => {
  const applied = engine.apply(state, move);
  if (applied.ok) throw new Error(`${move} was allowed`);
  return applied.reason;
};

describe('the deal', () => {
  const state = engine.create(42, { draw: '1' });
  test('K1, K2: columns of 1 to 7 with the last card up, 24 in the stock, the rest empty', () => {
    expect(state.columns.map((c) => c.down.length)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(state.columns.every((c) => c.up.length === 1)).toBe(true);
    expect(state.stock).toHaveLength(24);
    expect(state.waste).toEqual([]);
    expect(Object.values(state.home)).toEqual([0, 0, 0, 0]);
  });
  test('K2: dealt row by row', () => {
    const { columns } = state;
    const all = columns.map((c) => [...c.down, ...c.up]);
    // The first seven cards dealt are the bottom row, the 28th the end of column 7, the 29th the top of the stock.
    const order = [...all.map((c) => c[0]), ...all.slice(1).map((c) => c[1])];
    expect(new Set([...order]).size).toBe(13);
    expect(engine.create(42, { draw: '3' }).columns).toEqual(columns);
  });
  test('K11: Draw 1 is the default', () => {
    expect(engine.create(1, {}).draw).toBe(1);
    expect(manifest.options[0]!.default).toBe('1');
  });
});

describe('moves', () => {
  test('K3: foundations go up in suit from the Ace, from a column or the waste, one card at a time', () => {
    const s = position({ waste: 'AH', columns: ['|2H', '|3S 2D'] });
    expect(reason(s, 'c1>f')).toContain('needs the Ace');
    expect(play(s, 'w>f', 'c1>f').home.H).toBe(2);
    expect(reason(s, 'c2>f:2')).toContain('one at a time');
    expect(reason(position({ home: { H: 1 }, columns: ['|2S'] }), 'c1>f')).toContain('Spades');
  });
  test('K4: columns go down in alternating colours', () => {
    const s = position({ columns: ['|7H', '|8S', '|8D', '|9C', '|AS', '|2D'] });
    expect(play(s, 'c1>c2').columns[1]!.up).toEqual(['8S', '7H']);
    expect(reason(s, 'c1>c3')).toBe('The Seven of Hearts needs a black Eight to go on.');
    expect(reason(s, 'c1>c4')).toContain('black Eight');
    expect(reason(s, 'c6>c5')).toBe('Nothing goes on an Ace.');
  });
  test('K5: any part of a face-up run moves as one, however long', () => {
    const s = position({ columns: ['5C|TH 9S 8H 7S', '|TD', '|JS'] });
    expect(play(s, 'c1>c2:3').columns[1]!.up).toEqual(['TD', '9S', '8H', '7S']);
    expect(play(s, 'c1>c3:4').columns[2]!.up).toHaveLength(5);
    expect(engine.apply(s, 'c1>c3:5').ok).toBe(false);
  });
  test('K6: only a King, with or without cards on it, fills an empty column', () => {
    const s = position({ columns: ['|QH', '5C|KS QD', '|'] });
    expect(reason(s, 'c1>c3')).toBe('Only a King can start an empty column.');
    expect(play(s, 'c2>c3:2').columns[2]!.up).toEqual(['KS', 'QD']);
    expect(play(position({ waste: 'KD' }), 'w>c1').columns[0]!.up).toEqual(['KD']);
  });
  test('K7: only the top waste card can be played', () => {
    const s = position({ waste: 'AH AS', columns: ['|9H'] });
    expect(engine.grab(s, { pile: 'waste', index: 0 })).toMatchObject({ ok: false });
    expect(engine.grab(s, { pile: 'waste', index: 1 })).toEqual({ ok: true, count: 1 });
    expect(play(s, 'w>f').home).toMatchObject({ S: 1, H: 0 });
  });
  test('K8: a foundation card may come back down, but a single tap won’t do it', () => {
    const s = position({ home: { H: 5 }, columns: ['|6S'] });
    const back = play(s, 'fH>c1');
    expect(back.home.H).toBe(4);
    expect(back.columns[0]!.up).toEqual(['6S', '5H']);
    expect(engine.targets(s, { pile: 'fH', index: 4 })).toEqual([{ pile: 'c1', move: 'fH>c1', dragOnly: true }]);
  });
  test('K9: an uncovered card turns over as part of the same move', () => {
    const s = position({ columns: ['3D 4C|7H', '|8S'] });
    expect(play(s, 'c1>c2').columns[0]).toEqual({ down: ['3D'], up: ['4C'] });
  });
  test('G8: a whole column can’t move to an empty one', () => {
    const s = position({ columns: ['|KS QH', '|'] });
    expect(reason(s, 'c1>c2:2')).toContain('swap one empty column');
    expect(engine.targets(s, { pile: 'c1', index: 0 })).toEqual([]);
  });
  test('G4: a refusal changes nothing', () => {
    const s = position({ columns: ['|7H', '|8D'] });
    const before = structuredClone(s);
    engine.apply(s, 'c1>c2');
    expect(s).toEqual(before);
  });
});

describe('the stock', () => {
  test('K10: Draw 1 turns one card, Draw 3 three with the last on top', () => {
    expect(play(position({ stock: '3C 2C AC' }), 'stock').waste).toEqual(['AC']);
    expect(play(position({ draw: 3, stock: '5C 4C 3C 2C AC' }), 'stock').waste).toEqual(['AC', '2C', '3C']);
    expect(play(position({ draw: 3, stock: '5C 4C 3C 2C AC' }), 'stock', 'stock').waste).toEqual(['AC', '2C', '3C', '4C', '5C']);
  });
  test('K12: an empty stock is refilled in the same order, as often as wanted, in one move', () => {
    const start = position({ draw: 3, stock: '5C 4C 3C 2C AC' });
    let s = play(start, 'stock', 'stock');
    for (let pass = 0; pass < 10; pass++) {
      s = play(s, 'stock');
      expect(s.stock).toEqual(start.stock);
      expect(s.waste).toEqual([]);
      s = play(s, 'stock', 'stock');
    }
    expect(reason(position(), 'stock')).toBe('There are no spare cards left.');
  });
});

describe('the end', () => {
  test('K13: recorded games are won, in both options', () => {
    for (const game of [WON_DRAW_1, WON_DRAW_3]) {
      const states = replay(engine, game.seed, { draw: game.draw }, game.moves);
      expect(engine.outcome(states.at(-1)!)).toEqual({ won: true });
      expect(engine.outcome(states.at(-2)!)).toBeNull();
    }
  });
  test('K14: Finish is offered only with nothing face down and no spare cards, and each card is a move', () => {
    const ready = position({ home: { S: 11, H: 12, D: 12, C: 11 }, columns: ['|KH QS', '|KD QC', '|KS', '|KC'] });
    expect(engine.finish(ready)).toHaveLength(6);
    expect(engine.finish({ ...ready, waste: ['KC'] })).toBeNull();
    expect(engine.finish({ ...ready, stock: ['KC'] })).toBeNull();
    expect(engine.finish({ ...ready, columns: ready.columns.map((c, i) => (i === 0 ? { down: ['2C'], up: c.up } : c)) })).toBeNull();
    expect(engine.outcome(play(ready, ...engine.finish(ready)!))).toEqual({ won: true });
  });
});

describe('stuck (K15)', () => {
  // Nothing fits anything: even ranks of one colour.
  const dead = ['3C|8S', '5C|8C', '7C|TS', '9C|TC', '3S|6S', '5S|6C', '7S|QS'];
  test('nothing helpful is stuck', () => {
    expect(engine.stuck(position({ columns: dead }))).toBe(true);
    expect(engine.hint(position({ columns: dead }))).toBeNull();
  });
  test('1: a card that turning the stock can reach, however far off', () => {
    expect(engine.stuck(position({ stock: '7H 4S', columns: dead }))).toBe(false);
    expect(engine.stuck(position({ stock: '4C 4S', columns: dead }))).toBe(true);
    // Draw 3 reaches every third card and the last: the 7H here is second of three.
    expect(engine.stuck(position({ draw: 3, stock: '4C 7H 4S', columns: dead }))).toBe(true);
    expect(engine.stuck(position({ draw: 3, stock: '7H 4C 4S', columns: dead }))).toBe(false);
  });
  test('1: reachable cards count from the present place in the pack and after going round', () => {
    const s = position({ draw: 3, stock: '9H 8H 7H 6H', waste: 'AH 2H' });
    // Now 2H; then 6H 7H 8H gives 8H; then 9H; round again AH 2H 6H gives 6H; then 9H.
    expect(reachableWaste(s).map((r) => r.card)).toEqual(['2H', '8H', '9H', '6H']);
  });
  test('2: an end card that can go to the top', () => {
    expect(engine.stuck(position({ home: { S: 7 }, columns: dead }))).toBe(false);
  });
  test('3: a move that turns a card over', () => {
    expect(engine.stuck(position({ columns: ['3C|7H', ...dead.slice(1)] }))).toBe(false);
  });
  test('4: a move that empties a column, when a King is waiting for the space', () => {
    // No black Six, so that nothing can come onto the Seven instead.
    const emptying = ['|7H', '5C|8C', '7C|TS', '9C|TC', '3S|4S', '5S|4C', '7S|QS'];
    // No King anywhere: the empty column would be no use to anyone.
    expect(engine.stuck(position({ columns: emptying }))).toBe(true);
    expect(engine.hint(position({ columns: emptying }))).toBeNull();
    // A King in the spare cards, or one lying on face-down cards.
    expect(engine.stuck(position({ stock: 'KD', columns: emptying }))).toBe(false);
    expect(engine.stuck(position({ columns: [...emptying.slice(0, 6), '7S|KD'] }))).toBe(false);
    // But not from an empty column to another (G8).
    expect(engine.stuck(position({ columns: ['|KS', '|', ...dead.slice(2)] }))).toBe(true);
  });
  test('5: a move that exposes a card for the top', () => {
    const columns = ['|8S 7H', '3C|8C', '7C|TS', '9C|TC', '5S|QC', '5D|4S', '7S|QS'];
    expect(engine.stuck(position({ home: { S: 7 }, columns }))).toBe(false);
    expect(engine.stuck(position({ home: { S: 2 }, columns }))).toBe(true);
  });
  test('6: a card brought down from the top piles counts when it leads somewhere (K8)', () => {
    // The Seven of Hearts can come down onto a black Eight, and then a black Six can leave its column.
    const s = position({ home: { H: 7 }, columns: dead });
    expect(engine.stuck(s)).toBe(false);
    expect(engine.hint(s)).toMatchObject({ move: expect.stringMatching(/^fH>c/), why: 'It opens up a way on.' });
    // A Queen could only go on a black King, and none is showing.
    expect(engine.stuck(position({ home: { H: 12 }, columns: dead }))).toBe(true);
  });
  test('a recorded game ends stuck, and not before', () => {
    const states = replay(engine, STUCK.seed, { draw: STUCK.draw }, STUCK.moves);
    expect(states.map((s) => engine.stuck(s)).indexOf(true)).toBe(states.length - 1);
  });
});

describe('hints', () => {
  test('following hints never goes round in circles', () => {
    let wins = 0;
    for (let seed = 1; seed <= 60; seed++) {
      let state = engine.create(seed, { draw: '1' });
      let count = 0;
      while (!engine.outcome(state) && !engine.stuck(state)) {
        state = play(state, engine.hint(state)!.move!);
        expect(++count, `seed ${seed}`).toBeLessThan(400);
      }
      if (engine.outcome(state)) wins++;
    }
    expect(wins).toBeGreaterThan(5);
  });
  test('they say what to do in words', () => {
    expect(engine.hint(position({ columns: ['3C|7H 6S', '|8S'] }))!.text).toBe('Move the red Seven and the cards on it onto the Eight of Spades.');
    expect(engine.hint(position({ waste: 'AS' }))!.text).toBe('Move the Ace of Spades to its suit pile.');
  });
});

test('K16: records are kept for moves and time, per draw option', () => {
  expect(manifest.measures.map((m) => m.key)).toEqual(['moves', 'seconds']);
  expect(manifest.settingKey({ draw: '1' })).toBe('draw-1');
  expect(manifest.settingKey({ draw: '3' })).toBe('draw-3');
});
