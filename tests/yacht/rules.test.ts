// The Yacht rules (the dice rules, section 1), rule by rule and example by example.
import { describe, expect, test } from 'vitest';
import { replay } from '../../src/engine/engine';
import { hintFor } from '../../src/games/yacht/engine/ai';
import { BOXES, openScores, totalOf, upperBonus, worth } from '../../src/games/yacht/engine/score';
import type { Box } from '../../src/games/yacht/engine/score';
import { viewFor } from '../../src/games/yacht/engine/view';
import { choicesFor, createYacht, legalYachtMoves, scoreOf, thrownDice, winnerOf, yachtEngine } from '../../src/games/yacht/engine/yacht';
import { createRng } from '../../src/engine/rng';
import { manifest } from '../../src/games/yacht/manifest';
import { AMOUNTS } from '../../src/rewards/engine/values';
import { playGame } from './matches';
import { apply, card, dice, only, position, reason } from './positions';

const box = (name: Box): number => BOXES.indexOf(name);
/** What these dice may go in, by name. */
const offers = (state: ReturnType<typeof position>) => Object.fromEntries(choicesFor(state).map((c) => [BOXES[c.box]!, c.points]));

describe('the worked examples', () => {
  const plain: [string, string, Box, number][] = [
    ['Y-1', '3 3 3 5 6', 'threes', 9],
    ['Y-2', '3 3 3 5 6', 'three', 20],
    ['Y-3', '2 2 5 5 5', 'full', 25],
    ['Y-4', '4 4 4 4 4', 'full', 0],
    ['Y-5', '1 2 3 4 6', 'small', 30],
    ['Y-6', '1 2 3 4 6', 'large', 0],
    ['Y-7', '2 3 3 4 5', 'small', 30],
  ];
  for (const [number, thrown, name, points] of plain) {
    test(`${number}: ${thrown} in ${name} scores ${points}`, () => {
      const after = apply(position(thrown), `fill:${name}`);
      expect(after.cards.player[box(name)]).toBe(points);
      expect(after.extras.player).toBe(0);
    });
  }

  test('Y-8: a second Yacht must go in an empty Sixes, for 30 and a bonus of 100', () => {
    const state = position('6 6 6 6 6', card({ yacht: 50 }));
    expect(offers(state)).toEqual({ sixes: 30 });
    expect(reason(state, 'fill:large')).toBe('Another Yacht: it has to go in Sixes.');
    const after = apply(state, 'fill:sixes');
    expect(after.last).toEqual({ seat: 'player', box: box('sixes'), points: 30, bonus: true });
    expect(scoreOf(after, 'player')).toBe(50 + 30 + 100);
  });

  test('Y-9: with Sixes filled, Large straight takes it for 40, and a bonus of 100', () => {
    const after = apply(position('6 6 6 6 6', card({ yacht: 50, sixes: 18 })), 'fill:large');
    expect(after.cards.player[box('large')]).toBe(40);
    expect(after.extras.player).toBe(1);
  });

  test('Y-10: with a 0 in Yacht, Small straight scores 30 and there is no bonus', () => {
    const after = apply(position('6 6 6 6 6', card({ yacht: 0, sixes: 18 })), 'fill:small');
    expect(after.cards.player[box('small')]).toBe(30);
    expect(after.extras.player).toBe(0);
    expect(after.last!.bonus).toBe(false);
  });

  test('Y-11: with only Twos empty, 0 goes there, and still a bonus of 100', () => {
    const state = position('6 6 6 6 6', only(['twos'], { yacht: 50 }));
    expect(offers(state)).toEqual({ twos: 0 });
    const after = apply(state, 'fill:twos');
    expect(after.cards.player[box('twos')]).toBe(0);
    expect(after.extras.player).toBe(1);
  });

  test('Y-12: upper boxes of exactly 63 bring 35', () => {
    const filled = card({ ones: 3, twos: 6, threes: 9, fours: 12, fives: 15, sixes: 18 });
    expect(upperBonus(filled)).toBe(35);
    expect(totalOf(filled, 0)).toBe(98);
    expect(upperBonus(card({ ones: 2, twos: 6, threes: 9, fours: 12, fives: 15, sixes: 18 }))).toBe(0);
  });
});

describe('Y1 to Y3: cards, throws and filling', () => {
  test('Y1: five dice and thirteen boxes; a game is thirteen turns each, one box a turn', () => {
    const { state, moves } = playGame(3, { player: 'medium', computer: 'medium' }, 'player');
    expect(state.dice).toHaveLength(5);
    expect(BOXES).toHaveLength(13);
    expect(moves.filter((m) => m.startsWith('fill:'))).toHaveLength(26);
    expect(state.cards.player.every((p) => p !== null) && state.cards.computer.every((p) => p !== null)).toBe(true);
  });

  test('Y2: three throws at most; kept dice stay, and may be picked up again for the third', () => {
    let state = apply(createYacht(5), 'first:player');
    state = apply(state, 'throw');
    const first = [...state.dice];
    state = apply(apply(state, 'keep:0'), 'keep:3');
    state = apply(state, 'throw');
    expect([state.dice[0], state.dice[3]]).toEqual([first[0], first[3]]);
    const second = [...state.dice];
    state = apply(state, 'keep:3');
    state = apply(state, 'throw');
    expect(state.dice[0]).toBe(second[0]);
    expect(state.dice[3]).toBe(thrownDice(5, 2)[3]);
    expect(state.throws).toBe(3);
    expect(reason(state, 'throw')).toBe('No throws left. Choose a box.');
    expect(reason(state, 'keep:1')).toBe('No throws left. Choose a box.');
  });

  test('Y2: the player may stop after any throw, and must throw before filling or keeping', () => {
    const state = apply(createYacht(5), 'first:player');
    expect(reason(state, 'fill:chance')).toBe('Throw the dice first.');
    expect(reason(state, 'keep:0')).toBe('Throw the dice first.');
    expect(apply(apply(state, 'throw'), 'fill:chance').turn).toBe('computer');
    let kept = apply(state, 'throw');
    for (let i = 0; i < 5; i++) kept = apply(kept, `keep:${i}`);
    expect(reason(kept, 'throw')).toContain('Every die is kept');
  });

  test('Y3: an empty box is filled with what it is worth or 0, and a filled box never changes', () => {
    const after = apply(position('1 2 2 5 6'), 'fill:four');
    expect(after.cards.player[box('four')]).toBe(0);
    const again = position('1 2 2 5 6', after.cards.player);
    expect(reason(again, 'fill:four')).toBe('Four of a kind is already filled.');
    expect(legalYachtMoves(again)).not.toContain('fill:four');
  });
});

describe('Y4 and Y5: what the boxes are worth', () => {
  test('Y4: each upper box adds up its own number, with 35 more from 63', () => {
    expect([0, 1, 2, 3, 4, 5].map((b) => worth(b, dice('1 3 3 6 6')))).toEqual([1, 0, 6, 0, 0, 12]);
  });

  test('Y5: every lower box', () => {
    const value = (name: Box, thrown: string) => worth(box(name), dice(thrown));
    expect(value('three', '2 2 2 4 5')).toBe(15);
    expect(value('three', '2 2 3 4 5')).toBe(0);
    expect(value('four', '2 2 2 2 5')).toBe(13);
    expect(value('four', '2 2 2 4 5')).toBe(0);
    expect(value('full', '6 1 6 1 6')).toBe(25);
    expect(value('full', '6 6 6 6 1')).toBe(0);
    for (const run of ['4 3 2 1 1', '2 3 4 5 5', '6 5 4 3 1']) expect(value('small', run)).toBe(30);
    expect(value('small', '1 2 3 5 6')).toBe(0);
    for (const run of ['1 2 3 4 5', '6 5 4 3 2']) expect(value('large', run)).toBe(40);
    expect(value('large', '1 2 3 4 4')).toBe(0);
    expect(value('yacht', '3 3 3 3 3')).toBe(50);
    expect(value('yacht', '3 3 3 3 2')).toBe(0);
    expect(value('chance', '1 3 4 6 6')).toBe(20);
  });
});

describe('Y6: another Yacht, every branch', () => {
  test('Y6.1: 100 more if the Yacht box holds 50, nothing if it holds 0, and nothing for the first', () => {
    expect(apply(position('2 2 2 2 2', card({ yacht: 50 })), 'fill:twos').extras.player).toBe(1);
    expect(apply(position('2 2 2 2 2', card({ yacht: 0 })), 'fill:twos').extras.player).toBe(0);
    expect(apply(position('2 2 2 2 2'), 'fill:yacht').extras.player).toBe(0);
    // With the Yacht box still empty nothing is forced.
    expect(Object.keys(offers(position('2 2 2 2 2')))).toHaveLength(13);
  });

  test('Y6.2: the upper box for that number must be filled if it is empty, with a 0 in Yacht too', () => {
    expect(offers(position('2 2 2 2 2', card({ yacht: 0 })))).toEqual({ twos: 10 });
    expect(reason(position('2 2 2 2 2', card({ yacht: 0 })), 'fill:chance')).toContain('Twos');
  });

  test('Y6.3: otherwise any empty lower box, with full house and both straights in full', () => {
    const state = position('2 2 2 2 2', card({ yacht: 50, twos: 6 }));
    expect(offers(state)).toEqual({ three: 10, four: 10, full: 25, small: 30, large: 40, chance: 10 });
    expect(reason(state, 'fill:ones')).toBe('Another Yacht: fill one of the lower boxes.');
  });

  test('Y6.4: with no lower box left, any empty upper box, with 0', () => {
    const state = position('2 2 2 2 2', only(['ones', 'sixes'], { yacht: 50 }));
    expect(offers(state)).toEqual({ ones: 0, sixes: 0 });
  });

  test('Y6: the bonus of 100 doesn’t count towards the 63', () => {
    const mine = card({ ones: 3, twos: 6, threes: 9, fours: 12, fives: 15, yacht: 50 });
    expect(upperBonus(mine)).toBe(0);
    expect(totalOf(mine, 3)).toBe(45 + 50 + 300);
  });

  test('Y6: the same holds for the computer', () => {
    const state = position('6 6 6 6 6', card(), { turn: 'computer', cards: { player: card(), computer: card({ yacht: 50 }) } });
    expect(apply(state, 'fill:sixes').extras).toEqual({ player: 0, computer: 1 });
    expect(openScores(state.cards.computer, state.dice)).toEqual([{ box: 5, points: 30 }]);
  });
});

describe('Y7 and the rules for both games', () => {
  const last = (mine: number, theirs: number) =>
    position('1 1 1 1 1', only(['chance'], { three: mine }), {
      cards: { player: only(['chance'], { three: mine }), computer: only([], { three: theirs }) },
    });

  test('Y7: when both cards are full the higher total wins', () => {
    const won = apply(last(20, 24), 'fill:chance');
    expect(won.phase).toBe('over');
    expect(yachtEngine.outcome(won)).toEqual({ won: true });
    expect(yachtEngine.outcome(apply(last(20, 26), 'fill:chance'))).toEqual({ won: false });
    expect(reason(won, 'throw')).toBe('The game is over.');
  });

  test('D4: equal scores count as a win for the player', () => {
    const tied = apply(last(20, 25), 'fill:chance');
    expect(scoreOf(tied, 'player')).toBe(scoreOf(tied, 'computer'));
    expect(winnerOf(tied)).toBe('player');
  });

  test('D1: three levels, Medium to start with, and records for each', () => {
    const [level] = manifest.options;
    expect(level!.choices.map((c) => c.value)).toEqual(['easy', 'medium', 'hard']);
    expect(level!.default).toBe('medium');
    expect(['easy', 'medium', 'hard'].map((value) => manifest.settingKey({ level: value }))).toEqual(['easy', 'medium', 'hard']);
  });

  test('D2: seed and move list rebuild the game; a throw depends on the seed and its number alone', () => {
    const { state, moves } = playGame(77, { player: 'easy', computer: 'medium' });
    expect(replay(yachtEngine, 77, {}, moves).at(-1)).toEqual(state);
    expect(thrownDice(77, 4)).toEqual(thrownDice(77, 4));
    expect(Array.from({ length: 20 }, (_, i) => thrownDice(77, i).join('')).join()).not.toBe(Array.from({ length: 20 }, (_, i) => thrownDice(78, i).join('')).join());
  });

  test('D3: who goes first is by chance until a game says otherwise, and only before it begins', () => {
    const rng = createRng(9);
    const firsts = new Set(Array.from({ length: 40 }, () => createYacht(rng.int(1e9)).turn));
    expect([...firsts].sort()).toEqual(['computer', 'player']);
    const state = apply(createYacht(5), 'first:computer');
    expect(state.turn).toBe('computer');
    expect(reason(state, 'first:player')).toBe('The game has already begun.');
    expect(reason(apply(createYacht(6), 'throw'), 'first:player')).toBe('The game has already begun.');
  });

  test('D5: records keep the best score in a win and the highest in any game', () => {
    expect(manifest.measures.map((m) => [m.key, m.winsOnly, m.personalBest ?? false])).toEqual([['score', true, true], ['top', false, false]]);
    expect(manifest.kind).toBe('opponent');
  });

  test('D6: 4 pieces for finishing, 1 more for a win, 2 from the fifth game', () => {
    expect(AMOUNTS.yacht).toEqual({ finish: 4, win: 1, later: 2 });
  });

  test('Y8: a hint says which dice to keep or which box to fill, and why', () => {
    const keep = hintFor(viewFor(position('6 6 2 3 6'), 'player'), createRng(1))!;
    expect(keep.decision.kind).toBe('throw');
    expect(keep.text).toMatch(/^Keep the three 6s and throw the other two: .+\.$/);
    const fill = hintFor(viewFor(position('1 2 3 4 5', card(), { throws: 3 }), 'player'), createRng(1))!;
    expect(fill.decision).toMatchObject({ kind: 'fill', box: box('large') });
    expect(fill.text).toBe('Fill Large straight for 40: the pattern is made, so take it.');
    expect(hintFor(viewFor(createYacht(1), 'player'), createRng(1))).toBeNull();
  });
});
