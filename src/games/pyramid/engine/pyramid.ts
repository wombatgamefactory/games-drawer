// Pyramid rules. Numbers in comments (P4, G9...) are rules in the rules specification.
//
// Moves:
//   turn           the top stock card goes onto the second pile (P9)
//   redeal         turn the second pile over to make a new stock (P10)
//   p6-2+p7-3      take away two cards that make 13 (P5): any two of the pyramid cards, stock and waste
//   p7-1   waste   take away a King by itself (P6)
//
// Piles: p1-1 to p7-7 (row, then card from the left), stock, waste, gone.
import { createRng } from '../../../engine/rng';
import { standardDeck, valueOf } from '../../../engine/cards';
import type { CardId } from '../../../engine/cards';
import type { Applied, GameOptions, Move } from '../../../engine/engine';
import { hintList } from '../../../engine/solitaire';
import type { Hint, Pile, SolitaireEngine, Spot, Suggestion, Target } from '../../../engine/solitaire';
import { PLACES, coversOf } from './places';
import { solve } from './solver';

export { PLACES, coversOf };
export { ROWS } from './places';

export interface PyramidState {
  /** Redeals allowed in this game (P10): 0, 2, or -1 for as many as you like. */
  redeals: number;
  redealsUsed: number;
  /** 28 places, row by row from the top, each a card or null once taken. */
  pyramid: (CardId | null)[];
  /** Top card last. */
  stock: CardId[];
  /** Top card last. */
  waste: CardId[];
  /** Cards taken out of the game, in order. */
  gone: CardId[];
}

const refuse = (reason: string): { ok: false; reason: string } => ({ ok: false, reason });
const top = <T>(cards: readonly T[]): T | undefined => cards[cards.length - 1];

const placeOf = new Map(PLACES.map((p, index) => [p.id, index]));

/** P4 */
export const isFree = (s: PyramidState, index: number): boolean =>
  s.pyramid[index] !== null && coversOf(index).every((c) => s.pyramid[c] === null);

export const cardsLeft = (s: PyramidState): number => s.pyramid.filter((c) => c !== null).length;
export const redealsLeft = (s: PyramidState): number => (s.redeals < 0 ? Infinity : s.redeals - s.redealsUsed);
export const canRedeal = (s: PyramidState): boolean => s.stock.length === 0 && s.waste.length > 0 && redealsLeft(s) > 0;

export function create(seed: number, options: GameOptions): PyramidState {
  const deck = createRng(seed).shuffle(standardDeck()); // P1
  return {
    redeals: options.redeals === '0' ? 0 : options.redeals === 'unlimited' ? -1 : 2,
    redealsUsed: 0,
    pyramid: deck.slice(0, 28), // P2
    stock: deck.slice(28).reverse(), // P3
    waste: [],
    gone: [],
  };
}

// ---------- words ----------

const NAMES: Record<number, string> = { 1: 'Ace', 11: 'Jack', 12: 'Queen', 13: 'King' };
/** "9", "Queen" */
export const shortName = (card: CardId): string => NAMES[valueOf(card)] ?? String(valueOf(card));
const nameOfValue = (value: number): string => NAMES[value] ?? String(value);
/** "a 9", "an 8", "an Ace" */
export const aName = (value: number): string => `${value === 1 || value === 8 ? 'an' : 'a'} ${nameOfValue(value)}`;
const capital = (text: string): string => text[0]!.toUpperCase() + text.slice(1);

/** "9 chosen. Find a 4." */
export const chosenWords = (card: CardId): string => `${shortName(card)} chosen. Find ${aName(13 - valueOf(card))}.`;

// ---------- moves ----------

/** The card that can be used in this pile now (P4), if any. */
export function availableAt(s: PyramidState, pile: string): CardId | null {
  if (pile === 'stock') return top(s.stock) ?? null;
  if (pile === 'waste') return top(s.waste) ?? null;
  const index = placeOf.get(pile);
  return index !== undefined && isFree(s, index) ? s.pyramid[index]! : null;
}

export const availablePiles = (s: PyramidState): string[] =>
  [...PLACES.map((p) => p.id), 'waste', 'stock'].filter((pile) => availableAt(s, pile) !== null);

const copy = (s: PyramidState): PyramidState => ({
  redeals: s.redeals,
  redealsUsed: s.redealsUsed,
  pyramid: [...s.pyramid],
  stock: [...s.stock],
  waste: [...s.waste],
  gone: [...s.gone],
});

function coveredReason(s: PyramidState, index: number): string {
  const card = s.pyramid[index];
  if (!card) return 'That card has already gone.';
  const over = coversOf(index).filter((c) => s.pyramid[c] !== null).length;
  return `That ${shortName(card)} still has ${over === 1 ? 'a card' : 'two cards'} lying on it. Take ${over === 1 ? 'that' : 'those'} away first.`;
}

function takeOut(s: PyramidState, pile: string): void {
  if (pile === 'stock') s.gone.push(s.stock.pop()!);
  else if (pile === 'waste') s.gone.push(s.waste.pop()!);
  else {
    const index = placeOf.get(pile)!;
    s.gone.push(s.pyramid[index]!);
    s.pyramid[index] = null;
  }
}

const noMoreTurns = (s: PyramidState): string => {
  if (s.stock.length === 0 && s.waste.length === 0) return 'The spare cards are all gone.';
  return s.redeals === 0 ? 'This game goes through the spare cards just once.' : 'You’ve had both extra trips through the spare cards.';
};

function pairReason(s: PyramidState, a: string, b: string): string {
  const first = availableAt(s, a);
  if (!first) return '';
  const second = availableAt(s, b);
  if (!second) {
    const index = placeOf.get(b);
    if (index === undefined || !s.pyramid[index]) return '';
    const mine = placeOf.get(a);
    // P7: the chosen card is one of those lying on the other.
    if (mine !== undefined && coversOf(index).includes(mine) && valueOf(first) + valueOf(s.pyramid[index]!) === 13) {
      return `Your ${shortName(first)} is lying on that ${shortName(s.pyramid[index]!)}, so they can’t pair yet. A card has to be completely free first.`;
    }
    return coveredReason(s, index);
  }
  if (valueOf(first) === 13 || valueOf(second) === 13) return 'A King goes by itself: just tap it.';
  const sum = valueOf(first) + valueOf(second);
  return `${capital(aName(valueOf(first)))} and ${aName(valueOf(second))} make ${sum}, not 13. The ${shortName(first)} needs ${aName(13 - valueOf(first))}.`;
}

export function apply(s: PyramidState, move: Move): Applied<PyramidState> {
  if (move === 'turn') {
    if (s.stock.length === 0) return refuse(canRedeal(s) ? 'Turn the second pile over to go round again.' : noMoreTurns(s));
    const next = copy(s);
    next.waste.push(next.stock.pop()!);
    return { ok: true, state: next };
  }
  if (move === 'redeal') {
    if (s.stock.length > 0) return refuse('There are still spare cards to turn.');
    if (!canRedeal(s)) return refuse(noMoreTurns(s));
    const next = copy(s);
    next.stock = next.waste.reverse();
    next.waste = [];
    next.redealsUsed++;
    return { ok: true, state: next };
  }
  const piles = move.split('+');
  if (piles.length > 2 || piles.some((p) => p !== 'stock' && p !== 'waste' && !placeOf.has(p))) return refuse('That move was not understood.');
  const [a, b] = piles as [string, string | undefined];
  const first = availableAt(s, a);
  if (!first) {
    const index = placeOf.get(a);
    return refuse(index !== undefined && s.pyramid[index] ? coveredReason(s, index) : 'There is no card there.');
  }
  if (b === undefined) {
    if (valueOf(first) !== 13) return refuse(`Only a King goes by itself. The ${shortName(first)} needs ${aName(13 - valueOf(first))}.`);
  } else {
    const second = availableAt(s, b);
    if (a === b) return refuse('That’s the same card.');
    if (!second || valueOf(first) + valueOf(second) !== 13) return refuse(pairReason(s, a, b) || 'There is no card there.');
  }
  const next = copy(s);
  takeOut(next, a);
  if (b !== undefined) takeOut(next, b);
  return { ok: true, state: next };
}

/** P11 */
export const isWon = (s: PyramidState): boolean => cardsLeft(s) === 0;

// ---------- for the table ----------

export function piles(s: PyramidState): Pile[] {
  const faceUp = (id: CardId) => ({ id, faceUp: true });
  return [
    ...PLACES.map(({ id }, i) => ({ id, cards: s.pyramid[i] ? [faceUp(s.pyramid[i]!)] : [] })),
    // P3: the stock shows its top card only.
    { id: 'stock', cards: s.stock.map((id, i) => ({ id, faceUp: i === s.stock.length - 1 })) },
    { id: 'waste', cards: s.waste.map(faceUp) },
    { id: 'gone', cards: s.gone.map(faceUp) },
  ];
}

const pileCards = (s: PyramidState, pile: string): CardId[] => piles(s).find((p) => p.id === pile)?.cards.map((c) => c.id) ?? [];

function grab(s: PyramidState, at: Spot): { ok: true; count: number } | { ok: false; reason: string } {
  const cards = pileCards(s, at.pile);
  if (at.pile === 'gone' || at.index < 0 || at.index >= cards.length) return refuse('');
  if (at.pile === 'stock' || at.pile === 'waste') return at.index === cards.length - 1 ? { ok: true, count: 1 } : refuse('Only the top card can be used.');
  const index = placeOf.get(at.pile)!;
  return isFree(s, index) ? { ok: true, count: 1 } : refuse(coveredReason(s, index));
}

/** Partners for this card: pyramid cards first, lowest rows first, then the second pile, then the stock. */
function targets(s: PyramidState, at: Spot): Target[] {
  if (!grab(s, at).ok) return [];
  const value = valueOf(availableAt(s, at.pile)!);
  return availablePiles(s)
    .filter((pile) => pile !== at.pile && valueOf(availableAt(s, pile)!) + value === 13)
    .sort((a, b) => (placeOf.get(b) ?? (b === 'waste' ? -1 : -2)) - (placeOf.get(a) ?? (a === 'waste' ? -1 : -2)))
    .map((pile) => ({ pile, move: `${at.pile}+${pile}` }));
}

/** Every removal possible in this position (P5, P6). */
export function removals(s: PyramidState): Move[] {
  const free = availablePiles(s);
  const moves: Move[] = [];
  free.forEach((a, i) => {
    const value = valueOf(availableAt(s, a)!);
    if (value === 13) moves.push(a);
    else for (const b of free.slice(i + 1)) if (value + valueOf(availableAt(s, b)!) === 13) moves.push(`${a}+${b}`);
  });
  return moves;
}

/** The turn or redeal open now, if any. */
const turnMove = (s: PyramidState): Move | null => (s.stock.length > 0 ? 'turn' : canRedeal(s) ? 'redeal' : null);

export function legalMoves(s: PyramidState): Move[] {
  const turn = turnMove(s);
  return turn ? [...removals(s), turn] : removals(s);
}

/**
 * P12: look through every turn and redeal still allowed for a position that has a wanted removal.
 * Returns the first move on the way there ('' if it is here already), or null if there is none.
 */
function search(s: PyramidState, wanted: (move: Move) => boolean): Move | null {
  const seen = new Set<string>();
  let state = s;
  let first: Move = '';
  for (;;) {
    if (removals(state).some(wanted)) return first;
    // Turning never changes the order of the spare cards, so their number tells the arrangements apart.
    const key = `${state.stock.length}/${state.redeals < 0 ? 0 : state.redealsUsed}`;
    if (seen.has(key)) return null;
    seen.add(key);
    const move = turnMove(state);
    if (!move) return null;
    const applied = apply(state, move);
    if (!applied.ok) return null;
    first ||= move;
    state = applied.state;
  }
}

/** P12 */
const stuck = (s: PyramidState): boolean => !isWon(s) && search(s, () => true) === null;

// ---------- hints ----------

/**
 * The way to clearing the pyramid from each position already searched. Following it can't go round
 * in circles: a position keeps the first answer it was given, and every chain of answers ends at a win.
 */
const route = new Map<string, Move>();
const hopeless = new Set<string>();
const HINT_BUDGET = 25_000;

/** With redeals without limit, how many have been made changes nothing. */
const keyOf = (s: PyramidState): string => JSON.stringify(s.redeals < 0 ? { ...s, redealsUsed: 0 } : s);

function searchedMove(s: PyramidState): Move | null {
  const key = keyOf(s);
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
    const here = keyOf(state);
    if (route.has(here)) break;
    route.set(here, move);
    const applied = apply(state, move);
    if (!applied.ok) break;
    state = applied.state;
  }
  return route.get(key) ?? null;
}

const inPyramid = (move: Move): boolean => move.includes('p');

/**
 * When the pyramid can't be cleared from here: take as much of it as possible. Every suggestion
 * either takes a card away or moves on towards one that will, so these can't go round in circles.
 */
function steadyMove(s: PyramidState): Move | null {
  const now = removals(s);
  // Kings first, then pairs from the pyramid, then a pyramid card with a spare.
  const weight = (move: Move) => (move.includes('+') ? move.split('+').filter((p) => p.startsWith('p')).length : move.startsWith('p') ? 3 : 0.5);
  const best = now.filter(inPyramid).sort((a, b) => weight(b) - weight(a))[0];
  if (best) return best;
  const ahead = search(s, inPyramid);
  if (ahead) return ahead;
  return now[0] ?? search(s, () => true);
}

function describe(s: PyramidState, move: Move): Hint & { move: Move } {
  if (move === 'turn') {
    return { move, cards: [top(s.stock)!], to: 'turn', text: 'Turn over a spare card. There’s a pair coming.' };
  }
  if (move === 'redeal') return { move, cards: [], to: 'redeal', text: 'Turn the second pile over and go round again.' };
  const places = move.split('+');
  const cards = places.map((p) => availableAt(s, p)!);
  const where = (pile: string) => (pile === 'stock' ? ' on the stock' : pile === 'waste' ? ' on the second pile' : '');
  const text =
    places.length === 1
      ? `Take away the King${where(places[0]!)}. It goes by itself.`
      : `Take away the ${shortName(cards[0]!)}${where(places[0]!)} and the ${shortName(cards[1]!)}${where(places[1]!)}.`;
  return { move, cards, text };
}

function hint(s: PyramidState): Hint | null {
  if (isWon(s) || stuck(s)) return null;
  const move = searchedMove(s) ?? steadyMove(s);
  return move ? describe(s, listed(s, move)) : null;
}

/** A pair in the order `legalMoves` gives it, so that a hint is one of the listed moves. */
function listed(s: PyramidState, move: Move): Move {
  const other = move.split('+').reverse().join('+');
  return removals(s).includes(other) ? other : move;
}

/** G11: an uncovered King in the pyramid. Kings among the spare cards need never be taken. */
function safePlay(s: PyramidState): Move | null {
  const index = s.pyramid.findIndex((card, i) => card !== null && valueOf(card) === 13 && isFree(s, i));
  return index < 0 ? null : PLACES[index]!.id;
}

/** G12: how much a move helps, and why, in words. Lower ranks are shown first. */
function suggestion(s: PyramidState, move: Move): Suggestion {
  if (move === 'turn') {
    return { hint: { ...describe(s, move), text: 'Turn over a spare card.', why: 'That shows you the next one.' }, rank: 3, like: move };
  }
  if (move === 'redeal') return { hint: describe(s, move), rank: 3, like: move };
  const places = move.split('+');
  const fromPyramid = places.filter((place) => place !== 'stock' && place !== 'waste').length;
  const [rank, why] =
    places.length === 1
      ? [fromPyramid > 0 ? 0 : 4.5, undefined]
      : fromPyramid === 2
        ? [1, 'That takes two cards off the pyramid.']
        : fromPyramid === 1
          ? [2, 'That takes a card off the pyramid.']
          : [4, 'It only clears two spare cards.'];
  return { hint: { ...describe(s, move), ...(why ? { why } : {}) }, rank, like: move };
}

function hints(s: PyramidState): Hint[] {
  if (isWon(s)) return [];
  return hintList(
    hint(s),
    legalMoves(s).map((move) => suggestion(s, move)),
  );
}

export const pyramidEngine: SolitaireEngine<PyramidState> = {
  id: 'pyramid',
  version: 1,
  create,
  apply,
  legalMoves,
  outcome: (s) => (isWon(s) ? { won: true } : null),
  piles,
  grab,
  targets,
  whyNot: (s, at, pile) => {
    if (pile === 'turn' || pile === 'redeal' || pile === 'spent') return noMoreTurns(s);
    return pairReason(s, at.pile, pile);
  },
  nowhere: (s, at) => {
    const card = availableAt(s, at.pile);
    return card ? `There’s no ${nameOfValue(13 - valueOf(card))} free just now.` : '';
  },
  // A King goes in one tap (P6); the table's own buttons turn the stock over.
  press: (s, pile) => {
    if (pile === 'turn' || pile === 'redeal' || pile === 'spent' || (pile === 'stock' && s.stock.length === 0)) {
      const move = turnMove(s);
      return move ? { ok: true, move } : refuse(noMoreTurns(s));
    }
    const card = availableAt(s, pile);
    return card && valueOf(card) === 13 ? { ok: true, move: pile } : null;
  },
  hint,
  hints,
  safePlay,
  finish: () => null,
  stuck,
};
