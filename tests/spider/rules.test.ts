// Spider's rules, each test citing its rule number in the rules specification.
import { describe, expect, test } from 'vitest';
import { replay } from '../../src/engine/engine';
import { isHelpful, scoreOf, spiderEngine as engine } from '../../src/games/spider/engine/spider';
import type { SpiderState } from '../../src/games/spider/engine/spider';
import { spiderLayout } from '../../src/games/spider/layout';
import { manifest } from '../../src/games/spider/manifest';
import { completedRuns, countsText } from '../../src/games/spider/view';
import { SolitaireSession } from '../../src/solitaire/session';
import { describeSpace, solveLayout } from '../../src/table/layout';
import { WON_ONE_SUIT } from './games';

const list = (text = '') => text.split(' ').filter(Boolean);
/** "KS QS ... " for a suit from `high` down to `low`. */
const run = (suit: string, high = 'K', low = 'A') => {
  const ranks = 'KQJT98765432A';
  return [...ranks.slice(ranks.indexOf(high), ranks.indexOf(low) + 1)].map((rank) => `${rank}${suit}`).join(' ');
};

/** Columns as "down cards|up cards", bottom first: "3S 4H|9C 8D". Columns left out are empty. */
function position(over: { stock?: string; done?: number; columns?: string[] } = {}): SpiderState {
  return {
    suits: 4,
    moves: 0,
    stock: list(over.stock),
    done: Array.from({ length: over.done ?? 0 }, (_, i) => list(run('C')).reverse().map((card) => `${card}-d${i}`)),
    columns: Array.from({ length: 10 }, (_, i) => {
      const [down, up] = (over.columns?.[i] ?? '|').split('|');
      return { down: list(down), up: list(up) };
    }),
  };
}
/** Ten columns that nothing can be moved between: one card each, all of one rank. */
const apart = Array.from({ length: 10 }, (_, i) => `|5S-${i}`);
const filled = (...first: string[]) => [...first, ...apart.slice(first.length)];

const play = (state: SpiderState, ...moves: string[]): SpiderState =>
  moves.reduce((s, move) => {
    const applied = engine.apply(s, move);
    if (!applied.ok) throw new Error(`${move}: ${applied.reason}`);
    return applied.state;
  }, state);
const reason = (state: SpiderState, move: string): string => {
  const applied = engine.apply(state, move);
  if (applied.ok) throw new Error(`${move} was allowed`);
  return applied.reason;
};

describe('the deal', () => {
  test('S1, S3: ten columns, 54 cards dealt across, only the end card up, 50 in the stock', () => {
    const state = engine.create(7, { suits: '1' });
    expect(state.columns.map((c) => c.down.length + c.up.length)).toEqual([6, 6, 6, 6, 5, 5, 5, 5, 5, 5]);
    expect(state.columns.every((c) => c.up.length === 1)).toBe(true);
    expect(state.stock).toHaveLength(50);
    expect(state.done).toEqual([]);
    expect(engine.piles(state).filter((p) => p.id.startsWith('st')).map((p) => p.cards.length)).toEqual([10, 10, 10, 10, 10]);
  });
  test('S2: one, two or four suits, always 104 cards with their own ids, one suit by default', () => {
    for (const [suits, names] of [['1', 'S'], ['2', 'HS'], ['4', 'CDHS']] as const) {
      const cards = engine.piles(engine.create(3, { suits })).flatMap((p) => p.cards.map((c) => c.id));
      expect(cards).toHaveLength(104);
      expect(new Set(cards).size).toBe(104);
      expect([...new Set(cards.map((c) => c[1]))].sort().join('')).toBe(names);
      for (const suit of names) expect(cards.filter((c) => c[1] === suit)).toHaveLength(104 / names.length);
    }
    expect(engine.create(1, {}).suits).toBe(1);
    expect(manifest.options[0]!.default).toBe('1');
  });
});

describe('moves', () => {
  test('S4: onto any card one higher, whatever its suit; nothing goes on an Ace, a King on nothing', () => {
    const s = position({ columns: ['|6H', '|7S', '|7H', '|9C', '|AS', '|2D', '|KS', '|AD'] });
    expect(play(s, 'c1>c2').columns[1]!.up).toEqual(['7S', '6H']);
    expect(play(s, 'c1>c3').columns[2]!.up).toEqual(['7H', '6H']);
    expect(reason(s, 'c1>c4')).toBe('The Six of Hearts needs a Seven to go on.');
    expect(reason(s, 'c6>c5')).toBe('Nothing goes on an Ace.');
    expect(reason(s, 'c7>c4')).toBe('A King can only go into an empty column.');
  });
  test('S5: a run of one suit moves together, any top part of it, and a mixed one does not', () => {
    const s = position({ columns: ['|9H 8S 7S 6S', '|9D', '|8C', '|7D'] });
    expect(play(s, 'c1>c2:3').columns[1]!.up).toEqual(['9D', '8S', '7S', '6S']);
    expect(play(s, 'c1>c3:2').columns[2]!.up).toEqual(['8C', '7S', '6S']);
    expect(play(s, 'c1>c4').columns[3]!.up).toEqual(['7D', '6S']);
    expect(reason(s, 'c1>c2:4')).toContain('Only cards of one suit can move together');
    expect(engine.grab(s, { pile: 'c1', index: 0 })).toMatchObject({ ok: false, reason: expect.stringContaining('Nine of Hearts and the Eight of Spades') });
    expect(engine.grab(position({ columns: ['|9S 4S'] }), { pile: 'c1', index: 0 })).toMatchObject({ ok: false, reason: expect.stringContaining('run downwards') });
  });
  test('S6, G8: any card may fill an empty column, but a whole column may not just change places', () => {
    const s = position({ columns: ['|9H 4S', '2C|KS QS', '|7D 6D'] });
    expect(play(s, 'c1>c4').columns[3]!.up).toEqual(['4S']);
    expect(play(s, 'c2>c4:2').columns[3]!.up).toEqual(['KS', 'QS']);
    expect(reason(s, 'c3>c4:2')).toBe('That would only swap one empty column for another.');
    expect(engine.targets(s, { pile: 'c3', index: 0 })).toEqual([]);
  });
  test('S7: an uncovered card turns over in the same move', () => {
    const s = position({ columns: ['3D 4C|7H', '|8S'] });
    expect(play(s, 'c1>c2').columns[0]).toEqual({ down: ['3D'], up: ['4C'] });
  });
  test('S8: a suit completed by a move is shown whole, then taken away, and the card below turns over', () => {
    const s = position({ columns: [`4H|${run('S', 'K', '2')}`, '9D|AS'] });
    const applied = engine.apply(s, 'c2>c1');
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;
    expect(completedRuns(engine.piles(applied.via![0]!))).toEqual(list(run('S')));
    expect(applied.state.columns[0]).toEqual({ down: [], up: ['4H'] });
    expect(applied.state.columns[1]).toEqual({ down: [], up: ['9D'] });
    expect(applied.state.done).toEqual([list(run('S')).reverse()]);
    expect(completedRuns(engine.piles(applied.state))).toEqual([]);
    expect(countsText(engine.piles(applied.state)).done).toBe('1 of 8 suits');
  });
  test('S8: a suit completed by a deal goes too', () => {
    const s = position({ stock: '9C 9C-2 9C-3 9C-4 9C-5 9C-6 9C-7 9C-8 9C-9 AH', columns: filled(`4D|${run('H', 'K', '2')}`) });
    const applied = engine.apply(s, 'deal');
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;
    expect(completedRuns(engine.piles(applied.via![0]!))).toHaveLength(13);
    expect(applied.state.done).toHaveLength(1);
    expect(applied.state.columns[0]).toEqual({ down: [], up: ['4D'] });
  });
  test('S8: a mixed run from King to Ace stays', () => {
    const s = position({ columns: [`|${run('S', 'K', '2')}`, '|AH'] });
    expect(play(s, 'c2>c1').done).toEqual([]);
  });
});

describe('the stock', () => {
  const ten = '2H 3H 4H 5H 6H 7H 8H 9H TH JH';
  test('S9: one card face up to each column, columns 1 to 10 in order, five times', () => {
    const next = play(position({ stock: ten, columns: apart }), 'deal');
    expect(next.columns.map((c) => c.up.at(-1))).toEqual(list(ten).reverse());
    let state = engine.create(11, { suits: '1' });
    for (let i = 0; i < 5; i++) {
      expect(countsText(engine.piles(state)).stock).toBe(i === 4 ? '1 deal left' : `${5 - i} deals left`);
      state = play(state, 'deal');
    }
    expect(countsText(engine.piles(state)).stock).toBe('No deals left');
    expect(reason(state, 'deal')).toBe('There are no more cards to deal.');
  });
  test('S10: no deal while a column is empty, and the app says why', () => {
    const s = position({ stock: ten, columns: ['|KS QS JS TS 9S 8S 7S 6S 5S 4S 3S', ...apart.slice(1, 9)] });
    expect(reason(s, 'deal')).toBe('Fill every empty column before dealing.');
    expect(engine.press(s, 'st1')).toEqual({ ok: false, reason: 'Fill every empty column before dealing.' });
    expect(engine.legalMoves(s)).not.toContain('deal');
  });
  test('S11: with fewer than ten cards on the table the deal is allowed despite empty columns', () => {
    const nine = position({ stock: ten, done: 6, columns: apart.slice(0, 9) });
    expect(engine.press(nine, 'st1')).toEqual({ ok: true, move: 'deal' });
    expect(play(nine, 'deal').columns[9]!.up).toEqual(['2H']);
    // Ten cards in nine columns could be spread out, so S10 still applies.
    expect(engine.apply(position({ stock: ten, columns: ['|5S 9D', ...apart.slice(1, 9)] }), 'deal').ok).toBe(false);
  });
});

describe('the end and the score', () => {
  test('S12: a recorded one-suit game is won with all eight suits removed', () => {
    const states = replay(engine, WON_ONE_SUIT.seed, { suits: '1' }, WON_ONE_SUIT.moves);
    expect(states.at(-1)!.done).toHaveLength(8);
    expect(engine.outcome(states.at(-1)!)).toEqual({ won: true });
    expect(engine.outcome(states.at(-2)!)).toBeNull();
  });
  test('S14: 500, less a point a move, plus 100 a suit, never below nothing', () => {
    expect(scoreOf(engine.create(1, {}))).toBe(500);
    expect(scoreOf(play(engine.create(1, {}), 'deal'))).toBe(499);
    const states = replay(engine, WON_ONE_SUIT.seed, { suits: '1' }, WON_ONE_SUIT.moves);
    expect(scoreOf(states.at(-1)!)).toBe(1300 - WON_ONE_SUIT.moves.length);
    expect(scoreOf({ ...position(), moves: 900 })).toBe(0);
  });
  test('S15: records are kept per suit count, the best score being the personal best', () => {
    expect(manifest.measures.map((m) => [m.key, m.better, m.winsOnly])).toEqual([['score', 'higher', true], ['moves', 'lower', true], ['seconds', 'lower', true]]);
    expect(manifest.measures.find((m) => m.personalBest)!.key).toBe('score');
    expect(['1', '2', '4'].map((suits) => manifest.settingKey({ suits }))).toEqual(['suits-1', 'suits-2', 'suits-4']);
    expect(manifest.settingLabel('suits-4')).toBe('Four suits');
  });
});

describe('helpful moves and stuck (S13)', () => {
  const helpful = (columns: string[], move: string) => isHelpful(position({ columns: filled(...columns) }), move);
  test('S13.1: uncovers a face-down card', () => {
    expect(helpful(['3D|7H', '|8S'], 'c1>c2')).toBe(true);
  });
  test('S13.2: empties a column onto a card', () => {
    expect(helpful(['|7H', '|8S'], 'c1>c2')).toBe(true);
  });
  test('S13.3: joins its own suit, unless it was already so joined', () => {
    expect(helpful(['|8H 7S', '|8S'], 'c1>c2')).toBe(true);
    expect(helpful(['|8S 7S', '|8S-2'], 'c1>c2')).toBe(false);
  });
  test('S13.4: leaves a card it did not follow', () => {
    expect(helpful(['|QD 7H', '|8S'], 'c1>c2')).toBe(true);
    expect(helpful(['|8D 7H', '|8S'], 'c1>c2')).toBe(false);
  });
  test('S13.5: frees a card for a run of its own suit from a third column', () => {
    expect(helpful(['|8D 7H', '|8S', '|7D'], 'c1>c2')).toBe(true);
    expect(helpful(['|8D 7H', '|8S', '|7C'], 'c1>c2')).toBe(false);
  });
  test('S13.6: completes a suit', () => {
    // A second King under the run, so that no other test applies.
    expect(helpful([`|2D ${run('S', 'K', '2')}`, '|2H AS'], 'c2>c1')).toBe(true);
  });
  test('S13: stuck only with the stock empty and nothing helpful', () => {
    const dead = position({ columns: apart });
    expect(engine.stuck(dead)).toBe(true);
    expect(engine.hint(dead)).toBeNull();
    expect(engine.stuck(position({ stock: '2H 3H 4H 5H 6H 7H 8H 9H TH JH', columns: apart }))).toBe(false);
    // Legal but pointless: a card goes from one Eight to another.
    const idle = position({ columns: ['|8S 7H', '|8D', ...Array.from({ length: 8 }, (_, i) => `|QS-${i}`)] });
    expect(engine.legalMoves(idle)).toContain('c1>c2');
    expect(engine.stuck(idle)).toBe(true);
    expect(engine.hint(idle)).toBeNull();
  });
});

describe('taps and hints', () => {
  test('a tap builds in suit first, and never breaks a suit just to move', () => {
    const s = position({ columns: ['|6H', '|7S', '|7H', '|'] });
    expect(engine.targets(s, { pile: 'c1', index: 0 }).map((t) => t.pile)).toEqual(['c3', 'c2']);
    const joined = position({ columns: ['|9C 7H 6H', '|7S'] });
    expect(engine.targets(joined, { pile: 'c1', index: 2 })[0]).toMatchObject({ pile: 'c2', dragOnly: true });
  });
  test('hints prefer what gets somewhere, and say what to do', () => {
    const s = position({ columns: filled('|9S', '3D|8H', '4D|8S') });
    expect(engine.hint(s)).toMatchObject({ move: 'c3>c1', text: 'Move the Eight of Spades onto the Nine of Spades.' });
  });
  test('a hint can take two steps to turn a card over', () => {
    // The mixed pair can't move together: the Six steps aside, then the Seven goes.
    const s = position({ columns: filled('2C|7H 6S', '|8D', '|') });
    let state = play(s, engine.hint(s)!.move!);
    state = play(state, engine.hint(state)!.move!);
    expect(state.columns[0]!.up).toEqual(['2C']);
  });
  test('before a deal, the hint fills empty columns and then deals', () => {
    let state = position({ stock: '2H 3H 4H 5H 6H 7H 8H 9H TH JH', columns: ['|QS 9H', ...apart.slice(1, 9)] });
    const first = engine.hint(state)!;
    expect(first.text).toContain('before you can deal');
    state = play(state, first.move!);
    expect(engine.hint(state)).toMatchObject({ move: 'deal', to: 'st1' });
  });
  test('following hints never goes round in circles, and wins some games', () => {
    let wins = 0;
    // Seed 30 with one suit is one the hints can win on their own.
    for (const [suits, seeds] of [['1', [1, 2, 3, 4, 5, 6, 7, 30]], ['2', [1, 2, 3, 4]], ['4', [1, 2, 3, 4]]] as const) {
      for (const seed of seeds) {
        let state = engine.create(seed, { suits });
        const seen = new Set<string>();
        for (;;) {
          const hint = engine.hint(state);
          if (!hint?.move) break;
          state = play(state, hint.move);
          const key = JSON.stringify([state.stock.length, state.done.length, state.columns]);
          expect(seen.has(key), `${suits} suits, seed ${seed}: back where it was after ${state.moves} moves`).toBe(false);
          seen.add(key);
        }
        if (engine.outcome(state)) wins++;
      }
    }
    expect(wins).toBeGreaterThan(0);
  }, 300_000); // Generous, because the machine is often busy.
});

describe('undo and saving (G5)', () => {
  const states = replay(engine, WON_ONE_SUIT.seed, { suits: '1' }, WON_ONE_SUIT.moves);
  const completing = states.findIndex((s) => s.done.length === 1) - 1;
  const dealing = WON_ONE_SUIT.moves.indexOf('deal');

  test('S8, S9, G5: undo restores the exact position across a completed suit and across a deal', () => {
    for (const index of [completing, dealing]) {
      const session = SolitaireSession.start(engine, WON_ONE_SUIT.seed, { suits: '1' });
      for (const move of WON_ONE_SUIT.moves.slice(0, index)) expect(session.play(move).ok).toBe(true);
      const before = JSON.stringify(session.state);
      expect(session.play(WON_ONE_SUIT.moves[index]!).ok).toBe(true);
      expect(session.undo()).toBe(true);
      expect(JSON.stringify(session.state)).toBe(before);
      expect(session.moveCount).toBe(index);
    }
  });
  test('a save resumes exactly, with its undo history', () => {
    const moves = WON_ONE_SUIT.moves.slice(0, completing + 3);
    const saved = { moves, state: JSON.parse(JSON.stringify(states[moves.length])) as SpiderState, touched: true };
    const session = SolitaireSession.resume(engine, WON_ONE_SUIT.seed, { suits: '1' }, saved);
    expect(JSON.stringify(session.state)).toBe(JSON.stringify(states[moves.length]));
    session.undo();
    expect(JSON.stringify(session.state)).toBe(JSON.stringify(states[moves.length - 1]));
  });
});

test('the table fits every screen, long columns and all', () => {
  const long = position({ done: 3, stock: engine.create(1, {}).stock.join(' '), columns: [`AH 2H 3H 4H 5H|${run('S')} ${run('D')}`] });
  for (const [width, height] of [[1180, 740], [820, 1100], [390, 760], [1440, 820]] as const) {
    const solved = solveLayout(spiderLayout(describeSpace(width, height)), engine.piles(long), { width, height });
    for (const card of solved.cards) {
      expect(card.x).toBeGreaterThanOrEqual(0);
      expect(card.x + solved.cardWidth).toBeLessThanOrEqual(width);
      expect(card.y).toBeGreaterThanOrEqual(0);
      expect(card.y + solved.cardHeight).toBeLessThanOrEqual(height + 0.5);
    }
  }
});
