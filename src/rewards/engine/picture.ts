// The jigsaw: its grid (RW15), piece shapes (RW16), seed (RW18) and the order of uncovering (RW19).
import { createRng, hashText } from '../../engine/rng';
import type { Rng } from '../../engine/rng';
import { PIECES } from './values';

export interface Subject {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A central box slightly high, where faces usually are (RW19). */
export const DEFAULT_SUBJECT: Subject = { x: 0.25, y: 0.15, w: 0.5, h: 0.6 };

export interface Grid {
  cols: number;
  rows: number;
}

/** RW15: 6 by 4 if the picture is at least as wide as it is high, otherwise 4 by 6. */
export const gridFor = (width: number, height: number): Grid => (width >= height ? { cols: 6, rows: 4 } : { cols: 4, rows: 6 });

/** +1 points right (vertical edges) or down (horizontal edges). */
export interface Knobs {
  /** vertical[row][c - 1] is the edge between columns c - 1 and c. */
  vertical: number[][];
  /** horizontal[r - 1][col] is the edge between rows r - 1 and r. */
  horizontal: number[][];
}

const rngOf = (photoId: string, round: number): Rng => createRng(hashText(`${photoId}#${round}`));

function drawKnobs(rng: Rng, { cols, rows }: Grid): Knobs {
  const knob = () => (rng.next() < 0.5 ? 1 : -1);
  return {
    vertical: Array.from({ length: rows }, () => Array.from({ length: cols - 1 }, knob)),
    horizontal: Array.from({ length: rows - 1 }, () => Array.from({ length: cols }, knob)),
  };
}

export const knobsFor = (photoId: string, round: number, grid: Grid): Knobs => drawKnobs(rngOf(photoId, round), grid);

/** How much of each cell (row by row) lies inside the subject rectangle. */
export function overlaps(subject: Subject, { cols, rows }: Grid): number[] {
  const along = (a0: number, a1: number, b0: number, b1: number) => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));
  return Array.from({ length: cols * rows }, (_, i) => {
    const c = i % cols;
    const r = Math.floor(i / cols);
    const area = along(c / cols, (c + 1) / cols, subject.x, subject.x + subject.w) * along(r / rows, (r + 1) / rows, subject.y, subject.y + subject.h);
    return area * cols * rows;
  });
}

/** The cells the picture's subject is in: half or more inside, at most 12, at least one. */
function subjectCells(rng: Rng, shares: number[]): number[] {
  const ranked = rng.shuffle(shares.map((_, i) => i)).sort((a, b) => shares[b]! - shares[a]!);
  const inside = ranked.filter((i) => shares[i]! >= 0.499).slice(0, 12);
  return inside.length > 0 ? inside : [ranked[0]!];
}

/** Cell numbers (row by row) in the order they are uncovered. */
export function pieceOrder(photoId: string, round: number, width: number, height: number, subject: Subject = DEFAULT_SUBJECT): number[] {
  const rng = rngOf(photoId, round);
  const grid = gridFor(width, height);
  drawKnobs(rng, grid);
  const shares = overlaps(subject, grid);
  const chosen = subjectCells(rng, shares);
  const background = rng.shuffle(Array.from({ length: PIECES }, (_, i) => i).filter((i) => !chosen.includes(i)));
  const last = rng.shuffle(chosen).sort((a, b) => shares[a]! - shares[b]!);
  const order = [...background, ...last];
  if (last.length >= 4) {
    // Two early glimpses of the subject: the 9th and 16th pieces.
    const [first, second] = last as [number, number];
    const rest = order.filter((i) => i !== first && i !== second);
    rest.splice(8, 0, first);
    rest.splice(15, 0, second);
    return rest;
  }
  return order;
}

type Point = [number, number];
/** RW16's three cubics, as control, control, end; x along the edge, y across it. */
const CURVE: Point[] = [
  [0.35, 0], [0.42, 0.03], [0.4, 0.09],
  [0.34, 0.22], [0.66, 0.22], [0.6, 0.09],
  [0.58, 0.03], [0.65, 0], [1, 0],
];

const num = (n: number): string => String(Math.round(n * 100) / 100);
const at = ([x, y]: Point): string => `${num(x)} ${num(y)}`;

/** The points of one interior edge, from its start, in picture units. */
function edgePoints(from: Point, to: Point, across: Point, depth: number): Point[] {
  return [from, ...CURVE.map(([x, y]): Point => [from[0] + (to[0] - from[0]) * x + across[0] * y * depth, from[1] + (to[1] - from[1]) * x + across[1] * y * depth])];
}

const curves = (points: Point[]): string =>
  `C${at(points[1]!)} ${at(points[2]!)} ${at(points[3]!)}C${at(points[4]!)} ${at(points[5]!)} ${at(points[6]!)}C${at(points[7]!)} ${at(points[8]!)} ${at(points[9]!)}`;

/** An SVG path for every cell, row by row. Neighbours share exactly the same edge. */
export function piecePaths(width: number, height: number, grid: Grid, knobs: Knobs): string[] {
  const { cols, rows } = grid;
  const cw = width / cols;
  const ch = height / rows;
  const short = Math.min(cw, ch);
  const horizontal = (r: number, c: number) => edgePoints([c * cw, r * ch], [(c + 1) * cw, r * ch], [0, 1], knobs.horizontal[r - 1]![c]! * short);
  const vertical = (r: number, c: number) => edgePoints([c * cw, r * ch], [c * cw, (r + 1) * ch], [1, 0], knobs.vertical[r]![c - 1]! * short);
  const backwards = (points: Point[]) => [...points].reverse();

  return Array.from({ length: cols * rows }, (_, i) => {
    const c = i % cols;
    const r = Math.floor(i / cols);
    const top = r === 0 ? `L${at([(c + 1) * cw, 0])}` : curves(horizontal(r, c));
    const right = c === cols - 1 ? `L${at([width, (r + 1) * ch])}` : curves(vertical(r, c + 1));
    const bottom = r === rows - 1 ? `L${at([c * cw, height])}` : curves(backwards(horizontal(r + 1, c)));
    const left = c === 0 ? `L${at([0, r * ch])}` : curves(backwards(vertical(r, c)));
    return `M${at([c * cw, r * ch])}${top}${right}${bottom}${left}Z`;
  });
}
