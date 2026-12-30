// What a solitaire engine adds to the basic contract, so that the shared table can play it.
// Every card on the table is in a pile. A pile is a list of cards, the last one on top.
import type { CardId } from './cards';
import type { Engine, Move } from './engine';

export interface PileCard {
  id: CardId;
  faceUp: boolean;
}

export interface Pile {
  id: string;
  cards: PileCard[];
}

/** One card on the table: a pile and a position in it (0 is the bottom card). */
export interface Spot {
  pile: string;
  index: number;
}

export type Grab =
  /** `count` cards, from the spot to the top of its pile, move as one. */
  | { ok: true; count: number }
  /** An empty reason means "ignore the touch". */
  | { ok: false; reason: string };

export interface Target {
  pile: string;
  move: Move;
  /** Other piles that should accept a drop for the same move (any foundation, say). Not highlighted. */
  also?: string[];
  /** Legal, but a single tap won't play it: for moves a player would rarely mean by a tap. */
  dragOnly?: boolean;
}

export interface Hint {
  /** Omit when the hint is only words. */
  move?: Move;
  /** Cards to light up. */
  cards: CardId[];
  /** Pile to light up. */
  to?: string;
  /** "Move the red Seven onto the black Eight." */
  text: string;
  /** Why, in a few words, said after `text`: "That turns a card face up." */
  why?: string;
  /** More piles to light: every empty column or free cell does the same job. */
  also?: string[];
  /** The other moves this one suggestion stands for (the same card to another empty place). */
  alike?: Move[];
}

export interface SolitaireEngine<S> extends Engine<S> {
  /** Every pile, always the same ids in the same order. Every card must be in exactly one of them. */
  piles(state: S): Pile[];
  /** May the player pick up the card at this spot, and how many come with it? */
  grab(state: S, at: Spot): Grab;
  /** Where a grabbed card may go, best first. Tapping a card plays the first. */
  targets(state: S, at: Spot): Target[];
  /** Why the card at `at` can't go to `pile`, in plain words. Only called for a move that is refused. */
  whyNot(state: S, at: Spot, pile: string): string;
  /** Why a card that can be picked up has nowhere to go. */
  nowhere(state: S, at: Spot): string;
  /**
   * A pile that does something when tapped (a stock), or a card that acts by itself (a King in
   * Pyramid). Return null to treat the tap as an ordinary card tap.
   */
  press(state: S, pile: string): { ok: true; move: Move } | { ok: false; reason: string } | null;
  /** The best thing to try next, or null when there is nothing useful. */
  hint(state: S): Hint | null;
  /**
   * G12: every legal move as a suggestion, most helpful first, beginning with `hint`'s answer. Each
   * move appears once, as a suggestion's `move` or in its `alike`.
   */
  hints?(state: S): Hint[];
  /**
   * G11: the next card that is certain never to be needed again, as the move that puts it away, or
   * null. `after` is the move the player has just made, so that a card they have deliberately taken
   * back down is left where they put it.
   */
  safePlay?(state: S, after?: Move): Move | null;
  /**
   * G13: given every position since a card was last played (the one just after it first), has the
   * player now been right through the deck?
   */
  rightThrough?(states: readonly S[]): boolean;
  /** When the game is certainly won: every remaining move, in order. Otherwise null. */
  finish(state: S): Move[] | null;
  /** Rule G9. */
  stuck(state: S): boolean;
}

/** A move offered as a hint: lower `rank` is more helpful; moves with the same `like` are one suggestion. */
export interface Suggestion {
  hint: Hint & { move: Move };
  rank: number;
  like: string;
}

/** Puts suggestions in order for `SolitaireEngine.hints`, with `first` (the engine's own hint) at the front. */
export function hintList(first: Hint | null, suggestions: readonly Suggestion[]): Hint[] {
  const grouped = new Map<string, { hint: Hint & { move: Move }; rank: number; moves: Move[]; piles: string[] }>();
  for (const { hint, rank, like } of suggestions) {
    const held = grouped.get(like);
    if (!held) grouped.set(like, { hint, rank, moves: [hint.move], piles: hint.to ? [hint.to] : [] });
    else {
      held.moves.push(hint.move);
      if (hint.to && !held.piles.includes(hint.to)) held.piles.push(hint.to);
    }
  }
  let lead: { hint: Hint & { move: Move }; moves: Move[]; piles: string[] } | undefined;
  for (const [like, group] of grouped) {
    if (first?.move !== undefined && group.moves.includes(first.move)) {
      lead = group;
      grouped.delete(like);
      break;
    }
  }
  const finished = (hint: Hint, moves: readonly Move[], piles: readonly string[]): Hint => {
    const alike = moves.filter((move) => move !== hint.move);
    const also = piles.filter((pile) => pile !== hint.to);
    return { ...hint, ...(alike.length > 0 ? { alike } : {}), ...(also.length > 0 ? { also } : {}) };
  };
  const rest = [...grouped.values()].sort((a, b) => a.rank - b.rank).map((g) => finished(g.hint, g.moves, g.piles));
  if (!first) return rest;
  // The engine's own words come first, borrowing the reason from the matching suggestion if it gave none.
  const why = first.why ?? (/\. /.test(first.text) ? undefined : lead?.hint.why);
  const head = finished({ ...first, ...(why ? { why } : {}) }, lead?.moves ?? [], lead?.piles ?? []);
  return [head, ...rest];
}
