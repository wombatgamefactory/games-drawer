// Where every card goes. Pure arithmetic, so layouts can be tested without a browser.
//
// A game describes its table in card units: x and width in card widths, y and height in card heights.
// The solver picks the largest card that fits the space, then squeezes long fans until they fit too.
import type { Suit } from '../engine/cards';
import type { Pile } from '../engine/solitaire';

/** Height of a card divided by its width. */
export const CARD_RATIO = 1.4;

export interface TableSpace {
  /** Pixels available. */
  width: number;
  height: number;
  orientation: 'landscape' | 'portrait';
  /** A narrow screen, such as a phone held upright. */
  compact: boolean;
}

export interface TableLayout {
  /** Total width in card widths, gaps included. Sets the card size together with `height`. */
  width: number;
  /** The least height that must fit, in card heights. Fans may use whatever is left below it. */
  height: number;
  /** Pixels. Default 150. */
  maxCardWidth?: number;
  /** Where to put the table when there is height to spare. Default `top`. */
  align?: 'top' | 'middle';
  piles: PilePlace[];
  /** Places for things that aren't cards (names, speech bubbles, scores). See CardStage.pin. */
  pins?: Pin[];
  /** Words and buttons written on the table. See CardStage.setText. */
  labels?: TableLabel[];
}

/**
 * Words on the table. CardStage draws it as `.slot.is-label[data-pile=id]`, for the game's own stylesheet;
 * a `button` can be tapped, and then reaches `tap` like an empty pile.
 */
export interface TableLabel {
  id: string;
  text: string;
  /** Left edge and top, like a pile's first card. */
  x: number;
  y: number;
  button?: boolean;
}

export interface PilePlace {
  id: string;
  /** For screen readers and messages: "Column 3". */
  label: string;
  /** Left edge of the first card, or the middle of the whole fan when `centred`. */
  x: number;
  /** Top edge, from the top of the table. */
  y?: number;
  /** Instead of `y`: the gap below the card, from the bottom of the space, in card heights. */
  bottom?: number;
  centred?: boolean;
  /** 1 is full size. Smaller for a hand that is only shown as backs. */
  scale?: number;
  fan?: Fan;
  /** What to draw where the first card would be. Default `none`: nothing, and nothing to tap when empty. */
  slot?: 'none' | 'outline' | 'again' | { suit: Suit } | { text: string };
  /** Cards fade away here: for cards taken out of the game. */
  hidden?: boolean;
  /** Raise one pile above others that overlap it. */
  layer?: number;
  /**
   * For a pile that does something when tapped, such as a stock: what it does, "Stock: turn over a card".
   * Its top card can then be reached by keyboard and VoiceOver under this name, though it lies face down.
   * Piles given the same words are one control: the uppermost with cards in it.
   */
  press?: string;
}

export interface Fan {
  direction: 'down' | 'right';
  /** Step after a face-up card, as a fraction of the card's height (down) or width (right). */
  up: number;
  /** Step after a face-down card. */
  down: number;
  /** Spread only this many of the top cards; the rest lie squared underneath. */
  last?: number;
  /** The fan's whole length in card heights (down) or widths (right). Default: to the edge of the space. */
  room?: number;
}

export interface Pin {
  id: string;
  /** The point the element's middle sits on. */
  x: number;
  y?: number;
  bottom?: number;
}

export interface PlacedCard {
  id: string;
  pile: string;
  index: number;
  faceUp: boolean;
  x: number;
  y: number;
  z: number;
  scale: number;
  /** Completely underneath others in a squared pile, so not worth drawing. */
  buried: boolean;
  hidden: boolean;
}

export interface PlacedPile {
  place: PilePlace;
  /** The first card's position. */
  x: number;
  y: number;
  /** The area that counts as this pile when a card is dropped. */
  right: number;
  bottom: number;
  scale: number;
}

export interface SolvedLayout {
  cardWidth: number;
  cardHeight: number;
  cards: PlacedCard[];
  piles: Map<string, PlacedPile>;
  pins: Map<string, { x: number; y: number }>;
  labels: Map<string, { label: TableLabel; x: number; y: number }>;
}

/** Pixels kept clear all round. */
export const EDGE = 8;
/** However long the fan, never less than this fraction between cards. */
const TIGHTEST_DOWN = 0.035;

export function describeSpace(width: number, height: number): TableSpace {
  return { width, height, orientation: width >= height ? 'landscape' : 'portrait', compact: Math.min(width, height) < 560 };
}

export function solveLayout(layout: TableLayout, piles: readonly Pile[], space: { width: number; height: number }): SolvedLayout {
  const innerWidth = Math.max(40, space.width - EDGE * 2);
  const innerHeight = Math.max(40, space.height - EDGE * 2);
  const cardWidth = Math.floor(
    Math.max(24, Math.min(layout.maxCardWidth ?? 150, innerWidth / layout.width, innerHeight / (layout.height * CARD_RATIO))) * 2,
  ) / 2;
  const cardHeight = cardWidth * CARD_RATIO;
  const left = EDGE + (innerWidth - layout.width * cardWidth) / 2;
  const spare = innerHeight - layout.height * cardHeight;
  const top = EDGE + (layout.align === 'middle' ? Math.max(0, spare / 2) : 0);
  const floor = space.height - EDGE;

  const vertical = (spot: { y?: number; bottom?: number }, height: number): number =>
    spot.bottom !== undefined ? floor - spot.bottom * cardHeight - height : top + (spot.y ?? 0) * cardHeight;

  const cards: PlacedCard[] = [];
  const placed = new Map<string, PlacedPile>();
  const contents = new Map(piles.map((pile) => [pile.id, pile.cards]));

  layout.piles.forEach((place) => {
    const pile = contents.get(place.id) ?? [];
    const scale = place.scale ?? 1;
    const w = cardWidth * scale;
    const h = cardHeight * scale;
    const fan = place.fan;
    const y = vertical(place, h);
    let x = left + place.x * cardWidth;

    const steps = pile.slice(0, -1).map((card, i) => {
      if (!fan || (fan.last !== undefined && i < pile.length - fan.last)) return 0;
      return (card.faceUp ? fan.up : fan.down) * (fan.direction === 'down' ? h : w);
    });
    if (fan) {
      const size = fan.direction === 'down' ? h : w;
      const unit = fan.direction === 'down' ? cardHeight : cardWidth;
      const edge = fan.direction === 'down' ? floor - y : place.centred ? layout.width * cardWidth : left + layout.width * cardWidth - x;
      const room = Math.max(0, (fan.room !== undefined ? Math.min(fan.room * unit, fan.direction === 'down' ? edge : Infinity) : edge) - size);
      squeeze(steps, pile.map((card) => card.faceUp), room, TIGHTEST_DOWN * size);
    }
    const length = steps.reduce((sum, step) => sum + step, 0);
    if (place.centred) x -= (fan?.direction === 'right' ? length + w : w) / 2;

    let offset = 0;
    pile.forEach((card, index) => {
      const below = pile.length - 1 - index;
      const squared = steps.slice(index).every((step) => step === 0);
      cards.push({
        id: card.id,
        pile: place.id,
        index,
        faceUp: card.faceUp,
        x: x + (fan?.direction === 'right' ? offset : 0),
        y: y + (fan?.direction === 'down' ? offset : 0),
        z: index + 1 + (place.layer ?? 0) * 110,
        scale,
        buried: squared && below > 2,
        hidden: place.hidden ?? false,
      });
      offset += steps[index] ?? 0;
    });
    placed.set(place.id, {
      place,
      x,
      y,
      right: x + w + (fan?.direction === 'right' ? length : 0),
      bottom: y + h + (fan?.direction === 'down' ? length : 0),
      scale,
    });
  });

  const pins = new Map((layout.pins ?? []).map((pin) => [pin.id, { x: left + pin.x * cardWidth, y: vertical(pin, 0) }]));
  const labels = new Map(
    (layout.labels ?? []).map((label) => [label.id, { label, x: left + label.x * cardWidth, y: top + label.y * cardHeight }]),
  );
  return { cardWidth, cardHeight, cards, piles: placed, pins, labels };
}

/** Shrinks the steps to fit: face-down cards first, since there is nothing on them to read. */
function squeeze(steps: number[], faceUp: boolean[], room: number, tightest: number): void {
  const total = (wanted: boolean): number => steps.reduce((sum, step, i) => sum + (faceUp[i] === wanted ? step : 0), 0);
  let over = total(true) + total(false) - room;
  for (const side of [false, true]) {
    if (over <= 0) return;
    const now = total(side);
    if (now === 0) continue;
    const factor = Math.max(0, now - over) / now;
    let after = 0;
    steps.forEach((step, i) => {
      if (faceUp[i] !== side || step === 0) return;
      steps[i] = Math.max(Math.min(step, tightest), step * factor);
      after += steps[i]!;
    });
    over -= now - after;
  }
}
