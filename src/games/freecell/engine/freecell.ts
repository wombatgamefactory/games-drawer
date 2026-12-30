// FreeCell rules. Numbers in comments (F1, G8...) are rules in the rules specification.
//
// Moves (a run is one move, F9):
//   c2>c5:3      3 cards from column 2 to column 5      c2>f      column 2 to its home pile
//   c2>cell1     end card of column 2 to free cell 1    cell1>c5  free cell 1 to column 5
//   cell1>f      free cell 1 to its home pile
//
// Piles: cell1 to cell4, fS fH fD fC, c1 to c8.
import {
  RANKS, SUITS, cardWords, isRed, oppositeColours, rankAbove, rankOf, rankWord, standardDeck, suitOf, suitWord, valueOf, withArticle,
} from '../../../engine/cards';
import type { CardId, Suit } from '../../../engine/cards';
import type { Applied, GameOptions, Move } from '../../../engine/engine';
import { createRng } from '../../../engine/rng';
import { hintList } from '../../../engine/solitaire';
import type { Hint, Pile, SolitaireEngine, Spot, Suggestion, Target } from '../../../engine/solitaire';
import { solve } from './solver';

export interface FreeCellState {
  /** Four places, each one card or none. */
  cells: (CardId | null)[];
  /** How many cards are on each home pile: 0 to 13. */
  home: Record<Suit, number>;
  /** Eight columns, bottom card first. Everything is face up. */
  columns: CardId[][];
}

const refuse = (reason: string): { ok: false; reason: string } => ({ ok: false, reason });
const top = <T>(cards: readonly T[]): T | undefined => cards[cards.length - 1];

export const CELLS = ['cell1', 'cell2', 'cell3', 'cell4'] as const;
export const COLUMNS = ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8'] as const;

const cellNumber = (pile: string): number => (CELLS as readonly string[]).indexOf(pile);
const columnNumber = (pile: string): number => (COLUMNS as readonly string[]).indexOf(pile);
const homeSuit = (pile: string): Suit | null => (/^f[SHDC]$/.test(pile) ? (pile[1] as Suit) : null);

/** F1, F2 */
export function create(seed: number, _options: GameOptions): FreeCellState {
  const columns: CardId[][] = Array.from({ length: 8 }, () => []);
  createRng(seed)
    .shuffle(standardDeck())
    .forEach((card, i) => columns[i % 8]!.push(card));
  return { cells: [null, null, null, null], home: { S: 0, H: 0, D: 0, C: 0 }, columns };
}

/** F4 */
export const goesHome = (s: FreeCellState, card: CardId): boolean => s.home[suitOf(card)] === valueOf(card) - 1;

/** F5: may `card` lie directly on `onto`? */
export const goesOn = (card: CardId, onto: CardId): boolean => valueOf(onto) === valueOf(card) + 1 && oppositeColours(onto, card);

/** F5, F6 */
export function fits(column: readonly CardId[], card: CardId): boolean {
  const onto = top(column);
  return onto === undefined || goesOn(card, onto);
}

/** Do the cards from `start` to the end of the column make a run? */
export function isRun(column: readonly CardId[], start: number): boolean {
  for (let i = start + 1; i < column.length; i++) if (!goesOn(column[i]!, column[i - 1]!)) return false;
  return true;
}

/** F9: (E + 1) x 2^C. */
export const runLimit = (emptyCells: number, emptyColumns: number): number => (emptyCells + 1) * 2 ** emptyColumns;

export const emptyCells = (s: FreeCellState): number => s.cells.filter((c) => c === null).length;
/** Empty columns, not counting the one the cards are going to. */
export const spareColumns = (s: FreeCellState, to: number): number => s.columns.filter((c, i) => i !== to && c.length === 0).length;

/** F9: the longest run that may go to this column now. */
export const limitTo = (s: FreeCellState, to: number): number => runLimit(emptyCells(s), spareColumns(s, to));

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;

/** "You can move 3 cards at the moment, because 2 free cells are empty." */
export function limitMessage(s: FreeCellState, to: number): string {
  const e = emptyCells(s);
  const c = spareColumns(s, to);
  const intoEmpty = s.columns[to]!.length === 0;
  const n = runLimit(e, c);
  const what = `${n === 1 ? 'only 1 card' : `${n} cards`}${intoEmpty ? ' into an empty column' : ''}`;
  const parts = [e > 0 ? plural(e, 'free cell') : '', c > 0 ? plural(c, intoEmpty ? 'other column' : 'column') : ''].filter(Boolean);
  const why = parts.length === 0 ? `no free cells or ${intoEmpty ? 'other ' : ''}columns are empty` : `${parts.join(' and ')} ${parts.length === 1 && e + c === 1 ? 'is' : 'are'} empty`;
  return `You can move ${what} at the moment, because ${why}.`;
}

function fitReason(column: readonly CardId[], card: CardId): string {
  const onto = top(column)!;
  if (rankOf(onto) === 'A') return 'Nothing goes on an Ace.';
  const above = rankAbove(card);
  if (above === null) return 'A King can only go into an empty column.';
  return `The ${cardWords(card)} needs ${withArticle(`${isRed(card) ? 'black' : 'red'} ${rankWord(above)}`)} to go on.`;
}

function homeReason(s: FreeCellState, card: CardId): string {
  const suit = suitOf(card);
  const wanted = RANKS[s.home[suit]];
  if (!wanted) return `The ${suitWord(suit)} pile is finished.`;
  return `The ${suitWord(suit)} pile needs the ${rankWord(wanted)} next.`;
}

const copy = (s: FreeCellState): FreeCellState => ({
  cells: [...s.cells],
  home: { ...s.home },
  columns: s.columns.map((c) => [...c]),
});

/** Why these cards can't go there (F4 to F9, G8), or null if they can. `cards` is the run being moved. */
function refusal(s: FreeCellState, from: string, to: string, cards: readonly CardId[]): string | null {
  const count = cards.length;
  const lead = cards[0]!;
  if (to === 'f') {
    if (count !== 1) return 'Cards go home one at a time.';
    return goesHome(s, lead) ? null : homeReason(s, lead);
  }
  const cell = cellNumber(to);
  if (cell >= 0) {
    // F7
    if (cellNumber(from) >= 0) return 'That card is already in a free cell.'; // G8
    if (count !== 1) return 'A free cell holds just one card.';
    return s.cells[cell] === null ? null : 'That free cell is already holding a card.';
  }
  const target = columnNumber(to);
  const source = columnNumber(from);
  if (target === source) return 'Those cards are already there.';
  const column = s.columns[target]!;
  if (!fits(column, lead)) return fitReason(column, lead);
  // G8: swapping one empty place for another is not a move.
  if (column.length === 0 && source >= 0 && s.columns[source]!.length === count) return 'That would only swap one empty column for another.';
  return count > limitTo(s, target) ? limitMessage(s, target) : null; // F9
}

export function apply(s: FreeCellState, move: Move): Applied<FreeCellState> {
  const parts = /^(c[1-8]|cell[1-4])>(f|c[1-8]|cell[1-4])(?::(\d{1,2}))?$/.exec(move);
  if (!parts) return refuse('That move was not understood.');
  const from = parts[1]!;
  const to = parts[2]!;
  const count = parts[3] === undefined ? 1 : Number(parts[3]);
  const fromCell = cellNumber(from);
  const fromColumn = columnNumber(from);

  // Which cards are being lifted (F3).
  let cards: CardId[];
  if (fromCell >= 0) {
    const card = s.cells[fromCell];
    if (!card || count !== 1) return refuse('There is no card there to move.');
    cards = [card];
  } else {
    const column = s.columns[fromColumn]!;
    if (count < 1 || count > column.length || !isRun(column, column.length - count)) return refuse('Those cards can’t be moved together.');
    cards = column.slice(column.length - count);
  }
  const reason = refusal(s, from, to, cards);
  if (reason !== null) return refuse(reason);

  // Lift them and put them down.
  const next = copy(s);
  if (fromCell >= 0) next.cells[fromCell] = null;
  else next.columns[fromColumn]!.length -= count;
  if (to === 'f') next.home[suitOf(cards[0]!)]++;
  else if (cellNumber(to) >= 0) next.cells[cellNumber(to)] = cards[0]!;
  else next.columns[columnNumber(to)]!.push(...cards);
  return { ok: true, state: next };
}

export const isWon = (s: FreeCellState): boolean => SUITS.every((suit) => s.home[suit] === 13);

// ---------- for the table ----------

const faceUp = (id: CardId) => ({ id, faceUp: true });

export function piles(s: FreeCellState): Pile[] {
  return [
    ...CELLS.map((id, i) => ({ id, cards: s.cells[i] ? [faceUp(s.cells[i]!)] : [] })),
    ...SUITS.map((suit) => ({ id: `f${suit}`, cards: RANKS.slice(0, s.home[suit]).map((rank) => faceUp(`${rank}${suit}`)) })),
    ...COLUMNS.map((id, i) => ({ id, cards: s.columns[i]!.map(faceUp) })),
  ];
}

interface Lifted {
  from: string;
  lead: CardId;
  count: number;
}

function lift(s: FreeCellState, at: Spot): Lifted | { reason: string } {
  const cell = cellNumber(at.pile);
  if (cell >= 0) {
    const card = s.cells[cell];
    return card && at.index === 0 ? { from: at.pile, lead: card, count: 1 } : { reason: '' };
  }
  if (homeSuit(at.pile)) return { reason: at.index < 0 ? '' : 'Cards that are home stay there.' }; // F8
  const column = s.columns[columnNumber(at.pile)];
  const lead = column?.[at.index];
  if (!column || !lead) return { reason: '' };
  if (!isRun(column, at.index)) return { reason: 'Only cards that go down in turn, red then black, can move together.' };
  return { from: at.pile, lead, count: column.length - at.index };
}

const moveText = (from: string, to: string, count: number): Move => `${from}>${to}${count > 1 ? `:${count}` : ''}`;

/**
 * Best first. A tap plays the first, so a free cell is not filled while something better will do:
 * home, then onto a matching card, and only then the spare places.
 */
function targets(s: FreeCellState, at: Spot): Target[] {
  const lifted = lift(s, at);
  if ('reason' in lifted) return [];
  const { from, lead, count } = lifted;
  const column = s.columns[columnNumber(from)];
  const under = column?.[column.length - count - 1];
  const settled = under !== undefined && goesOn(lead, under);
  const uncoversHome = under !== undefined && goesHome(s, under);
  const found: (Target & { order: number })[] = [];
  const cards = column ? column.slice(column.length - count) : [lead];
  const offer = (pile: string, to: string, order: number, also?: string[]) => {
    if (refusal(s, from, to, cards) === null) found.push({ pile, move: moveText(from, to, count), order, ...(also ? { also } : {}) });
  };

  if (count === 1) offer(`f${suitOf(lead)}`, 'f', 0, SUITS.map((suit) => `f${suit}`));
  COLUMNS.forEach((to, i) => {
    const onto = s.columns[i]!;
    if (onto.length > 0) offer(to, to, settled && !uncoversHome ? 3 : 1);
    // A King, or a run, belongs in an empty column; one ordinary card is better in a free cell.
    else offer(to, to, count > 1 || rankOf(lead) === 'K' ? 3.5 : 5);
  });
  if (count === 1 && cellNumber(from) < 0) for (const cell of CELLS) offer(cell, cell, uncoversHome ? 2 : 4);

  return found.sort((a, b) => a.order - b.order).map(({ order: _order, ...target }) => target);
}

/** A column that would take these cards but for F9, a matching card before an empty place. */
function tooLong(s: FreeCellState, { from, lead, count }: Lifted): number {
  const source = columnNumber(from);
  const wanting = s.columns
    .map((column, i) => ({ column, i }))
    .filter(({ column, i }) => i !== source && fits(column, lead) && !(column.length === 0 && source >= 0 && s.columns[source]!.length === count))
    .filter(({ i }) => count > limitTo(s, i))
    .sort((a, b) => b.column.length - a.column.length);
  return wanting[0]?.i ?? -1;
}

function whyNot(s: FreeCellState, at: Spot, pile: string): string {
  const lifted = lift(s, at);
  if ('reason' in lifted) return lifted.reason;
  const { from, lead, count } = lifted;
  if (cellNumber(pile) >= 0) {
    if (cellNumber(from) >= 0) return 'That card is already in a free cell.';
    if (count > 1) return 'A free cell holds just one card.';
    return 'That free cell is already holding a card.';
  }
  if (homeSuit(pile)) return count > 1 ? 'Cards go home one at a time.' : homeReason(s, lead);
  const target = columnNumber(pile);
  if (target < 0) return '';
  const applied = apply(s, moveText(from, pile, count));
  return applied.ok ? '' : applied.reason;
}

function nowhere(s: FreeCellState, at: Spot): string {
  const lifted = lift(s, at);
  if ('reason' in lifted) return lifted.reason;
  const long = tooLong(s, lifted);
  if (long >= 0) return limitMessage(s, long);
  if (lifted.count > 1) return 'There is nowhere for those cards to go just now.';
  const full = emptyCells(s) === 0 ? ' The free cells are all full.' : '';
  return `There is nowhere for the ${cardWords(lifted.lead)} to go just now.${full}`;
}

// ---------- advice ----------

export function legalMoves(s: FreeCellState): Move[] {
  const moves = new Set<Move>();
  for (const pile of piles(s)) {
    pile.cards.forEach((_card, index) => {
      for (const target of targets(s, { pile: pile.id, index })) moves.add(target.move);
    });
  }
  return [...moves];
}

/** F13 */
function stuck(s: FreeCellState): boolean {
  if (isWon(s)) return false;
  // Usually there is a card to move and a free cell for it, and that settles it.
  if (s.cells.includes(null) && s.columns.some((column) => column.length > 0)) return false;
  return legalMoves(s).length === 0;
}

/** F12: no card in any column lies on a lower one. */
export const certainlyWon = (s: FreeCellState): boolean =>
  s.columns.every((column) => column.every((card, i) => i === 0 || valueOf(card) <= valueOf(column[i - 1]!)));

/** The lowest card that can go home now, so that the suits go up together. */
function lowestHome(s: FreeCellState): { move: Move; card: CardId } | null {
  const ready = [
    ...COLUMNS.map((from, i) => ({ move: `${from}>f`, card: top(s.columns[i]!) })),
    ...CELLS.map((from, i) => ({ move: `${from}>f`, card: s.cells[i] ?? undefined })),
  ]
    .filter((x): x is { move: string; card: CardId } => x.card !== undefined && goesHome(s, x.card))
    .sort((a, b) => valueOf(a.card) - valueOf(b.card));
  return ready[0] ?? null;
}

function finish(s: FreeCellState): Move[] | null {
  if (isWon(s) || !certainlyWon(s)) return null;
  const moves: Move[] = [];
  let state = s;
  while (!isWon(state)) {
    const ready = lowestHome(state);
    if (!ready) return null;
    const applied = apply(state, ready.move);
    if (!applied.ok) return null;
    moves.push(ready.move);
    state = applied.state;
  }
  return moves;
}

/**
 * The way to a win from each position already searched. Following it can't go round in circles: a
 * position keeps the first answer it was given, and every chain of answers ends at a win.
 */
const route = new Map<string, Move>();
const hopeless = new Set<string>();
const HINT_BUDGET = 6000;

function searchedMove(s: FreeCellState): Move | null {
  const key = JSON.stringify(s);
  const known = route.get(key);
  if (known) return known;
  if (hopeless.has(key)) return null;
  if (route.size > 20_000) route.clear();
  if (hopeless.size > 5000) hopeless.clear();
  const line = solve(s, HINT_BUDGET);
  if (!line || line.length === 0) {
    hopeless.add(key);
    return null;
  }
  let state = s;
  for (const move of line) {
    const here = JSON.stringify(state);
    if (route.has(here)) break;
    route.set(here, move);
    const applied = apply(state, move);
    if (!applied.ok) break;
    state = applied.state;
  }
  return route.get(key) ?? null;
}

/**
 * When no way to a win is in sight, only moves that make real progress: home, onto a matching card
 * from somewhere worse, a King into a space, or parking one card that lets another go home. None of
 * these can undo each other.
 */
function steadyMove(s: FreeCellState): Move | null {
  const home = lowestHome(s);
  if (home) return home.move;
  const joins: { move: Move; weight: number }[] = [];
  s.cells.forEach((card, c) => {
    if (!card) return;
    s.columns.forEach((column, i) => {
      if (column.length > 0 && goesOn(card, top(column)!)) joins.push({ move: `${CELLS[c]}>${COLUMNS[i]}`, weight: 3 });
      else if (column.length === 0 && rankOf(card) === 'K') joins.push({ move: `${CELLS[c]}>${COLUMNS[i]}`, weight: 1 });
    });
  });
  s.columns.forEach((from, i) => {
    for (let start = 0; start < from.length; start++) {
      const lead = from[start]!;
      if (!isRun(from, start) || (start > 0 && goesOn(lead, from[start - 1]!))) continue;
      const count = from.length - start;
      s.columns.forEach((onto, j) => {
        if (i === j || onto.length === 0 || !goesOn(lead, top(onto)!) || count > limitTo(s, j)) return;
        joins.push({ move: moveText(COLUMNS[i]!, COLUMNS[j]!, count), weight: start === 0 ? 4 : 2 });
      });
    }
  });
  const best = joins.sort((a, b) => b.weight - a.weight)[0];
  if (best) return best.move;
  const cell = s.cells.indexOf(null);
  if (cell < 0) return null;
  const parking = s.columns.findIndex((column) => {
    const [under, last] = [column[column.length - 2], top(column)];
    return under !== undefined && !goesOn(last!, under) && goesHome(s, under);
  });
  return parking < 0 ? null : `${COLUMNS[parking]}>${CELLS[cell]}`;
}

function describe(s: FreeCellState, move: Move): Hint & { move: Move } {
  const [, from, to, many] = /^(\w+)>(\w+)(?::(\d+))?$/.exec(move)!;
  const count = Number(many ?? 1);
  const source = piles(s).find((p) => p.id === from)!.cards;
  const cards = source.slice(source.length - count).map((c) => c.id);
  const what = `the ${cardWords(cards[0]!)}${count > 1 ? ' and the cards on it' : ''}`;
  const column = s.columns[columnNumber(to!)];
  const onto = column ? top(column) : undefined;
  const where = to === 'f' ? 'home' : !column ? 'into a free cell' : onto ? `onto the ${cardWords(onto)}` : 'into the empty column';
  return { move, cards, to: to === 'f' ? `f${suitOf(cards[0]!)}` : to!, text: `Move ${what} ${where}.` };
}

function hint(s: FreeCellState): Hint | null {
  if (isWon(s) || stuck(s)) return null;
  const move = (certainlyWon(s) ? lowestHome(s)?.move : null) ?? searchedMove(s) ?? steadyMove(s);
  if (move) return describe(s, move);
  return { cards: [], text: 'I can’t see a way through from here. Undo a few moves and try another way.' };
}

/** Both cards one lower of the other colour are home, so nothing can ever need this one. */
function safeHome(s: FreeCellState, card: CardId): boolean {
  const lower = valueOf(card) - 1;
  return lower <= 1 || SUITS.filter((suit) => oppositeColours(card, `A${suit}`)).every((suit) => s.home[suit] >= lower);
}

/** G11 */
function safePlay(s: FreeCellState): Move | null {
  const ready = [
    ...COLUMNS.map((from, i) => ({ move: `${from}>f`, card: top(s.columns[i]!) })),
    ...CELLS.map((from, i) => ({ move: `${from}>f`, card: s.cells[i] ?? undefined })),
  ]
    .filter((x): x is { move: string; card: CardId } => x.card !== undefined && goesHome(s, x.card) && safeHome(s, x.card))
    .sort((a, b) => valueOf(a.card) - valueOf(b.card));
  return ready[0]?.move ?? null;
}

/** G12: how much a move helps, and why, in words. Lower ranks are shown first. */
function suggestion(s: FreeCellState, move: Move): Suggestion {
  const [, from, to, many] = /^(\w+)>(\w+)(?::(\d+))?$/.exec(move)!;
  const count = Number(many ?? 1);
  const column = s.columns[columnNumber(from!)];
  const lead = column ? column[column.length - count]! : s.cells[cellNumber(from!)]!;
  const under = column?.[column.length - count - 1];
  const settled = under !== undefined && goesOn(lead, under);
  const uncoversHome = under !== undefined && goesHome(s, under);
  const empties = column !== undefined && under === undefined;
  const onto = s.columns[columnNumber(to!)];
  let like = move;
  let rank: number;
  let why: string;
  if (to === 'f') {
    [rank, why] = [safeHome(s, lead) ? 0 : 1, 'It’s the next card for its home pile.'];
  } else if (cellNumber(to!) >= 0) {
    like = `${from}>cell`;
    if (uncoversHome) [rank, why] = [3.5, 'That frees a card to go home.'];
    else if (empties) [rank, why] = [5, 'That empties a column.'];
    else [rank, why] = [settled ? 9 : 6.5, 'It gets that card out of the way, but fills a free cell.'];
  } else if (onto!.length === 0) {
    like = `${from}>empty:${count}`;
    if (rankOf(lead) === 'K') [rank, why] = [4, 'A King does well in an empty column.'];
    else if (!column) [rank, why] = [6, 'That empties a free cell.'];
    else [rank, why] = [uncoversHome ? 3.6 : 7, uncoversHome ? 'That frees a card to go home.' : 'It uses up an empty column.'];
  } else if (!column) {
    [rank, why] = [2, 'That empties a free cell.'];
  } else if (uncoversHome) {
    [rank, why] = [2.2, 'That frees a card to go home.'];
  } else if (empties) {
    [rank, why] = [2.4, 'That empties a column.'];
  } else {
    [rank, why] = settled ? [8, 'It doesn’t get you any further yet.'] : [3, 'That puts the cards in a better order.'];
  }
  return { hint: { ...describe(s, move), why }, rank, like };
}

function hints(s: FreeCellState): Hint[] {
  if (isWon(s)) return [];
  return hintList(
    hint(s),
    legalMoves(s).map((move) => suggestion(s, move)),
  );
}

export const freecellEngine: SolitaireEngine<FreeCellState> = {
  id: 'freecell',
  version: 1,
  create,
  apply,
  legalMoves,
  outcome: (s) => (isWon(s) ? { won: true } : null), // F11
  piles,
  grab: (s, at) => {
    const lifted = lift(s, at);
    return 'reason' in lifted ? refuse(lifted.reason) : { ok: true, count: lifted.count };
  },
  targets,
  whyNot,
  nowhere,
  press: () => null,
  hint,
  hints,
  safePlay,
  finish,
  stuck,
};
