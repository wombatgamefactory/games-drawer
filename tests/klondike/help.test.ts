// The help the game gives: automatic safe plays (G11), hints (G12) and noticing a lost game (G13).
import { describe, expect, test } from 'vitest';
import { DEFAULT_SETTINGS } from '../../src/contracts/settings';
import { createRng } from '../../src/engine/rng';
import { klondikeEngine as engine, wayOn } from '../../src/games/klondike/engine/klondike';
import type { KlondikeState } from '../../src/games/klondike/engine/klondike';
import { SolitaireSession } from '../../src/solitaire/session';
import { solve } from './solver';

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
const safe = (s: KlondikeState, after?: string) => engine.safePlay!(s, after);
const play = (s: KlondikeState, move: string): KlondikeState => {
  const applied = engine.apply(s, move);
  if (!applied.ok) throw new Error(`${move}: ${applied.reason}`);
  return applied.state;
};
/** Nothing fits anything: even ranks of one colour. */
const dead = ['3C|8S', '5C|8C', '7C|TS', '9C|TC', '3S|6S', '5S|6C', '7S|QS'];

describe('automatic safe plays', () => {
  test('G11: the setting is on unless it is switched off', () => {
    expect(DEFAULT_SETTINGS.safeCards).toBe(true);
  });
  test('G11: Aces and Twos always; a red Five only when both black Fours are home', () => {
    expect(safe(position({ columns: ['|AH'] }))).toBe('c1>f');
    expect(safe(position({ home: { H: 1 }, columns: ['|2H'] }))).toBe('c1>f');
    expect(safe(position({ home: { H: 4, S: 4, C: 3 }, columns: ['|5H'] }))).toBeNull();
    expect(safe(position({ home: { H: 4, S: 4, C: 4 }, columns: ['|5H'] }))).toBe('c1>f');
    // The other red suit makes no difference, and a card that isn't next never goes.
    expect(safe(position({ home: { H: 2, S: 2, C: 2, D: 0 }, columns: ['|3H', '|5H'] }))).toBe('c1>f');
  });
  test('G11: from column ends, and from the turned cards in Draw 1 only', () => {
    expect(safe(position({ waste: 'AH' }))).toBe('w>f');
    expect(safe(position({ draw: 3, waste: 'AH' }))).toBeNull();
    expect(safe(position({ draw: 3, waste: 'AH', columns: ['|AS'] }))).toBe('c1>f');
    expect(safe(position({ waste: 'AH 9C', stock: 'AS', columns: ['|AD 9S', 'AC|9H'] }))).toBeNull();
  });
  test('G11: a card the player has just brought back down stays there', () => {
    const s = play(position({ home: { H: 5, S: 5, C: 5 }, columns: ['|6S'] }), 'fH>c1');
    expect(safe(s, 'fH>c1')).toBeNull();
    expect(safe(s)).toBe('c1>f');
  });
  test('G11: they are ordinary moves, one after another until none is left, and one Undo takes all back', () => {
    // Play deals by hint until a move is followed by at least two safe plays.
    for (let seed = 1; seed < 200; seed++) {
      const session = SolitaireSession.start(engine, seed, { draw: '1' });
      for (let i = 0; i < 100 && !engine.stuck(session.state); i++) {
        const move = engine.hint(session.state)?.move;
        if (!move) break;
        const before = session.state;
        const count = session.moveCount;
        session.play(move);
        const steps = session.putAway(move, engine.safePlay!);
        if (steps.length < 3) continue;
        expect(safe(session.state, move)).toBeNull();
        expect(session.moveCount).toBe(count + steps.length);
        expect(session.automatic.slice(-(steps.length - 1))).toEqual(Array.from({ length: steps.length - 1 }, (_, j) => count + 1 + j));
        // Saved and opened again, the grouping is still there.
        const again = SolitaireSession.resume(engine, seed, { draw: '1' }, { moves: session.moveList, state: session.state, touched: true, automatic: session.automatic });
        for (const s of [session, again]) {
          expect(s.undo()).toBe(true);
          expect(s.moveCount).toBe(count);
          expect(s.state).toEqual(before);
        }
        return;
      }
    }
    throw new Error('no deal gave two safe plays in a row');
  });
  test('G11: a save from before has no grouping, and opens with each move on its own', () => {
    const session = SolitaireSession.start(engine, 21, { draw: '1' });
    session.play('stock');
    session.play('stock');
    const old = SolitaireSession.resume(engine, 21, { draw: '1' }, { moves: session.moveList, state: session.state, touched: true });
    old.undo();
    expect(old.moveCount).toBe(1);
  });

  // With every card known, a full search for a win before and after each automatic play.
  test.each(['1', '3'])('G11: in Draw %s no safe play loses a game that could be won, on 200 positions', (draw) => {
    let proven = 0;
    let gaveUp = 0;
    for (let seed = 1; proven < 200 && seed < 3000; seed++) {
      const random = createRng(seed * 31);
      let state = engine.create(seed, { draw });
      // Play without the automatic plays, so that safe cards lie waiting; take a few positions from each deal.
      let taken = 0;
      for (let i = 0; i < 160 && taken < 4 && proven < 200 && !engine.outcome(state); i++) {
        const card = safe(state);
        if (card && random.int(2) === 0) {
          const before = solve(state, { budget: 30_000 });
          if (before === 'win') {
            const after = solve(play(state, card), { budget: 300_000 });
            expect(after, `seed ${seed}: ${card} from ${JSON.stringify(state)}`).not.toBe('lose');
            if (after === 'win') proven++;
            else gaveUp++;
            taken++;
          }
          state = play(state, card);
          continue;
        }
        const hint = engine.hint(state)?.move;
        const move = hint && random.int(4) > 0 ? hint : random.pick(engine.legalMoves(state));
        if (!move) break;
        state = play(state, move);
      }
    }
    expect(proven).toBeGreaterThanOrEqual(200);
    expect(gaveUp).toBeLessThanOrEqual(2);
  }, 600_000);
});

describe('hints', () => {
  test('G12: the first is the most helpful, says which card, where and why; then every other move, helpful ones first', () => {
    const s = position({ columns: ['3C|7H', '|8S', '|8C'], stock: '2D' });
    const hints = engine.hints!(s);
    expect(hints[0]).toMatchObject({ move: 'c1>c2', cards: ['7H'], to: 'c2', text: 'Move the Seven of Hearts onto the Eight of Spades.', why: 'That turns a hidden card face up.' });
    expect(hints.map((h) => h.move)).toEqual(['c1>c2', 'c1>c3', 'stock']);
  });
  test('G12: every empty column is one suggestion, with them all lit', () => {
    const hints = engine.hints!(position({ waste: 'KD' }));
    // The other is turning the one spare card over.
    expect(hints.map((h) => h.move)).toEqual(['w>c1', 'stock']);
    expect(hints[0]).toMatchObject({ move: 'w>c1', to: 'c1', also: ['c2', 'c3', 'c4', 'c5', 'c6', 'c7'] });
    expect(hints[0]!.alike).toHaveLength(6);
  });
  test('G12: drawing from the stock is one of them', () => {
    expect(engine.hints!(engine.create(3, { draw: '1' })).map((h) => h.move)).toContain('stock');
  });
});

describe('noticing a lost game', () => {
  test('G13: no moves left is told from the position alone, without going through the deck (K15)', () => {
    // Every spare card is looked at from the first turn.
    expect(engine.stuck(position({ stock: '4C 4S 4D', columns: dead }))).toBe(true);
    expect(engine.stuck(position({ stock: '7H 4C 4S', columns: dead }))).toBe(false);
  });
  test('G13, K15: emptying a column no King is waiting for is not a way on', () => {
    expect(engine.stuck(position({ columns: ['|7H', '5C|8C', '7C|TS', '9C|TC', '3S|4S', '5S|4C', '7S|QS'] }))).toBe(true);
  });
  test('G13, K15: a position is never called lost while a full search can win it', () => {
    let lost = 0;
    for (let seed = 1; lost < 100 && seed < 3000; seed++) {
      const random = createRng(seed * 17);
      let state = engine.create(seed, { draw: seed % 2 ? '1' : '3' });
      for (let i = 0; i < 150 && !engine.outcome(state); i++) {
        if (engine.stuck(state)) {
          lost++;
          expect(solve(state, { budget: 100_000, forced: true }), `seed ${seed}: ${JSON.stringify(state)}`).not.toBe('win');
          break;
        }
        const hint = engine.hint(state)?.move;
        const move = hint && random.int(8) > seed % 4 ? hint : random.pick(engine.legalMoves(state));
        state = play(state, move);
      }
    }
    expect(lost).toBeGreaterThanOrEqual(100);
  }, 600_000);
  test('G13: the way on is a move that can be made', () => {
    const s = position({ home: { H: 7 }, columns: dead });
    const way = wayOn(s)!;
    expect(way.startsWith('fH>')).toBe(true);
    expect(engine.apply(s, way).ok).toBe(true);
  });
  test('G13: right through the deck means every card it can show has come up since a card was played', () => {
    // Nothing among the spare cards can be played, so it is the counting alone that decides.
    for (const [draw, turns] of [[1, 6], [3, 2]] as const) {
      const states = [position({ draw, stock: '4C 4S 4D 6D 2S 2C', columns: dead })];
      for (let i = 0; i < 12; i++) states.push(play(states.at(-1)!, 'stock'));
      expect(states.findIndex((_s, i) => engine.rightThrough!(states.slice(0, i + 1)))).toBe(turns);
    }
  });
  test('G13: not while the card showing can be played, but once it is turned past', () => {
    // One spare card left, and it can go up.
    const start = position({ home: { S: 11 }, stock: 'QS', columns: dead });
    const shown = play(start, 'stock');
    expect(engine.rightThrough!([start, shown])).toBe(false);
    expect(engine.rightThrough!([start, shown, play(shown, 'stock')])).toBe(true);
  });
  test('G13: and starting part of the way through, it takes going round', () => {
    let s = engine.create(5, { draw: '3' });
    for (let i = 0; i < 3; i++) s = play(s, 'stock');
    s = { ...s, waste: s.waste.slice(0, -1) }; // as if the top card had just been played
    const states = [s];
    while (!engine.rightThrough!(states)) {
      states.push(play(states.at(-1)!, 'stock'));
      expect(states.length).toBeLessThan(40);
    }
    expect(states.length).toBeGreaterThan(8);
  });
});
