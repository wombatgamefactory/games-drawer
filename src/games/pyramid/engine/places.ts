// Where the 28 places of the pyramid are, and what lies on what.

export const ROWS = 7;
export const PLACES: readonly { id: string; row: number; i: number }[] = Array.from({ length: ROWS }, (_, r) =>
  Array.from({ length: r + 1 }, (_c, i) => ({ id: `p${r + 1}-${i + 1}`, row: r + 1, i: i + 1 })),
).flat();
/** P2: card i of row r is covered by cards i and i+1 of row r+1. Places are numbered from 0, row by row. */
export function coversOf(index: number): number[] {
  const { row } = PLACES[index]!;
  return row === ROWS ? [] : [index + row, index + row + 1];
}
