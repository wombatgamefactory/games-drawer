// Spider rules. Numbers in comments (S1, G8...) are rules in the rules specification.
//
// Moves:
//   deal         one card from the stock onto each of the ten columns (S9)
//   c2>c5        the end card of column 2 to column 5
//   c2>c5:3      3 cards from column 2 to column 5
//
// Piles: st1 to st5 (the stock, one pile for each deal still to come), f1 to f8 (completed suits),
// c1 to c10.
import { cardWords, rankAbove, rankOf, rankWord, suitOf, valueOf, withArticle, RANKS } from '../../../engine/cards';
import type { CardId, Suit } from '../../../engine/cards';
import type { Applied, GameOptions, Move } from '../../../engine/engine';
import { createRng } from '../../../engine/rng';
import { hintList } from '../../../engine/solitaire';
import type { Hint, Pile, SolitaireEngine, Spot, Suggestion, Target } from '../../../engine/solitaire';
import { describe, hint } from './hint';
import { COLUMNS, DEALS, EVERY_SUIT, canDeal, completeAt, isEmpty, isRunFrom, joins, sameSuitJoin } from './table';
import type { Column, SpiderState } from './table';

export { canDeal } from './table';
export type { Column, SpiderState } from './table';

const refuse = (reason: string): { ok: false; reason: string } => ({ ok: false, reason });

const EMPTY_COLUMNS = 'Fill every empty column before dealing.'; // S10
const NO_DEALS = 'There are no more cards to deal.';

/** S2: 104 cards. Second and later copies carry a suffix, so that every card has its own id. */
export function deck(suits: 1 | 2 | 4): CardId[] {
  const used: Suit[] = suits === 1 ? ['S'] : suits === 2 ? ['S', 'H'] : ['S', 'H', 'D', 'C'];
  const copies = 8 / used.length;
  return Array.from({ length: copies }, (_, copy) =>
    used.flatMap((suit) => RANKS.map((rank) => (copy === 0 ? `${rank}${suit}` : `${rank}${suit}-${copy + 1}`))),
  ).flat();
}

export function create(seed: number, options: GameOptions): SpiderState {
  const suits = options.suits === '4' ? 4 : options.suits === '2' ? 2 : 1;
  const cards = createRng(seed).shuffle(deck(suits));
  const columns: Column[] = Array.from({ length: COLUMNS }, () => ({ down: [], up: [] }));
  // S3: 54 cards, one at a time from left to right; the last one in each column is face up.
  for (let i = 0; i < 54; i++) columns[i % COLUMNS]!.down.push(cards[i]!);
  for (const column of columns) column.up.push(column.down.pop()!);
  return { suits, moves: 0, stock: cards.slice(54).reverse(), done: [], columns };
}

const columnNumber = (pile: string): number | null => {
  const match = /^c([1-9]|10)$/.exec(pile);
  return match ? Number(match[1]) - 1 : null;
};

export const isWon = (s: SpiderState): boolean => s.done.length === EVERY_SUIT;

/** S14. The move count is kept in the state so that undo puts the score back too. */
export const scoreOf = (s: SpiderState): number => Math.max(0, 500 - s.moves + 100 * s.done.length);

/** S7 */
function uncover(column: Column): void {
  if (column.up.length === 0 && column.down.length > 0) column.up.push(column.down.pop()!);
}

/**
 * S8: take away every completed run. `placed` has just been changed by a move or a deal; its columns
 * are copies that may be altered. The position with the runs still showing goes in `via`.
 */
function settle(placed: SpiderState): Applied<SpiderState> {
  const complete = placed.columns.map((c, i) => (completeAt(c) ? i : -1)).filter((i) => i >= 0);
  if (complete.length === 0) return { ok: true, state: placed };
  const next: SpiderState = { ...placed, done: [...placed.done], columns: [...placed.columns] };
  for (const i of complete) {
    const column: Column = { down: [...next.columns[i]!.down], up: [...next.columns[i]!.up] };
    // Kept with the King last, so that it is the card seen on the finished pile.
    next.done.push(column.up.splice(column.up.length - 13, 13).reverse());
    uncover(column);
    next.columns[i] = column;
  }
  return { ok: true, state: next, via: [placed] };
}

/** S4: one rank higher, any suit, or any card into an empty column (S6). */
function fits(column: Column, card: CardId): boolean {
  const onto = column.up[column.up.length - 1];
  if (onto === undefined) return isEmpty(column);
  return valueOf(onto) === valueOf(card) + 1;
}

const SWAP = 'That would only swap one empty column for another.'; // G8
const NOT_DOWN = 'That card is face down. Move the cards on top of it first.';

function whyNotOnColumn(column: Column, card: CardId): string {
  const onto = column.up[column.up.length - 1];
  if (onto !== undefined && rankOf(card) === 'K') return 'A King can only go into an empty column.';
  if (onto !== undefined && rankOf(onto) === 'A') return 'Nothing goes on an Ace.';
  const above = rankAbove(card);
  return above === null ? SWAP : `The ${cardWords(card)} needs ${withArticle(rankWord(above))} to go on.`;
}

/** S5: why the cards from `position` upwards can't be lifted together, or '' if they can. */
function whyNotRun(column: Column, position: number): string {
  for (let i = position + 1; i < column.up.length; i++) {
    const under = column.up[i - 1]!;
    const over = column.up[i]!;
    if (valueOf(under) !== valueOf(over) + 1) {
      return `Only cards that run downwards can move together. The ${cardWords(over)} doesn’t follow the ${cardWords(under)}.`;
    }
    if (suitOf(under) !== suitOf(over)) {
      return `Only cards of one suit can move together. The ${cardWords(under)} and the ${cardWords(over)} are different suits.`;
    }
  }
  return '';
}

export function apply(s: SpiderState, move: Move): Applied<SpiderState> {
  if (move === 'deal') return deal(s);
  const parts = /^c([1-9]|10)>c([1-9]|10)(?::([1-9]|1[0-3]))?$/.exec(move);
  if (!parts) return refuse('That move was not understood.');
  const from = Number(parts[1]) - 1;
  const to = Number(parts[2]) - 1;
  const count = parts[3] === undefined ? 1 : Number(parts[3]);
  if (from === to) return refuse('Those cards are already there.');
  const source = s.columns[from]!;
  const target = s.columns[to]!;
  if (count > source.up.length) return refuse('Those cards can’t be moved together.');
  const position = source.up.length - count;
  if (!isRunFrom(source, position)) return refuse(whyNotRun(source, position));
  const lead = source.up[position]!;
  if (!fits(target, lead)) return refuse(whyNotOnColumn(target, lead));
  if (isEmpty(target) && position === 0 && source.down.length === 0) return refuse(SWAP);

  const columns = [...s.columns];
  const left: Column = { down: [...source.down], up: source.up.slice(0, position) };
  uncover(left);
  columns[from] = left;
  columns[to] = { down: [...target.down], up: [...target.up, ...source.up.slice(position)] };
  return settle({ suits: s.suits, moves: s.moves + 1, stock: s.stock, done: s.done, columns });
}

/** S9 to S11 */
function deal(s: SpiderState): Applied<SpiderState> {
  if (s.stock.length === 0) return refuse(NO_DEALS);
  if (!canDeal(s)) return refuse(EMPTY_COLUMNS);
  const stock = [...s.stock];
  const columns = s.columns.map((c) => ({ down: [...c.down], up: [...c.up] }));
  for (let i = 0; i < COLUMNS && stock.length > 0; i++) columns[i]!.up.push(stock.pop()!);
  return settle({ suits: s.suits, moves: s.moves + 1, stock, done: s.done, columns });
}

export function piles(s: SpiderState): Pile[] {
  return [
    ...Array.from({ length: DEALS }, (_, i) => ({
      id: `st${i + 1}`,
      cards: s.stock.slice(i * COLUMNS, (i + 1) * COLUMNS).map((id) => ({ id, faceUp: false })),
    })),
    ...Array.from({ length: EVERY_SUIT }, (_, i) => ({ id: `f${i + 1}`, cards: (s.done[i] ?? []).map((id) => ({ id, faceUp: true })) })),
    ...s.columns.map((c, i) => ({
      id: `c${i + 1}`,
      cards: [...c.down.map((id) => ({ id, faceUp: false })), ...c.up.map((id) => ({ id, faceUp: true }))],
    })),
  ];
}

interface Lifted {
  from: number;
  /** Position of the lead card among the face-up cards. */
  position: number;
  lead: CardId;
  count: number;
}

function lift(s: SpiderState, at: Spot): Lifted | { reason: string } {
  const from = columnNumber(at.pile);
  const column = from === null ? undefined : s.columns[from];
  if (from === null || !column || at.index < 0) return { reason: '' };
  const position = at.index - column.down.length;
  if (position < 0) return { reason: NOT_DOWN };
  const lead = column.up[position];
  if (!lead) return { reason: '' };
  const reason = whyNotRun(column, position);
  return reason ? { reason } : { from, position, lead, count: column.up.length - position };
}

const moveText = (from: number, to: number, count: number): Move => `c${from + 1}>c${to + 1}${count > 1 ? `:${count}` : ''}`;

/**
 * Best first: building in suit, then any other card, then an empty column. A move that would only
 * break up a run of one suit is never made by a single tap.
 */
function targets(s: SpiderState, at: Spot): Target[] {
  const lifted = lift(s, at);
  if ('reason' in lifted) return [];
  const { from, position, lead, count } = lifted;
  const source = s.columns[from]!;
  const under = source.up[position - 1];
  const inSuitAlready = under !== undefined && sameSuitJoin(under, lead);
  const found: (Target & { rank: number })[] = [];
  s.columns.forEach((column, to) => {
    if (to === from || !fits(column, lead)) return;
    if (isEmpty(column) && position === 0 && source.down.length === 0) return;
    const onto = column.up[column.up.length - 1];
    const inSuit = onto !== undefined && sameSuitJoin(onto, lead);
    // Of two columns in suit (or neither), the longer run is the better one to add to.
    const rank = onto === undefined ? 0 : inSuit ? 100 + joins(column) : 50;
    found.push({ pile: `c${to + 1}`, move: moveText(from, to, count), rank, dragOnly: inSuitAlready && !inSuit });
  });
  return found.sort((a, b) => b.rank - a.rank).map(({ pile, move, dragOnly }) => ({ pile, move, dragOnly }));
}

function whyNot(s: SpiderState, at: Spot, pile: string): string {
  const lifted = lift(s, at);
  if ('reason' in lifted) return lifted.reason;
  if (pile.startsWith('st')) return 'Cards can’t go back to the stock.';
  if (pile.startsWith('f')) return 'A suit leaves the table by itself once it runs from King down to Ace.';
  const column = s.columns[columnNumber(pile) ?? -1];
  if (!column) return '';
  if (isEmpty(column)) return SWAP;
  return whyNotOnColumn(column, lifted.lead);
}

function nowhere(s: SpiderState, at: Spot): string {
  const lifted = lift(s, at);
  if ('reason' in lifted) return lifted.reason;
  const above = rankAbove(lifted.lead);
  if (above === null) {
    return lifted.position === 0 && s.columns[lifted.from]!.down.length === 0
      ? 'That King is already at the top of its column.'
      : 'A King can only go into an empty column, and there isn’t one.';
  }
  return `The ${cardWords(lifted.lead)} needs ${withArticle(rankWord(above))} or an empty column, and there is neither just now.`;
}

/** Every move of a run from one column to another, including into each empty column. */
function columnMoves(s: SpiderState): { from: number; to: number; position: number; move: Move }[] {
  const found: { from: number; to: number; position: number; move: Move }[] = [];
  s.columns.forEach((source, from) => {
    for (let position = source.up.length - 1; position >= 0 && isRunFrom(source, position); position--) {
      const lead = source.up[position]!;
      s.columns.forEach((target, to) => {
        if (to === from || !fits(target, lead)) return;
        if (isEmpty(target) && position === 0 && source.down.length === 0) return;
        found.push({ from, to, position, move: moveText(from, to, source.up.length - position) });
      });
    }
  });
  return found;
}

/** S13: would this move get the player anywhere? The numbered tests are the rule's six. */
export function isHelpful(s: SpiderState, move: Move): boolean {
  const found = columnMoves(s).find((m) => m.move === move);
  return found ? helpful(s, found) : false;
}

function helpful(s: SpiderState, { from, to, position, move }: { from: number; to: number; position: number; move: Move }): boolean {
  const source = s.columns[from]!;
  const target = s.columns[to]!;
  const x = source.up[position]!;
  const y = position > 0 ? source.up[position - 1] : source.down[source.down.length - 1];
  const yIsDown = position === 0 && y !== undefined;
  const onto = target.up[target.up.length - 1];
  const yFollows = y !== undefined && valueOf(y) === valueOf(x) + 1;
  if (yIsDown) return true; // 1
  if (y === undefined && onto !== undefined) return true; // 2
  if (onto !== undefined && suitOf(onto) === suitOf(x) && !(y !== undefined && sameSuitJoin(y, x))) return true; // 3
  if (onto !== undefined && y !== undefined && !yFollows) return true; // 4
  if (y !== undefined && couldReceive(s, y, from, to)) return true; // 5
  const after = apply(s, move);
  return after.ok && after.state.done.length > s.done.length; // 6
}

/** S13.5: is there a run of y's own suit in a third column that could go on y? */
function couldReceive(s: SpiderState, y: CardId, from: number, to: number): boolean {
  return s.columns.some((column, i) => {
    if (i === from || i === to) return false;
    for (let position = column.up.length - 1; position >= 0 && isRunFrom(column, position); position--) {
      if (sameSuitJoin(y, column.up[position]!)) return true;
    }
    return false;
  });
}

/** S13 */
export function stuck(s: SpiderState): boolean {
  if (isWon(s) || s.stock.length > 0) return false;
  return !columnMoves(s).some((m) => helpful(s, m));
}

function legalMoves(s: SpiderState): Move[] {
  const moves = columnMoves(s).map((m) => m.move);
  if (s.stock.length > 0 && canDeal(s)) moves.push('deal');
  return moves;
}

/** G12: how much a move helps, and why, in words. Lower ranks are shown first. */
function suggestion(s: SpiderState, found: { from: number; to: number; position: number; move: Move }): Suggestion {
  const source = s.columns[found.from]!;
  const target = s.columns[found.to]!;
  const lead = source.up[found.position]!;
  const onto = target.up[target.up.length - 1];
  const inSuit = onto !== undefined && sameSuitJoin(onto, lead);
  const after = apply(s, found.move);
  let rank: number;
  let why: string;
  if (after.ok && after.state.done.length > s.done.length) [rank, why] = [0, 'That completes a suit.'];
  else if (!helpful(s, found)) [rank, why] = [8, 'It doesn’t get you any further yet.'];
  else if (found.position === 0 && source.down.length > 0) [rank, why] = [1, 'That turns a hidden card face up.'];
  else if (inSuit) [rank, why] = [2, 'That builds up one suit.'];
  else if (found.position === 0) [rank, why] = [2.5, 'That empties a column.'];
  else [rank, why] = onto === undefined ? [5, 'That uses the empty column.'] : [3, 'It helps, though the suits are mixed.'];
  const like = isEmpty(target) ? `c${found.from + 1}>empty:${source.up.length - found.position}` : found.move;
  const words = describe(s, { from: found.from, to: found.to, position: found.position, inSuit });
  return { hint: { ...words, why }, rank, like };
}

function hints(s: SpiderState): Hint[] {
  if (isWon(s)) return [];
  const suggestions = columnMoves(s).map((found) => suggestion(s, found));
  if (s.stock.length > 0 && canDeal(s)) {
    const pile = `st${Math.ceil(s.stock.length / COLUMNS)}`;
    const words = { move: 'deal', cards: [s.stock[s.stock.length - 1]!], to: pile, text: 'Deal the next ten cards from the stock.' };
    suggestions.push({ hint: words, rank: 4, like: 'deal' });
  }
  return hintList(hint(s, stuck(s)), suggestions);
}

export const spiderEngine: SolitaireEngine<SpiderState> = {
  id: 'spider',
  version: 1,
  create,
  apply,
  legalMoves,
  outcome: (s) => (isWon(s) ? { won: true } : null),
  piles,
  grab: (s, at) => {
    const lifted = lift(s, at);
    return 'reason' in lifted ? refuse(lifted.reason) : { ok: true, count: lifted.count };
  },
  targets,
  whyNot,
  nowhere,
  press: (s, pile) => {
    if (!pile.startsWith('st')) return null;
    if (s.stock.length === 0) return refuse(NO_DEALS);
    return canDeal(s) ? { ok: true, move: 'deal' } : refuse(EMPTY_COLUMNS);
  },
  hint: (s) => (isWon(s) ? null : hint(s, stuck(s))),
  hints,
  // A Spider game is never certain to be won until it is.
  finish: () => null,
  stuck,
};
