import { describe, expect, test } from 'vitest';
import { replay } from '../../src/engine/engine';
import { bit, LEVELS, PEERS } from '../../src/games/sudoku/engine/logic';
import { choosePuzzle, countOf } from '../../src/games/sudoku/engine/puzzles';
import { cellName, clashes, sudokuEngine } from '../../src/games/sudoku/engine/sudoku';
import type { SudokuState } from '../../src/games/sudoku/engine/sudoku';
import { manifest } from '../../src/games/sudoku/manifest';
import { SolitaireSession } from '../../src/solitaire/session';
import { answers } from './checker';

const start = () => sudokuEngine.create(3, { level: 'medium' });
const answerOf = (state: SudokuState) => answers([...state.givens].map(Number))[0]!;
const emptyOf = (state: SudokuState) => [...state.cells].flatMap((v, i) => (v === '0' ? [i] : []));

function play(state: SudokuState, ...moves: string[]): SudokuState {
  return replayFrom(state, moves);
}
function replayFrom(state: SudokuState, moves: string[]): SudokuState {
  return moves.reduce((s, move) => {
    const applied = sudokuEngine.apply(s, move);
    if (!applied.ok) throw new Error(`${move}: ${applied.reason}`);
    return applied.state;
  }, state);
}
const refused = (state: SudokuState, move: string) => expect(sudokuEngine.apply(state, move), move).toMatchObject({ ok: false, reason: expect.any(String) });

describe('the puzzle number', () => {
  test('the seed names the puzzle within its level', () => {
    for (const level of LEVELS) {
      expect(sudokuEngine.create(5, { level }).puzzle).toBe(5);
      expect(sudokuEngine.create(5 + countOf(level), { level }).puzzle).toBe(5);
    }
    expect(sudokuEngine.create(1, {}).level).toBe('gentle');
    expect(sudokuEngine.create(1, { level: 'gentle', check: 'off' })).toEqual(sudokuEngine.create(1, { level: 'gentle', check: 'on' }));
  });

  test('no puzzle comes round again until the level’s bank is used up', () => {
    let had: number[] = [];
    const dealt: number[] = [];
    for (let i = 0; i < countOf('easy'); i++) {
      // The same seed every time is the worst case.
      const choice = choosePuzzle('easy', i % 3, had);
      dealt.push(choice.number);
      had = choice.had;
    }
    expect(new Set(dealt).size).toBe(countOf('easy'));
    expect(choosePuzzle('easy', 7, had)).toEqual({ number: 7, had: [7] });
  });

  test('another puzzle can be taken only before anything is entered', () => {
    const state = start();
    const other = play(state, 'puzzle:9');
    expect(other.puzzle).toBe(9);
    refused(play(other, `${cellName(emptyOf(other)[0]!)}~1`), 'puzzle:10');
    refused(state, `puzzle:${countOf('medium')}`);
  });
});

describe('entering', () => {
  test('clues stay; a number goes in, comes out and is refused twice', () => {
    const state = start();
    const given = [...state.givens].findIndex((v) => v !== '0');
    for (const move of [`${cellName(given)}=1`, `${cellName(given)}-`, `${cellName(given)}~1`]) refused(state, move);
    const cell = cellName(emptyOf(state)[0]!);
    const filled = play(state, `${cell}=4`);
    refused(filled, `${cell}=4`);
    refused(filled, `${cell}~4`);
    expect(play(filled, `${cell}-`).cells).toBe(state.cells);
    refused(state, `${cell}-`);
    refused(state, 'no such move');
  });

  test('placing a number rubs it out of the notes around it; a marked mistake leaves them', () => {
    const state = play(start(), 'fill');
    const answer = answerOf(state);
    const cell = emptyOf(state)[0]!;
    const d = answer[cell]!;
    const neighbours = PEERS[cell]!.filter((p) => state.notes[p]! & bit(d));
    expect(neighbours.length).toBeGreaterThan(0);
    const placed = play(state, `${cellName(cell)}=${d}`);
    expect(placed.notes[cell]).toBe(0);
    for (const p of neighbours) expect(placed.notes[p]! & bit(d)).toBe(0);
    const wrong = play(state, `${cellName(cell)}?${(d % 9) + 1}`);
    expect(wrong.notes).toEqual(state.notes);
    // A mistake is no evidence when notes are filled in again.
    expect(play(wrong, `${cellName(emptyOf(wrong)[0]!)}-`, 'fill').notes.filter((_, i) => i !== cell)).toEqual(state.notes.filter((_, i) => i !== cell));
  });

  test('fill writes every possible note, and the answer is always among them', () => {
    const state = play(start(), 'fill');
    const answer = answerOf(state);
    for (const cell of emptyOf(state)) {
      expect(state.notes[cell]! & bit(answer[cell]!)).not.toBe(0);
      for (const peer of PEERS[cell]!) if (state.cells[peer] !== '0') expect(state.notes[cell]! & bit(Number(state.cells[peer]))).toBe(0);
    }
    refused(state, 'fill');
  });

  test('clashes are two of a number in a row, column or box', () => {
    const state = start();
    expect(clashes(state.cells)).toEqual([]);
    const cell = emptyOf(state)[0]!;
    const peer = PEERS[cell]!.find((p) => state.cells[p] !== '0')!;
    expect(clashes(play(state, `${cellName(cell)}=${state.cells[peer]}`).cells)).toContain(cell);
  });

  test('solved when every number is in, and nothing moves after', () => {
    const state = start();
    const answer = answerOf(state);
    const solved = play(state, ...emptyOf(state).map((cell) => `${cellName(cell)}=${answer[cell]}`));
    expect(sudokuEngine.outcome(solved)).toEqual({ won: true });
    expect(sudokuEngine.legalMoves(solved)).toEqual([]);
    refused(solved, `${cellName(emptyOf(state)[0]!)}-`);
  });

  test('undo puts back numbers and notes exactly, as far back as you like, also after reopening', () => {
    const session = SolitaireSession.start(sudokuEngine, 3, { level: 'medium' });
    const answer = answerOf(session.state);
    const before: string[] = [];
    const cells = emptyOf(session.state);
    const moves = ['fill', `${cellName(cells[0]!)}~9`, `${cellName(cells[1]!)}=${answer[cells[1]!]}`, `${cellName(cells[2]!)}?${(answer[cells[2]!]! % 9) + 1}`, `${cellName(cells[2]!)}-`, `${cellName(cells[3]!)}-`];
    for (const move of moves) {
      before.push(JSON.stringify(session.state));
      expect(session.play(move).ok, move).toBe(true);
    }
    const saved = { moves: session.moveList, state: JSON.parse(JSON.stringify(session.state)) as SudokuState, touched: true };
    expect(replay(sudokuEngine, 3, { level: 'medium' }, saved.moves).at(-1)).toEqual(saved.state);
    const again = SolitaireSession.resume(sudokuEngine, 3, { level: 'medium' }, saved);
    while (again.undo()) expect(JSON.stringify(again.state)).toBe(before.pop());
    expect(before).toEqual([]);
  });
});

test('How to play is 150 to 250 words, under the five headings', () => {
  const { sections } = manifest.howToPlay;
  expect(sections.map((s) => s.heading)).toEqual(['Goal', 'The board', 'Your turn', 'Notes', 'Hints']);
  const words = sections
    .flatMap((s) => [s.heading, ...s.body.flatMap((part) => (typeof part === 'string' ? [part] : 'list' in part ? part.list : []))])
    .join(' ')
    .split(/\s+/).length;
  expect(words).toBeGreaterThanOrEqual(150);
  expect(words).toBeLessThanOrEqual(250);
});
