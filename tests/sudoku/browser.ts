// Help for the Sudoku browser tests.
import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { solve } from '../../src/games/sudoku/engine/logic';
import { cellName, sudokuEngine, valuesOf } from '../../src/games/sudoku/engine/sudoku';
import { openHome } from '../helpers/app';

export interface Puzzle {
  answer: number[];
  givens: string;
  /** The names of the empty squares, in reading order. */
  empty: string[];
  answerAt(name: string): number;
}

export async function ready(page: Page): Promise<void> {
  await expect(page.locator('.sudoku[data-ready]')).toBeVisible();
}

/** Start the puzzle a seed names, at a level. Only works when no Sudoku is in progress. */
export async function openPuzzle(page: Page, seed: number, level = 'gentle'): Promise<Puzzle> {
  await openHome(page);
  await page.goto(`./#/play/sudoku?seed=${seed}&level=${level}`);
  await ready(page);
  return puzzle(seed, level);
}

export function puzzle(seed: number, level: string): Puzzle {
  const state = sudokuEngine.create(seed, { level });
  const answer = solve(valuesOf(state.givens)).values;
  const name = (cell: number) => cellName(cell);
  return {
    answer,
    givens: state.givens,
    empty: [...state.givens].flatMap((v, i) => (v === '0' ? [name(i)] : [])),
    answerAt: (wanted) => answer['abcdefghi'.indexOf(wanted[0]!) * 9 + Number(wanted[1]) - 1]!,
  };
}

export const cell = (page: Page, name: string) => page.locator(`[data-cell="${name}"]`);
export const number = (page: Page, digit: number) => page.locator(`[data-digit="${digit}"]`);
export const tool = (page: Page, id: string) => page.locator(`[data-id="${id}"]`);
export const say = (page: Page) => page.locator('.sudoku-say');

/** What the board shows, square by square: the figure or the notes, and how it is marked. */
export const picture = (page: Page) =>
  page.locator('.sudoku-cell').evaluateAll((squares) =>
    squares.map((s) => `${s.getAttribute('data-cell')} ${s.textContent} ${['is-given', 'is-entered', 'is-wrong', 'is-clash'].filter((c) => s.classList.contains(c)).join(' ')}`),
  );
