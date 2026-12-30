// FreeCell's rules, each test citing its rule number in the rules specification.
import { describe, expect, test } from 'vitest';
import { replay } from '../../src/engine/engine';
import { standardDeck } from '../../src/engine/cards';
import { createRng } from '../../src/engine/rng';
import { freecellEngine as engine, limitMessage, runLimit } from '../../src/games/freecell/engine/freecell';
import type { FreeCellState } from '../../src/games/freecell/engine/freecell';
import { manifest } from '../../src/games/freecell/manifest';
import { SolitaireSession } from '../../src/solitaire/session';
import { STUCK, WON } from './games';

const list = (text = '') => text.split(' ').filter(Boolean);
/** Columns and cells as strings, bottom card first. */
function position(over: { cells?: string; home?: Partial<FreeCellState['home']>; columns?: string[] } = {}): FreeCellState {
  const cells = list(over.cells);
  return {
    cells: [0, 1, 2, 3].map((i) => cells[i] ?? null),
    home: { S: 0, H: 0, D: 0, C: 0, ...over.home },
    columns: Array.from({ length: 8 }, (_, i) => list(over.columns?.[i])),
  };
}
const play = (state: FreeCellState, ...moves: string[]): FreeCellState =>
  moves.reduce((s, move) => {
    const applied = engine.apply(s, move);
    if (!applied.ok) throw new Error(`${move}: ${applied.reason}`);
    return applied.state;
  }, state);
const reason = (state: FreeCellState, move: string): string => {
  const applied = engine.apply(state, move);
  if (applied.ok) throw new Error(`${move} was allowed`);
  return applied.reason;
};
const at = (pile: string, index: number) => ({ pile, index });

describe('the deal', () => {
  const state = engine.create(42, {});
  test('F1: one pack, eight columns, four free cells and four home piles, no stock', () => {
    expect(state.columns).toHaveLength(8);
    expect(state.cells).toEqual([null, null, null, null]);
    expect(Object.values(state.home)).toEqual([0, 0, 0, 0]);
    expect(state.columns.flat().sort()).toEqual(standardDeck().sort());
    expect(engine.piles(state).map((p) => p.id)).toEqual(['cell1', 'cell2', 'cell3', 'cell4', 'fS', 'fH', 'fD', 'fC', 'c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8']);
  });
  test('F2: dealt face up, left to right and round again: 7 7 7 7 6 6 6 6', () => {
    expect(state.columns.map((c) => c.length)).toEqual([7, 7, 7, 7, 6, 6, 6, 6]);
    const deck = createRng(42).shuffle(standardDeck());
    deck.forEach((card, i) => expect(state.columns[i % 8]![Math.floor(i / 8)]).toBe(card));
    expect(engine.piles(state).every((p) => p.cards.every((c) => c.faceUp))).toBe(true);
  });
});

describe('moves', () => {
  test('F3: only end cards and cards in cells can be played', () => {
    const s = position({ cells: '9C', columns: ['KS 2H 5D'] });
    expect(engine.grab(s, at('cell1', 0))).toEqual({ ok: true, count: 1 });
    expect(engine.grab(s, at('c1', 2))).toEqual({ ok: true, count: 1 });
    // Not a run: the Two under the Five is out of reach.
    expect(engine.grab(s, at('c1', 1))).toMatchObject({ ok: false, reason: expect.stringContaining('together') });
  });
  test('F4: home piles go up in suit from the Ace, one card at a time, from a column or a cell', () => {
    const s = position({ cells: '2H', columns: ['AH', '3S 2D'] });
    expect(reason(s, 'cell1>f')).toContain('needs the Ace');
    expect(play(s, 'c1>f', 'cell1>f').home.H).toBe(2);
    expect(reason(position({ home: { H: 1 }, columns: ['3C 2H'] }), 'c1>f:2')).toContain('one at a time');
    expect(reason(position({ columns: ['2S'] }), 'c1>f')).toContain('Spades');
  });
  test('F5: columns go down in alternating colour, and nothing goes on an Ace', () => {
    const s = position({ columns: ['7H', '8S', '8D', 'AS', '9C'] });
    expect(play(s, 'c1>c2').columns[1]).toEqual(['8S', '7H']);
    expect(reason(s, 'c1>c3')).toBe('The Seven of Hearts needs a black Eight to go on.');
    expect(reason(s, 'c1>c5')).toContain('black Eight');
    expect(reason(s, 'c1>c4')).toBe('Nothing goes on an Ace.');
  });
  test('F6: an empty column takes any card, or a run', () => {
    const s = position({ cells: '4D', columns: ['KS 5H', '', 'KD 9S 8H'] });
    expect(play(s, 'c1>c2').columns[1]).toEqual(['5H']);
    expect(play(s, 'cell1>c2').columns[1]).toEqual(['4D']);
    expect(play(s, 'c3>c2:2').columns[1]).toEqual(['9S', '8H']);
  });
  test('F7: an empty cell takes one end card; a full one takes nothing', () => {
    const s = position({ cells: '4D', columns: ['KS 9S 8H'] });
    expect(play(s, 'c1>cell2').cells[1]).toBe('8H');
    expect(reason(s, 'c1>cell1')).toContain('already holding');
    expect(reason(s, 'c1>cell2:2')).toContain('just one card');
  });
  test('F8: cards that are home stay there', () => {
    const s = position({ home: { H: 5 }, columns: ['6S'] });
    expect(engine.grab(s, at('fH', 4))).toEqual({ ok: false, reason: 'Cards that are home stay there.' });
    expect(engine.targets(s, at('fH', 4))).toEqual([]);
    expect(engine.apply(s, 'fH>c1').ok).toBe(false);
  });
  test('G8: empty places can’t be swapped', () => {
    expect(reason(position({ columns: ['9S 8H', ''] }), 'c1>c2:2')).toContain('swap one empty column');
    expect(reason(position({ cells: '9S' }), 'cell1>cell2')).toContain('already in a free cell');
  });
  test('G4: a refusal changes nothing', () => {
    const s = position({ columns: ['7H', '8D'] });
    const before = structuredClone(s);
    engine.apply(s, 'c1>c2');
    expect(s).toEqual(before);
  });
});

describe('runs (F9)', () => {
  // A King-down run in alternating colours; its last n cards are the run being moved.
  const RUN = list('KS QH JS TH 9S 8H 7S 6H 5S 4H 3S 2H AS');
  // Cards that fit nothing in the run, to fill up columns and cells.
  const FILL = list('KC KD QC QD JC JD TC TD');

  /**
   * E empty cells, C empty columns besides the destination, a run of n cards in column 1 on a card
   * it doesn't fit, and in column 2 either the card the run goes on or nothing.
   */
  function table(E: number, C: number, n: number, intoEmpty = false): { s: FreeCellState; move: string } {
    const run = RUN.slice(13 - n);
    const onto = intoEmpty || n === 13 ? '' : RUN[12 - n]!.replace(/.$/, (suit) => (suit === 'S' ? 'C' : 'D'));
    const fill = [...FILL, '7C', '7D', '6C', '6D', '5C', '5D'].filter((card) => card !== onto);
    const columns = [['9D', ...run].join(' '), onto];
    while (columns.length < 8 - C) columns.push(fill.pop()!);
    const cells = fill.slice(0, 4 - E).join(' ');
    return { s: position({ cells, columns }), move: `c1>c2${n > 1 ? `:${n}` : ''}` };
  }

  test.each([
    [0, 0, 1],
    [1, 0, 2],
    [2, 0, 3],
    [4, 0, 5],
    [2, 1, 6],
    [4, 1, 10],
    [4, 2, 20],
  ])('F9 table: %i empty cells and %i empty columns move at most %i', (E, C, most) => {
    expect(runLimit(E, C)).toBe(most);
    const n = Math.min(most, 12); // no run in one pack is longer than what fits on a King
    const allowed = table(E, C, n);
    const after = play(allowed.s, allowed.move);
    expect(after.columns[1]!.slice(-n)).toEqual(RUN.slice(13 - n));
    expect(after.columns[0]).toEqual(['9D']);
    if (most < 12) {
      const over = table(E, C, most + 1);
      expect(reason(over.s, over.move)).toBe(limitMessage(over.s, 1));
      expect(engine.targets(over.s, at('c1', 1)).some((t) => t.pile === 'c2')).toBe(false);
    }
  });

  test('F9 destination a card: an empty column elsewhere counts in full', () => {
    const { s, move } = table(2, 1, 6);
    expect(engine.apply(s, move).ok).toBe(true);
  });
  test('F9 destination an empty column: that column doesn’t count', () => {
    // The example in the rules: 2 empty cells and 1 empty column.
    const three = table(2, 0, 3, true);
    expect(play(three.s, three.move).columns[1]).toHaveLength(3);
    const four = table(2, 0, 4, true);
    expect(reason(four.s, four.move)).toBe('You can move 3 cards into an empty column at the moment, because 2 free cells are empty.');
    // With a second empty column, that one counts.
    const six = table(2, 1, 6, true);
    expect(engine.apply(six.s, six.move).ok).toBe(true);
    const seven = table(2, 1, 7, true);
    expect(engine.apply(seven.s, seven.move).ok).toBe(false);
  });
  test('F9: a refusal says how many can move now, and why', () => {
    const two = table(2, 0, 4);
    expect(reason(two.s, two.move)).toBe('You can move 3 cards at the moment, because 2 free cells are empty.');
    const none = table(0, 0, 2);
    expect(reason(none.s, none.move)).toBe('You can move only 1 card at the moment, because no free cells or columns are empty.');
    const column = table(0, 1, 3);
    expect(reason(column.s, column.move)).toBe('You can move 2 cards at the moment, because 1 column is empty.');
    const both = table(2, 1, 7);
    expect(reason(both.s, both.move)).toBe('You can move 6 cards at the moment, because 2 free cells and 1 column are empty.');
    // The same words for a drag that is let go there, and for a tap with nowhere to go.
    expect(engine.whyNot(two.s, at('c1', 1), 'c2')).toBe(reason(two.s, two.move));
    expect(engine.nowhere(two.s, at('c1', 1))).toBe(reason(two.s, two.move));
  });
  test('F9: a run is one move and one undo', () => {
    const { s, move } = table(4, 0, 5);
    const session = SolitaireSession.resume(engine, 1, {}, { moves: [], state: s, touched: false });
    expect(session.play(move).ok).toBe(true);
    expect(session.moveCount).toBe(1);
    expect(session.undo()).toBe(true);
    expect(session.state).toEqual(s);
  });
});

describe('a tap (the first target)', () => {
  const best = (s: FreeCellState, pile: string, index: number) => engine.targets(s, at(pile, index))[0]?.move;
  test('home first', () => {
    expect(best(position({ home: { H: 2 }, columns: ['3H', '4S'] }), 'c1', 0)).toBe('c1>f');
  });
  test('a matching card before a free cell or an empty column', () => {
    expect(best(position({ columns: ['KD 7H', '8S', ''] }), 'c1', 1)).toBe('c1>c2');
    expect(best(position({ cells: '7H', columns: ['8S'] }), 'cell1', 0)).toBe('cell1>c1');
  });
  test('a free cell before an empty column, for one ordinary card', () => {
    expect(best(position({ columns: ['KD 7H', ''] }), 'c1', 1)).toBe('c1>cell1');
  });
  test('an empty column for a King or a run', () => {
    expect(best(position({ columns: ['2D KS', ''] }), 'c1', 1)).toBe('c1>c2');
    expect(best(position({ columns: ['2D 9S 8H', ''] }), 'c1', 1)).toBe('c1>c2:2');
  });
  test('sideways to the other matching card rather than filling a cell', () => {
    expect(best(position({ columns: ['8S 7H', '8C'] }), 'c1', 1)).toBe('c1>c2');
    expect(best(position({ home: { S: 7 }, columns: ['8S 7H', '8C'] }), 'c1', 1)).toBe('c1>c2');
  });
  test('every empty cell lights up', () => {
    const piles = engine.targets(position({ cells: '2C', columns: ['KD 7H'] }), at('c1', 1)).map((t) => t.pile);
    expect(piles.filter((p) => p.startsWith('cell'))).toEqual(['cell2', 'cell3', 'cell4']);
  });
});

describe('the end', () => {
  test('F10: nothing goes home by itself', () => {
    const s = position({ columns: ['AH', '9S 8H', '9C'] });
    expect(play(s, 'c2>c3:1').columns[0]).toEqual(['AH']);
  });
  test('F11: won when all 52 are home; the recorded game is', () => {
    const states = replay(engine, WON.seed, {}, WON.moves);
    expect(engine.outcome(states.at(-1)!)).toEqual({ won: true });
    expect(engine.outcome(states.at(-2)!)).toBeNull();
    expect(WON.moves.some((move) => move.includes(':'))).toBe(true);
  });
  test('F12: Finish is offered once no card lies on a lower one, and each card is a move', () => {
    const ready = position({ home: { S: 10, H: 12, D: 13, C: 13 }, columns: ['KS QS', 'KH'], cells: 'JS' });
    expect(engine.finish(ready)).toEqual(['cell1>f', 'c1>f', 'c1>f', 'c2>f']);
    expect(engine.outcome(play(ready, ...engine.finish(ready)!))).toEqual({ won: true });
    expect(engine.finish(position({ home: { S: 11, H: 13, D: 13, C: 13 }, columns: ['QS KS'] }))).toBeNull();
    expect(engine.finish(engine.create(1, {}))).toBeNull();
  });
  // Kings and Queens in the cells and nothing able to move.
  const dead = { cells: 'KS KH KD KC', columns: ['2S 9S', '3S 9C', '4S 7S', '5S 7C', '6S 5C', '8S 3C', 'TS JS', 'TC JC'] };
  test('F13: stuck only when there is no legal move at all', () => {
    expect(engine.legalMoves(position(dead))).toEqual([]);
    expect(engine.stuck(position(dead))).toBe(true);
    expect(engine.hint(position(dead))).toBeNull();
    // A free cell is a move, however unhelpful.
    expect(engine.stuck(position({ ...dead, cells: 'KS KH KD' }))).toBe(false);
    expect(engine.stuck(position({ ...dead, home: { C: 2 } }))).toBe(false);
  });
  test('F13: a recorded game ends stuck, and not before', () => {
    const states = replay(engine, STUCK.seed, {}, STUCK.moves);
    expect(states.map((s) => engine.stuck(s)).indexOf(true)).toBe(states.length - 1);
  });
  test('F14: no points; wins, fewest moves and fastest time, and no options', () => {
    expect(manifest.options).toEqual([]);
    expect(manifest.measures.map((m) => [m.key, m.winsOnly])).toEqual([['moves', true], ['seconds', true]]);
    expect(manifest.settingKey({})).toBe('standard');
  });
});

describe('hints', () => {
  /** Follow hints until the game ends, there is no move to suggest, or it is clearly going round. */
  function follow(seed: number): { won: boolean; steps: number } {
    let state = engine.create(seed, {});
    const seen = new Set<string>();
    for (let steps = 0; steps < 400; steps++) {
      if (engine.outcome(state)) return { won: true, steps };
      const move = engine.hint(state)?.move;
      if (!move) return { won: false, steps };
      const key = JSON.stringify(state);
      expect(seen.has(key), `seed ${seed} came back to a position after ${steps} moves`).toBe(false);
      seen.add(key);
      state = play(state, move);
    }
    throw new Error(`seed ${seed} never ended`);
  }
  test('following them wins most deals and never goes round in circles', () => {
    let wins = 0;
    for (let seed = 1; seed <= 30; seed++) if (follow(seed).won) wins++;
    expect(wins).toBeGreaterThanOrEqual(27);
  }, 120_000);
  test('they don’t go round after moves of the player’s own', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const random = createRng(seed * 31);
      let state = engine.create(seed, {});
      for (let i = 0; i < 25 && !engine.stuck(state); i++) state = play(state, random.pick(engine.legalMoves(state)));
      const seen = new Set<string>();
      for (let steps = 0; steps < 400 && !engine.outcome(state) && !engine.stuck(state); steps++) {
        const move = engine.hint(state)!.move;
        if (!move) break;
        const key = JSON.stringify(state);
        expect(seen.has(key), `seed ${seed}`).toBe(false);
        seen.add(key);
        state = play(state, move);
      }
    }
  }, 120_000);
  test('they say what to do in words', () => {
    expect(engine.hint(position({ home: { S: 12, H: 13, D: 13, C: 13 }, columns: ['KS'] }))!.text).toBe('Move the King of Spades home.');
  });
});
