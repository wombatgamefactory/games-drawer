// Klondike rules. Numbers in comments (K1, G9...) are rules in the rules specification.
//
// Moves:
//   stock        turn 1 or 3 cards, or turn the waste over when the stock is empty (K10, K12)
//   w>c3         waste to column 3                      w>f       waste to its foundation
//   c2>c5:3      3 cards from column 2 to column 5      c2>f      column 2 to its foundation
//   fH>c4        hearts foundation back to column 4 (K8)
//
// Piles: stock, waste, fS fH fD fC, c1 to c7.
import {
  RANKS, SUITS, cardWords, colourWords, isRed, oppositeColours, rankAbove, rankOf, rankWord, standardDeck, suitOf, suitWord, valueOf,
} from '../../../engine/cards';
import type { CardId, Suit } from '../../../engine/cards';
import type { Applied, GameOptions, Move } from '../../../engine/engine';
import { createRng } from '../../../engine/rng';
import { hintList } from '../../../engine/solitaire';
import type { Hint, Pile, SolitaireEngine, Spot, Suggestion, Target } from '../../../engine/solitaire';

export interface Column {
  /** Face-down cards, bottom first. */
  down: CardId[];
  /** Face-up cards, bottom first: always a run in alternating colours. */
  up: CardId[];
}

export interface KlondikeState {
  draw: 1 | 3;
  /** Top card last. */
  stock: CardId[];
  /** Top card last. */
  waste: CardId[];
  /** How many cards are on each foundation: 0 to 13. */
  home: Record<Suit, number>;
  columns: Column[];
}

const refuse = (reason: string): { ok: false; reason: string } => ({ ok: false, reason });
const top = <T>(cards: readonly T[]): T | undefined => cards[cards.length - 1];

const copy = (s: KlondikeState): KlondikeState => ({
  draw: s.draw,
  stock: [...s.stock],
  waste: [...s.waste],
  home: { ...s.home },
  columns: s.columns.map((c) => ({ down: [...c.down], up: [...c.up] })),
});

export function create(seed: number, options: GameOptions): KlondikeState {
  const deck = createRng(seed).shuffle(standardDeck());
  const columns: Column[] = Array.from({ length: 7 }, () => ({ down: [], up: [] }));
  let next = 0;
  // K2: row by row, the first card of each row landing face up.
  for (let row = 0; row < 7; row++) {
    for (let col = row; col < 7; col++) {
      const card = deck[next++]!;
      if (col === row) columns[col]!.up.push(card);
      else columns[col]!.down.push(card);
    }
  }
  return {
    draw: options.draw === '3' ? 3 : 1,
    stock: deck.slice(next).reverse(),
    waste: [],
    home: { S: 0, H: 0, D: 0, C: 0 },
    columns,
  };
}

/** K3 */
const goesHome = (s: KlondikeState, card: CardId): boolean => s.home[suitOf(card)] === valueOf(card) - 1;

/** K4 and K6 */
function fits(column: Column, card: CardId): boolean {
  const onto = top(column.up);
  if (onto === undefined) return column.down.length === 0 && rankOf(card) === 'K';
  return valueOf(onto) === valueOf(card) + 1 && oppositeColours(onto, card);
}

const columnNumber = (pile: string): number | null => {
  const match = /^c([1-7])$/.exec(pile);
  return match ? Number(match[1]) - 1 : null;
};
const foundationSuit = (pile: string): Suit | null => {
  const match = /^f([SHDC])$/.exec(pile);
  return match ? (match[1] as Suit) : null;
};

/** K9 */
function uncover(column: Column): void {
  if (column.up.length === 0 && column.down.length > 0) column.up.push(column.down.pop()!);
}

const KING_ONLY = 'Only a King can start an empty column.';

function whyNotOnColumn(column: Column, card: CardId): string {
  const onto = top(column.up);
  if (onto === undefined) return KING_ONLY;
  if (rankOf(onto) === 'A') return 'Nothing goes on an Ace.';
  const above = rankAbove(card);
  if (above === null) return 'A King can only go into an empty column.';
  return `The ${cardWords(card)} needs a ${isRed(card) ? 'black' : 'red'} ${rankWord(above)} to go on.`;
}

function whyNotHome(s: KlondikeState, card: CardId): string {
  const suit = suitOf(card);
  const wanted = RANKS[s.home[suit]];
  if (!wanted) return `The ${suitWord(suit)} pile is finished.`;
  return `The ${suitWord(suit)} pile needs the ${rankWord(wanted)} next.`;
}

export function apply(s: KlondikeState, move: Move): Applied<KlondikeState> {
  if (move === 'stock') return turnStock(s);
  const parts = /^(w|c[1-7]|f[SHDC])>(f|c[1-7])(?::(\d{1,2}))?$/.exec(move);
  if (!parts) return refuse('That move was not understood.');
  const from = parts[1]!;
  const to = parts[2]!;
  const count = parts[3] === undefined ? 1 : Number(parts[3]);
  const next = copy(s);

  // Lift the cards.
  let cards: CardId[];
  const fromColumn = columnNumber(from);
  const fromSuit = foundationSuit(from);
  if (from === 'w') {
    if (count !== 1 || next.waste.length === 0) return refuse('There is no card there to move.');
    cards = [next.waste.pop()!];
  } else if (fromColumn !== null) {
    const column = next.columns[fromColumn]!;
    if (count < 1 || count > column.up.length) return refuse('Those cards can’t be moved together.');
    cards = column.up.splice(column.up.length - count, count);
  } else if (fromSuit) {
    if (count !== 1 || next.home[fromSuit] === 0) return refuse('There is no card there to move.');
    cards = [`${RANKS[next.home[fromSuit] - 1]!}${fromSuit}`];
    next.home[fromSuit]--;
  } else {
    return refuse('That move was not understood.');
  }
  const lead = cards[0]!;

  // Put them down.
  if (to === 'f') {
    if (fromSuit) return refuse('That card is already home.');
    if (cards.length !== 1) return refuse('Cards go to the suit piles one at a time.');
    if (!goesHome(next, lead)) return refuse(whyNotHome(next, lead));
    next.home[suitOf(lead)]++;
  } else {
    const target = columnNumber(to)!;
    if (target === fromColumn) return refuse('Those cards are already there.');
    const column = next.columns[target]!;
    if (!fits(column, lead)) return refuse(whyNotOnColumn(column, lead));
    // G8: swapping one empty place for another is not a move.
    if (fromColumn !== null && column.up.length === 0 && isEmptyColumn(next.columns[fromColumn]!)) {
      return refuse('That would only swap one empty column for another.');
    }
    column.up.push(...cards);
  }
  if (fromColumn !== null) uncover(next.columns[fromColumn]!);
  return { ok: true, state: next };
}

const isEmptyColumn = (c: Column): boolean => c.up.length === 0 && c.down.length === 0;

function turnStock(s: KlondikeState): Applied<KlondikeState> {
  if (s.stock.length === 0 && s.waste.length === 0) return refuse('There are no spare cards left.');
  const next = copy(s);
  if (next.stock.length === 0) {
    next.stock = next.waste.reverse();
    next.waste = [];
  } else {
    for (let i = 0; i < next.draw && next.stock.length > 0; i++) next.waste.push(next.stock.pop()!);
  }
  return { ok: true, state: next };
}

export const isWon = (s: KlondikeState): boolean => SUITS.every((suit) => s.home[suit] === 13);

// ---------- for the table ----------

export function piles(s: KlondikeState): Pile[] {
  return [
    { id: 'stock', cards: s.stock.map((id) => ({ id, faceUp: false })) },
    { id: 'waste', cards: s.waste.map((id) => ({ id, faceUp: true })) },
    ...SUITS.map((suit) => ({
      id: `f${suit}`,
      cards: RANKS.slice(0, s.home[suit]).map((rank) => ({ id: `${rank}${suit}`, faceUp: true })),
    })),
    ...s.columns.map((c, i) => ({
      id: `c${i + 1}`,
      cards: [...c.down.map((id) => ({ id, faceUp: false })), ...c.up.map((id) => ({ id, faceUp: true }))],
    })),
  ];
}

interface Lifted {
  /** `w`, `c3` or `fH`: the first half of a move. */
  from: string;
  lead: CardId;
  count: number;
}

function lift(s: KlondikeState, at: Spot): Lifted | { reason: string } {
  if (at.pile === 'stock') return { reason: '' };
  if (at.pile === 'waste') {
    const card = top(s.waste);
    if (!card) return { reason: '' };
    if (at.index !== s.waste.length - 1) return { reason: 'Only the top turned card can be played.' };
    return { from: 'w', lead: card, count: 1 };
  }
  const suit = foundationSuit(at.pile);
  if (suit) {
    if (s.home[suit] === 0) return { reason: '' };
    return { from: `f${suit}`, lead: `${RANKS[s.home[suit] - 1]!}${suit}`, count: 1 };
  }
  const column = s.columns[columnNumber(at.pile) ?? -1];
  if (!column) return { reason: '' };
  const position = at.index - column.down.length;
  if (position < 0) return { reason: 'That card is face down. Move the cards on top of it first.' };
  const lead = column.up[position];
  if (!lead) return { reason: '' };
  return { from: at.pile, lead, count: column.up.length - position };
}

const moveText = (from: string, to: string, count: number): Move => `${from}>${to}${count > 1 ? `:${count}` : ''}`;

function targets(s: KlondikeState, at: Spot): Target[] {
  const lifted = lift(s, at);
  if ('reason' in lifted) return [];
  const { from, lead, count } = lifted;
  const found: Target[] = [];
  if (count === 1 && !from.startsWith('f') && goesHome(s, lead)) {
    found.push({ pile: `f${suitOf(lead)}`, move: moveText(from, 'f', 1), also: SUITS.map((suit) => `f${suit}`) });
  }
  for (let i = 0; i < 7; i++) {
    const to = `c${i + 1}`;
    if (to === from) continue;
    const move = moveText(from, to, count);
    if (fits(s.columns[i]!, lead) && apply(s, move).ok) {
      found.push({ pile: to, move, dragOnly: from.startsWith('f') });
    }
  }
  return found;
}

function whyNot(s: KlondikeState, at: Spot, pile: string): string {
  const lifted = lift(s, at);
  if ('reason' in lifted) return lifted.reason;
  const { from, lead, count } = lifted;
  if (pile === 'stock' || pile === 'waste') return 'Cards can’t go back to the spare cards.';
  if (foundationSuit(pile)) {
    if (from.startsWith('f')) return 'Each suit has its own pile.';
    if (count > 1) return 'Cards go to the suit piles one at a time.';
    return whyNotHome(s, lead);
  }
  const column = s.columns[columnNumber(pile) ?? -1];
  if (!column) return '';
  if (isEmptyColumn(column) && rankOf(lead) === 'K') return 'That would only swap one empty column for another.';
  return whyNotOnColumn(column, lead);
}

/**
 * K15: every card that turning the stock can bring to the top of the waste, in the order they come up,
 * starting with the one showing now (0 turns away).
 */
export function reachableWaste(s: KlondikeState): { card: CardId; turns: number }[] {
  const found: { card: CardId; turns: number }[] = [];
  const seen = new Set<string>();
  const arrangements = new Set<number>();
  let state = s;
  for (let turns = 0; ; turns++) {
    const card = top(state.waste);
    if (card && !seen.has(card)) {
      seen.add(card);
      found.push({ card, turns });
    }
    // Turning never changes the order of the spare cards, so the size of the waste says it all.
    if (arrangements.has(state.waste.length)) return found;
    arrangements.add(state.waste.length);
    const turned = turnStock(state);
    if (!turned.ok) return found;
    state = turned.state;
  }
}

/**
 * K15.4: an emptied column is only any use if a King is waiting for it, lying on face-down cards or
 * among the spare cards.
 */
const kingWaiting = (s: KlondikeState): boolean =>
  s.columns.some((c) => c.down.length > 0 && c.up[0] !== undefined && rankOf(c.up[0]) === 'K') ||
  reachableWaste(s).some(({ card }) => rankOf(card) === 'K');

const playableNow = (s: KlondikeState, card: CardId): boolean =>
  goesHome(s, card) || s.columns.some((column) => fits(column, card));

interface Idea {
  move: Move;
  lead: CardId;
  to: string;
  count: number;
}

/** The column moves that K15 counts as helpful. */
function helpfulColumnMoves(s: KlondikeState): { turnsUp: Idea[]; exposes: Idea[]; empties: Idea[] } {
  const turnsUp: (Idea & { hidden: number })[] = [];
  const empties: Idea[] = [];
  const exposes: Idea[] = [];
  s.columns.forEach((from, i) => {
    for (let position = 0; position < from.up.length; position++) {
      const lead = from.up[position]!;
      const count = from.up.length - position;
      for (let j = 0; j < 7; j++) {
        if (j === i || !fits(s.columns[j]!, lead)) continue;
        const move = moveText(`c${i + 1}`, `c${j + 1}`, count);
        if (!apply(s, move).ok) continue;
        const idea: Idea = { move, lead, to: `c${j + 1}`, count };
        if (position === 0 && from.down.length > 0) turnsUp.push({ ...idea, hidden: from.down.length }); // K15.3
        else if (position === 0) empties.push(idea); // K15.4
        else if (goesHome(s, from.up[position - 1]!)) exposes.push(idea); // K15.5
      }
    }
  });
  turnsUp.sort((a, b) => b.hidden - a.hidden);
  return { turnsUp, exposes, empties };
}

function columnCardsReadyForHome(s: KlondikeState): Idea[] {
  return s.columns.flatMap((column, i) => {
    const card = top(column.up);
    return card && goesHome(s, card) ? [{ move: `c${i + 1}>f`, lead: card, to: `f${suitOf(card)}`, count: 1 }] : [];
  });
}

/** A card nothing on the table could still need: both cards one lower of the other colour are home. */
function safeHome(s: KlondikeState, card: CardId): boolean {
  const lower = valueOf(card) - 1;
  return lower <= 1 || SUITS.filter((suit) => oppositeColours(card, `A${suit}`)).every((suit) => s.home[suit] >= lower);
}

/** Positions looked at before giving the player the benefit of the doubt. */
const WAY_BUDGET = 4000;
const HINT_BUDGET = 4000;

const cardsHome = (s: KlondikeState): number => s.home.S + s.home.H + s.home.D + s.home.C;

/** The same columns in another order are the same position, for this purpose. */
const arrangement = (s: KlondikeState): string =>
  `${s.home.S},${s.home.H},${s.home.D},${s.home.C}|${s.columns
    .map((c) => `${c.down.join('')}:${c.up.join('')}`)
    .sort()
    .join('|')}`;

/**
 * The moves of face-up cards that can make a difference. Moving part of a run from one card to another
 * of the same rank and colour changes nothing unless the card it uncovers can then go up, or a column
 * is left empty, so the rest are left out.
 */
function tableMoves(s: KlondikeState): Move[] {
  const moves: Move[] = [];
  s.columns.forEach((from, i) => {
    const last = top(from.up);
    if (last && goesHome(s, last)) moves.push(`c${i + 1}>f`);
    from.up.forEach((lead, position) => {
      const under = from.up[position - 1];
      if (under !== undefined && !goesHome(s, under)) return;
      s.columns.forEach((onto, j) => {
        if (i === j || !fits(onto, lead)) return;
        if (isEmptyColumn(onto) && position === 0 && from.down.length === 0) return; // G8
        moves.push(moveText(`c${i + 1}`, `c${j + 1}`, from.up.length - position));
      });
    });
  });
  for (const suit of SUITS) {
    if (s.home[suit] === 0) continue;
    const card = `${RANKS[s.home[suit] - 1]!}${suit}`;
    s.columns.forEach((onto, j) => {
      if (fits(onto, card)) moves.push(`f${suit}>c${j + 1}`);
    });
  }
  return moves;
}

/**
 * K15: can anything ever be gained from here? Looks at every arrangement the face-up cards can be put
 * into, between the columns and the suit piles (K8 included), for one where a spare card can be played,
 * a face-down card turned up, or more cards can be home than now. Every win has to pass through one of
 * those, so when there is none the game certainly can't be won.
 *
 * Returns the first move on the shortest way there, '' if a spare card only needs turning to, or null.
 * With `homeCounts` false (for hints), only a spare card played or a card turned up will do, and the
 * search is shorter.
 */
export function wayOn(s: KlondikeState, homeCounts = true): Move | null {
  const spares = reachableWaste(s).map(({ card }) => card);
  if (!homeCounts && spares.length === 0 && s.columns.every((column) => column.down.length === 0)) return null;
  const budget = homeCounts ? WAY_BUDGET : HINT_BUDGET;
  const home = cardsHome(s);
  const seen = new Set([arrangement(s)]);
  const queue: { state: KlondikeState; first: Move }[] = [{ state: s, first: '' }];
  for (let at = 0; at < queue.length; at++) {
    const { state, first } = queue[at]!;
    if (spares.some((card) => playableNow(state, card))) return first;
    for (const move of tableMoves(state)) {
      const applied = apply(state, move);
      if (!applied.ok) continue;
      const next = applied.state;
      const turnedUp = next.columns.some((column, i) => column.down.length < state.columns[i]!.down.length);
      if (turnedUp || (homeCounts && cardsHome(next) > home)) return first || move;
      const key = arrangement(next);
      if (seen.has(key)) continue;
      seen.add(key);
      // Too many to look through: the player has the benefit of the doubt, and a hint does without.
      if (seen.size > budget) return homeCounts ? first || move : null;
      queue.push({ state: next, first: first || move });
    }
  }
  return null;
}

/** K15 */
const stuck = (s: KlondikeState): boolean => !isWon(s) && wayOn(s) === null;

function describe(s: KlondikeState, idea: Idea): Hint {
  const what = idea.count > 1 ? `the ${colourWords(idea.lead)} and the cards on it` : `the ${cardWords(idea.lead)}`;
  const column = s.columns[columnNumber(idea.to) ?? -1];
  const onto = column ? top(column.up) : undefined;
  const where = !column ? 'to its suit pile' : onto ? `onto the ${cardWords(onto)}` : 'into the empty column';
  const cards = piles(s).find((p) => p.cards.some((c) => c.id === idea.lead))!.cards;
  const start = cards.findIndex((c) => c.id === idea.lead);
  return {
    move: idea.move,
    cards: cards.slice(start, start + idea.count).map((c) => c.id),
    to: idea.to,
    text: `Move ${what} ${where}.`,
  };
}

function hint(s: KlondikeState): Hint | null {
  if (isWon(s)) return null;
  const home = columnCardsReadyForHome(s);
  const showing = top(s.waste);
  const wasteHome: Idea[] = showing && goesHome(s, showing) ? [{ move: 'w>f', lead: showing, to: `f${suitOf(showing)}`, count: 1 }] : [];
  const { turnsUp, exposes, empties } = helpfulColumnMoves(s);
  const lasting = (idea: Idea) => !comesStraightBack(s, idea);
  const wasteDown: Idea[] = [];
  if (showing) {
    s.columns.forEach((column, i) => {
      if (fits(column, showing)) wasteDown.push({ move: `w>c${i + 1}`, lead: showing, to: `c${i + 1}`, count: 1 });
    });
  }
  const ideas = [
    ...[...home, ...wasteHome].filter((idea) => safeHome(s, idea.lead)),
    ...turnsUp,
    // Before moves that only expose a card for the top: otherwise two such moves can undo each other for ever.
    ...home.filter(lasting),
    ...wasteHome,
    ...exposes.filter(lasting),
    ...wasteDown,
    ...(empties.length > 0 && kingWaiting(s) ? empties : []),
  ];
  if (ideas[0]) return describe(s, ideas[0]);
  if (playableComing(s)) return stockHint(s);
  // Only a rearrangement is left, such as bringing a card back down to make room for another.
  const way = wayOn(s, false) ?? wayOn(s);
  return way ? { ...suggestion(s, way, false, false).hint, why: 'It opens up a way on.' } : null;
}

/**
 * Would this move (a card going up, or one uncovering a card to go up) only be followed by bringing
 * that card back down again? Following hints must not do that for ever.
 */
function comesStraightBack(s: KlondikeState, idea: Idea): boolean {
  const applied = apply(s, idea.move);
  if (!applied.ok) return false;
  let after = applied.state;
  const from = Number(/^c(\d)/.exec(idea.move)![1]) - 1;
  if (!idea.move.endsWith('>f')) {
    const homed = apply(after, `c${from + 1}>f`);
    if (!homed.ok) return false;
    after = homed.state;
  }
  const card = top(applied.state.columns[from]!.up);
  const gone = idea.move.endsWith('>f') ? idea.lead : card!;
  return wayOn(after, false)?.startsWith(`f${suitOf(gone)}>`) ?? false;
}

const playableComing = (s: KlondikeState): boolean => reachableWaste(s).some(({ card, turns }) => turns > 0 && playableNow(s, card));

const stockHint = (s: KlondikeState): Hint & { move: Move } => ({
  move: 'stock',
  cards: s.stock.length > 0 ? [top(s.stock)!] : [],
  to: 'stock',
  text: s.stock.length > 0 ? 'Turn over the spare cards.' : 'Turn the spare cards over and go round again.',
});

/** G12: how much a move helps, and why, in words. Lower ranks are shown first. */
function suggestion(s: KlondikeState, move: Move, waiting: boolean, coming: boolean): Suggestion {
  if (move === 'stock') {
    const why = coming ? 'A card you can play is coming up.' : undefined;
    return { hint: { ...stockHint(s), ...(why ? { why } : {}) }, rank: coming ? 6 : 8, like: move };
  }
  const parts = /^(w|c[1-7]|f[SHDC])>(f|c[1-7])(?::(\d+))?$/.exec(move)!;
  const from = parts[1]!;
  const to = parts[2]!;
  const count = Number(parts[3] ?? 1);
  const column = s.columns[columnNumber(from) ?? -1];
  const suit = foundationSuit(from);
  const lead = column ? column.up[column.up.length - count]! : suit ? `${RANKS[s.home[suit] - 1]!}${suit}` : top(s.waste)!;
  const whole = column !== undefined && count === column.up.length;
  const hidden = whole ? column.down.length : 0;
  let rank: number;
  let why: string;
  if (to === 'f') {
    why = 'It’s the next card for its suit pile.';
    rank = safeHome(s, lead) ? 0 : hidden > 0 ? 1 - hidden / 10 : 2;
  } else if (suit) {
    [rank, why] = [11, 'Only if you want that card back.'];
  } else if (!column) {
    [rank, why] = [4, 'That gets a spare card into play.'];
  } else if (hidden > 0) {
    [rank, why] = [1 - hidden / 10, 'That turns a hidden card face up.'];
  } else if (whole && waiting) {
    [rank, why] = [5, 'That makes room for a King.'];
  } else if (!whole && goesHome(s, column.up[column.up.length - count - 1]!)) {
    [rank, why] = [3, 'That frees a card for the suit piles.'];
  } else {
    [rank, why] = [whole ? 9 : 10, 'It doesn’t get you any further yet.'];
  }
  const destination = s.columns[columnNumber(to) ?? -1];
  const target = to === 'f' ? `f${suitOf(lead)}` : to;
  const like = destination && isEmptyColumn(destination) ? `${from}>empty:${count}` : move;
  return { hint: { ...describe(s, { move, lead, to: target, count }), move, why }, rank, like };
}

function hints(s: KlondikeState): Hint[] {
  if (isWon(s)) return [];
  const waiting = kingWaiting(s);
  const coming = playableComing(s);
  return hintList(hint(s), legalMoves(s).map((move) => suggestion(s, move, waiting, coming)));
}

/** G11: may this card go up for good? In Draw 3 the turned cards are left to the player. */
function safePlay(s: KlondikeState, after?: Move): Move | null {
  // A card just brought back down (K8) stays where the player put it.
  const kept = /^f[SHDC]>(c[1-7])$/.exec(after ?? '')?.[1];
  const ready = columnCardsReadyForHome(s).filter((idea) => idea.move !== `${kept}>f`);
  const showing = top(s.waste);
  if (s.draw === 1 && showing && goesHome(s, showing)) ready.push({ move: 'w>f', lead: showing, to: `f${suitOf(showing)}`, count: 1 });
  return ready.filter((idea) => safeHome(s, idea.lead)).sort((a, b) => valueOf(a.lead) - valueOf(b.lead))[0]?.move ?? null;
}

/**
 * G13: has every card the stock could show since the last card was played now come up? While the card
 * showing can be played, not yet: the player is looking at it, and is told only if they turn past it.
 */
function rightThrough(states: readonly KlondikeState[]): boolean {
  const start = states[0];
  if (!start || states.length < 2) return false;
  const now = states[states.length - 1]!;
  const showing = top(now.waste);
  if (showing && playableNow(now, showing)) return false;
  const seen = new Set(states.map((state) => top(state.waste)));
  return reachableWaste(start).every(({ card }) => seen.has(card));
}

/** K14 */
function finish(s: KlondikeState): Move[] | null {
  if (isWon(s) || s.stock.length > 0 || s.waste.length > 0 || s.columns.some((c) => c.down.length > 0)) return null;
  const moves: Move[] = [];
  let state = s;
  while (!isWon(state)) {
    // Lowest first, so that the suits go up together.
    const ready = columnCardsReadyForHome(state).sort((a, b) => valueOf(a.lead) - valueOf(b.lead))[0];
    if (!ready) return null;
    const applied = apply(state, ready.move);
    if (!applied.ok) return null;
    moves.push(ready.move);
    state = applied.state;
  }
  return moves;
}

function legalMoves(s: KlondikeState): Move[] {
  const moves = new Set<Move>();
  for (const pile of piles(s)) {
    pile.cards.forEach((card, index) => {
      if (card.faceUp) for (const target of targets(s, { pile: pile.id, index })) moves.add(target.move);
    });
  }
  if (s.stock.length + s.waste.length > 0) moves.add('stock');
  return [...moves];
}

export const klondikeEngine: SolitaireEngine<KlondikeState> = {
  id: 'klondike',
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
  nowhere: (s, at) => {
    const lifted = lift(s, at);
    if ('reason' in lifted) return lifted.reason;
    if (rankOf(lifted.lead) === 'K') return 'A King needs an empty column, or its own pile once that has reached the Queen.';
    return `There is nowhere for the ${cardWords(lifted.lead)} to go just now.`;
  },
  press: (s, pile) => {
    if (pile !== 'stock') return null;
    return s.stock.length + s.waste.length > 0 ? { ok: true, move: 'stock' } : refuse('There are no spare cards left.');
  },
  hint,
  hints,
  safePlay,
  rightThrough,
  finish,
  stuck,
};
