// The Four Rows rules (the dice rules, section 2), rule by rule and example by example.
import { describe, expect, test } from 'vitest';
import { replay } from '../../src/engine/engine';
import { createRng } from '../../src/engine/rng';
import { chooseMove, hintFor } from '../../src/games/fourrows/engine/ai';
import {
  colourOptions, createFourRows, fourrowsEngine, legalFourRowsMoves, scoreOf, thrownDice, whiteOptions, winnerOf,
} from '../../src/games/fourrows/engine/fourrows';
import { canCross, COLOURS, crossesIn, numbersOf, pointsFor, rowPoints, scoreOfSheet } from '../../src/games/fourrows/engine/sheet';
import { viewFor } from '../../src/games/fourrows/engine/view';
import { manifest } from '../../src/games/fourrows/manifest';
import { AMOUNTS } from '../../src/rewards/engine/values';
import { playGame } from './matches';
import { apply, dice, reason, sheet, thrown } from './positions';

describe('the worked examples', () => {
  test('R-1: with 5 and 7 crossed in red, red 6 has been passed', () => {
    const state = thrown({ mine: sheet({ red: [5, 7] }), dice: dice([3, 3]) });
    expect(reason(state, 'p:red')).toBe('Red 6 has been passed: you can only move to the right.');
    expect(whiteOptions(state.sheets.player, [], state.dice)).not.toContain('red');
  });

  test('R-2: green 9 may be crossed first, giving up 12, 11 and 10', () => {
    const after = apply(thrown({ dice: dice([4, 5]) }), 'p:green', 'o:pass');
    expect(after.sheets.player.rows.green).toEqual([9]);
    for (const passed of [12, 11, 10]) expect(canCross(after.sheets.player, [], 'green', passed)).toBe(false);
  });

  test('R-3: white 4 and 1 with blue 6 give the thrower blue 10 or blue 7', () => {
    const state = thrown({ dice: dice([4, 1], { blue: 6 }) });
    const blue = colourOptions(state.sheets.player, [], state.dice).filter((s) => s.colour === 'blue');
    expect(blue.map((s) => s.number).sort((a, b) => a - b)).toEqual([7, 10]);
    expect(apply(state, 'p:pass', 'o:pass', 'c:blue:7').sheets.player.rows.blue).toEqual([7]);
  });

  test('R-4: five crosses in red, the last at 9, and 12: seven crosses, 28 points, and the red die goes', () => {
    const state = thrown({ mine: sheet({ red: [2, 3, 5, 7, 9] }), dice: dice([6, 6]) });
    const after = apply(state, 'p:red', 'o:pass');
    expect(crossesIn(after.sheets.player, 'red')).toBe(7);
    expect(rowPoints(after.sheets.player, 'red')).toBe(28);
    expect(after.closed).toEqual(['red']);
    expect(after.dice.red).toBe(0);
    expect(thrownDice(after.seed, 5, after.closed).red).toBe(0);
  });

  test('R-5: with four crosses, red 12 can’t be taken', () => {
    const state = thrown({ mine: sheet({ red: [2, 3, 5, 7] }), dice: dice([6, 6]) });
    expect(reason(state, 'p:red')).toBe('You need 5 crosses in Red before you can take its 12.');
  });

  test('R-6: both sides may close yellow together, and both get the lock', () => {
    const rows = { yellow: [2, 3, 4, 5, 6] };
    const after = apply(thrown({ mine: sheet(rows), theirs: sheet(rows), dice: dice([6, 6]) }), 'o:yellow', 'p:yellow');
    expect(after.sheets.player.locks).toEqual(['yellow']);
    expect(after.sheets.computer.locks).toEqual(['yellow']);
    expect(after.closed).toEqual(['yellow']);
    expect(after.phase).toBe('colour');
  });

  test('R-7: with green closed, one side closing red and the other yellow ends the game with no step 2', () => {
    const state = thrown({ closed: ['green'], mine: sheet({ red: [2, 3, 4, 5, 6] }), theirs: sheet({ yellow: [2, 3, 4, 5, 6] }), dice: dice([6, 6]) });
    const after = apply(state, 'p:red', 'o:yellow');
    expect([...after.closed].sort()).toEqual(['green', 'red', 'yellow']);
    expect(after.phase).toBe('over');
    expect(legalFourRowsMoves(after)).toEqual([]);
  });

  test('R-8: leaving both steps with three misses already is the fourth: the game ends', () => {
    const after = apply(thrown({ mine: sheet({}, 3) }), 'o:pass', 'p:pass', 'c:pass');
    expect(after.sheets.player.misses).toBe(4);
    expect(after.phase).toBe('over');
  });

  test('R-9: 10 + 6 + 28 + 36 - 10 = 70', () => {
    const made = sheet({ red: [2, 3, 4, 5], yellow: [2, 3, 4], green: [12, 11, 10, 9, 8, 7, 6], blue: [12, 11, 10, 9, 8, 7, 6, 5] }, 2);
    expect(scoreOfSheet(made)).toBe(70);
  });
});

describe('R1 and R2: the sheets', () => {
  test('R1: six dice, and rows of eleven numbers, two counting up and two down', () => {
    expect(numbersOf('red')).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(numbersOf('yellow')).toEqual(numbersOf('red'));
    expect(numbersOf('green')).toEqual([12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2]);
    expect(numbersOf('blue')).toEqual(numbersOf('green'));
    const all = thrownDice(1, 0, []);
    expect([...all.white, all.red, all.yellow, all.green, all.blue].every((v) => v >= 1 && v <= 6)).toBe(true);
  });

  test('R2: left to right; numbers may be skipped, never gone back for', () => {
    const made = sheet({ blue: [9] });
    expect(canCross(made, [], 'blue', 4)).toBe(true);
    expect(canCross(made, [], 'blue', 10)).toBe(false);
    expect(reason(thrown({ mine: made, dice: dice([3, 6]) }), 'p:blue')).toBe('Blue 9 is already crossed off.');
  });
});

describe('R3 to R6: a throw and its two steps', () => {
  test('R3: the sides take turns to throw', () => {
    let state = apply(createFourRows(4), 'first:computer', 'throw');
    expect(state.turn).toBe('computer');
    expect(reason(state, 'throw')).toBe('The dice have been thrown.');
    state = apply(state, 'p:pass', 'o:pass', 'c:pass');
    expect([state.phase, state.turn]).toEqual(['throw', 'player']);
  });

  test('R4: in step 1 each side may take the white sum in one row, or leave it', () => {
    const state = thrown({ dice: dice([2, 5]), turn: 'computer' });
    expect(whiteOptions(state.sheets.player, [], state.dice)).toEqual([...COLOURS]);
    const after = apply(state, 'o:red', 'p:blue');
    expect(after.sheets.computer.rows.red).toEqual([7]);
    expect(after.sheets.player.rows.blue).toEqual([7]);
    expect(reason(apply(state, 'p:blue'), 'p:red')).toBe('That choice has been made.');
  });

  test('R5: only the thrower uses a coloured die, with one white die', () => {
    const state = apply(thrown({ dice: dice([2, 5], { red: 3 }), turn: 'computer' }), 'o:pass', 'p:pass');
    expect(legalFourRowsMoves(state)).toContain('c:red:5');
    expect(reason(state, 'c:red:7')).toBe('The dice don’t make 7 in Red.');
    const after = apply(state, 'c:red:8');
    expect(after.sheets.computer.rows.red).toEqual([8]);
    expect(after.sheets.player.rows.red).toEqual([]);
  });

  test('R6: a thrower who crosses off nothing marks a miss; the other side never does', () => {
    const missed = apply(thrown({}), 'o:pass', 'p:pass', 'c:pass');
    expect(missed.sheets.player.misses).toBe(1);
    expect(missed.sheets.computer.misses).toBe(0);
    expect(scoreOf(missed, 'player')).toBe(-5);
    // Something in step 1 alone is enough, and so is something in step 2 alone.
    expect(apply(thrown({}), 'o:pass', 'p:red', 'c:pass').sheets.player.misses).toBe(0);
    expect(apply(thrown({ dice: dice([2, 5], { red: 3 }) }), 'o:pass', 'p:pass', 'c:red:5').sheets.player.misses).toBe(0);
  });
});

describe('R7 to R9: closing rows and the end', () => {
  test('R7: a closed row is closed to both, and if that was step 1 its die can’t be used in step 2', () => {
    const state = thrown({ theirs: sheet({ red: [2, 3, 4, 5, 6] }), dice: dice([6, 6], { red: 2 }) });
    const after = apply(state, 'p:pass', 'o:red');
    expect(after.closed).toEqual(['red']);
    expect(after.phase).toBe('colour');
    expect(after.dice.red).toBe(0);
    expect(colourOptions(after.sheets.player, after.closed, after.dice).some((s) => s.colour === 'red')).toBe(false);
    expect(reason(after, 'c:red:8')).toBe('Red is closed.');
  });

  test('R7: the last number may be taken in step 2 too, with the lock', () => {
    const state = apply(thrown({ mine: sheet({ green: [12, 11, 10, 9, 8] }), dice: dice([1, 4], { green: 1 }) }), 'o:pass', 'p:pass', 'c:green:2');
    expect(state.sheets.player.locks).toEqual(['green']);
    expect(crossesIn(state.sheets.player, 'green')).toBe(7);
    expect(state.closed).toEqual(['green']);
  });

  test('R8: two rows can close at once, and too few crosses can’t take the last number even as it closes', () => {
    const state = thrown({ mine: sheet({ red: [2, 3, 4, 5, 6] }), theirs: sheet({ yellow: [2, 3, 4, 5, 6], red: [2, 3, 4] }), dice: dice([6, 6]) });
    expect(reason(state, 'o:red')).toContain('You need 5 crosses');
    const after = apply(state, 'p:red', 'o:yellow');
    expect([...after.closed].sort()).toEqual(['red', 'yellow']);
    expect(after.phase).toBe('over');
  });

  test('R9: a second row closed in step 1 means no step 2, and no miss for a thrower who had nothing', () => {
    const state = thrown({ closed: ['blue'], theirs: sheet({ yellow: [2, 3, 4, 5, 6] }), dice: dice([6, 6]) });
    const after = apply(state, 'p:pass', 'o:yellow');
    expect(after.phase).toBe('over');
    expect(after.sheets.player.misses).toBe(0);
  });

  test('R9: a second row closed in step 2 ends it at once', () => {
    const state = apply(thrown({ closed: ['blue'], mine: sheet({ red: [2, 3, 4, 5, 6] }), dice: dice([6, 1], { red: 6 }) }), 'o:pass', 'p:pass', 'c:red:12');
    expect(state.phase).toBe('over');
  });
});

describe('R10 to R13', () => {
  test('R10: rows score 1, 3, 6 and so on to 78, and each miss takes off 5', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(pointsFor)).toEqual([1, 3, 6, 10, 15, 21, 28, 36, 45, 55, 66, 78]);
    expect(scoreOfSheet(sheet({ red: [2] }, 3))).toBe(-14);
  });

  test('R11: nothing is acted on until both have chosen, and the computer never sees the player’s choice', () => {
    const state = thrown({});
    const chosen = apply(state, 'p:red');
    expect(chosen.sheets.player.rows.red).toEqual([]);
    expect(viewFor(chosen, 'computer')).toEqual(viewFor(state, 'computer'));
    for (const level of ['easy', 'medium', 'hard'] as const) {
      const choose = (s: typeof state) => chooseMove(viewFor(s, 'computer'), level, createRng(2));
      expect(choose(chosen)).toBe(choose(state));
    }
  });

  test('R12: a step with nothing to take is marked as passed for want of it, and a miss is recorded to be told', () => {
    const stuck = sheet({ red: [11], yellow: [11], green: [3], blue: [3] });
    const state = thrown({ mine: stuck, dice: dice([3, 3]) });
    expect(whiteOptions(state.sheets.player, [], state.dice)).toEqual([]);
    const after = apply(state, 'o:pass', 'p:pass', 'c:pass');
    expect(after.events).toContainEqual({ kind: 'pass', seat: 'player', step: 1, stuck: true });
    expect(after.events).toContainEqual({ kind: 'miss', seat: 'player' });
  });

  test('R13: a hint says what to cross off, or to leave it, and why', () => {
    const take = hintFor(viewFor(thrown({ dice: dice([1, 1]) }), 'player'));
    expect(take.text).toMatch(/^Cross off (Red|Yellow) 2: it gives up nothing\.$/);
    const leave = hintFor(viewFor(thrown({ turn: 'computer', dice: dice([4, 4]), mine: sheet({ red: [2], yellow: [2], green: [12], blue: [12] }) }), 'player'));
    expect(leave.take).toBeNull();
    expect(leave.text).toMatch(/^Leave it: .+\.$/);
  });
});

describe('the rules for both games', () => {
  test('D1 and D5: three levels, Medium to start with; best score in a win and highest in any', () => {
    expect(manifest.options[0]!.default).toBe('medium');
    expect(manifest.options[0]!.choices.map((c) => c.value)).toEqual(['easy', 'medium', 'hard']);
    expect(manifest.measures.map((m) => [m.key, m.winsOnly, m.personalBest ?? false])).toEqual([['score', true, true], ['top', false, false]]);
  });

  test('D2: seed and move list rebuild the game', () => {
    const { state, moves } = playGame(77, { player: 'easy', computer: 'medium' });
    expect(replay(fourrowsEngine, 77, {}, moves).at(-1)).toEqual(state);
  });

  test('D3: who throws first is by chance until a game says otherwise, and only before it begins', () => {
    const rng = createRng(9);
    expect(new Set(Array.from({ length: 40 }, () => createFourRows(rng.int(1e9)).turn)).size).toBe(2);
    const state = apply(createFourRows(5), 'first:computer');
    expect(state.turn).toBe('computer');
    expect(reason(state, 'first:player')).toBe('The game has already begun.');
  });

  test('D4: equal scores count as a win for the player', () => {
    const over = apply(thrown({ mine: sheet({}, 4), theirs: sheet({}, 4) }), 'o:pass', 'p:pass');
    expect(scoreOf(over, 'player')).toBe(scoreOf(over, 'computer'));
    expect(winnerOf(over)).toBe('player');
    expect(fourrowsEngine.outcome(over)).toEqual({ won: true });
  });

  test('D6: 4 pieces for finishing, 1 more for a win, 2 from the fifth game', () => {
    expect(AMOUNTS.fourrows).toEqual({ finish: 4, win: 1, later: 2 });
  });
});
