// Card faces and backs. A face is an SVG string with viewBox 0 0 100 140, drawn here but for the pictures
// on the Aces and court cards.
// The rank and suit sit side by side in the top 26% of the card, so a card stays readable when
// only that strip shows in a column. Colours come from CSS variables (--suit-S and so on), so the
// four-colour setting needs no redrawing.
import { rankOf, suitOf } from '../engine/cards';
import type { CardId, Rank, Suit } from '../engine/cards';

/** Suit shapes, centred on 0,0 and about 20 units across. */
export const SUIT_PATHS: Record<Suit, string> = {
  H: 'M0 10C-3.2 6-10.4 2-10.4-4C-10.4-7.9-7.7-10-4.9-10C-2.6-10-.8-8.7 0-6.4C.8-8.7 2.6-10 4.9-10C7.7-10 10.4-7.9 10.4-4C10.4 2 3.2 6 0 10Z',
  D: 'M0-11.5C2.2-7.4 5-3.4 8.4 0C5 3.4 2.2 7.4 0 11.5C-2.2 7.4-5 3.4-8.4 0C-5-3.4-2.2-7.4 0-11.5Z',
  S: 'M0-11C2.2-6.6 10-3 10 3C10 6 7.8 7.7 5.5 7.7C3.5 7.7 1.9 6.7 1 5.1C1.2 7.6 2.2 9.5 4 10.8H-4C-2.2 9.5-1.2 7.6-1 5.1C-1.9 6.7-3.5 7.7-5.5 7.7C-7.8 7.7-10 6-10 3C-10-3-2.2-6.6 0-11Z',
  C: 'M4.9-5.9A4.9 4.9 0 1 1-4.9-5.9A4.9 4.9 0 1 1 4.9-5.9ZM-.3 2A4.9 4.9 0 1 1-10.1 2A4.9 4.9 0 1 1-.3 2ZM10.1 2A4.9 4.9 0 1 1 .3 2A4.9 4.9 0 1 1 10.1 2ZM-2.4-3.4H2.4L1.1 3.4C1.3 7.2 2.2 9.4 4 10.8H-4C-2.2 9.4-1.3 7.2-1.1 3.4Z',
};

const suitMark = (suit: Suit, x: number, y: number, scale: number, turned = false): string =>
  `<path d="${SUIT_PATHS[suit]}" transform="translate(${x} ${y}) scale(${scale})${turned ? ' rotate(180)' : ''}"/>`;

/** A suit by itself, for text and labels. */
export function suitSvg(suit: Suit): string {
  return `<svg class="suit-mark" viewBox="-12 -12 24 24" aria-hidden="true" style="fill:var(--suit-${suit})"><path d="${SUIT_PATHS[suit]}"/></svg>`;
}

// Pips: columns at 27, 50 and 73; the body of the card runs from y 44 to 130.
const L = 28;
const M = 50;
const R = 72;
type Pip = [x: number, y: number];
const PIPS: Partial<Record<Rank, Pip[]>> = {
  '2': [[M, 60], [M, 114]],
  '3': [[M, 56], [M, 87], [M, 118]],
  '4': [[L, 60], [R, 60], [L, 114], [R, 114]],
  '5': [[L, 58], [R, 58], [M, 87], [L, 116], [R, 116]],
  '6': [[L, 57], [R, 57], [L, 87], [R, 87], [L, 117], [R, 117]],
  '7': [[L, 57], [R, 57], [M, 72], [L, 87], [R, 87], [L, 117], [R, 117]],
  '8': [[L, 57], [R, 57], [M, 72], [L, 87], [R, 87], [M, 102], [L, 117], [R, 117]],
  '9': [[L, 53], [R, 53], [L, 75.7], [R, 75.7], [M, 87], [L, 98.3], [R, 98.3], [L, 121], [R, 121]],
  T: [[L, 53], [R, 53], [M, 64.5], [L, 75.7], [R, 75.7], [L, 98.3], [R, 98.3], [M, 109.5], [L, 121], [R, 121]],
};
const PIP_SCALE: Partial<Record<Rank, number>> = { '2': 1.35, '3': 1.25, '4': 1.25, '5': 1.15, '6': 1.1, '7': 1.02, '8': 1.02, '9': 0.92, T: 0.88 };

// The Aces, Jacks, Queens and Kings carry a drawn picture each. The build gives every file its own
// address and lists it for offline play.
const ART = import.meta.glob<string>('./art/*.webp', { eager: true, query: '?url', import: 'default' });
const artOf = (rank: Rank, suit: Suit): string => ART[`./art/${rank}${suit}.webp`]!;

const kept: HTMLImageElement[] = [];

/** Fetch and unpack the pictures ahead of need, so that a card turned over never shows an empty panel. */
export async function prepareCardArt(): Promise<void> {
  if (kept.length > 0) return;
  for (const address of Object.values(ART)) {
    const image = new Image();
    image.src = address;
    kept.push(image);
  }
  // A picture that can't be had leaves a plain panel; the rank and suit are always there.
  await Promise.allSettled(kept.map((image) => image.decode()));
}

/** The panel's rounded corners, as the card's own colour laid over the picture's square ones. */
const CORNERS = 'M6 38H94V135H6ZM11 39Q7 39 7 43V130Q7 134 11 134H89Q93 134 93 130V43Q93 39 89 39Z';

function court(rank: Rank, suit: Suit): string {
  return `<rect x="7" y="39" width="86" height="95" fill="#fdf6e6"/>
    <image x="7" y="39" width="86" height="95" href="${artOf(rank, suit)}"/>
    <path d="${CORNERS}" fill-rule="evenodd" style="fill:var(--cream-0)"/>
    <rect x="7" y="39" width="86" height="95" rx="4" fill="none" stroke="var(--suit-${suit})" stroke-width="1.1"/>`;
}

/** A bird, with the suit large and pale behind it. */
function ace(suit: Suit): string {
  return `<g opacity=".2">${suitMark(suit, 50, 88, 4.1)}</g><image x="11" y="42" width="78" height="92" href="${artOf('A', suit)}"/>`;
}

const cache = new Map<string, string>();

export function cardFaceSvg(card: CardId): string {
  const key = card.slice(0, 2);
  const held = cache.get(key);
  if (held) return held;
  const rank = rankOf(card);
  const suit = suitOf(card);
  const label = rank === 'T' ? '10' : rank;
  // The suit sits just to the right of the rank, whose width varies.
  const suitX = rank === 'T' ? 60 : rank === 'Q' || rank === 'K' || rank === 'A' ? 47 : rank === 'J' ? 38 : 42;
  let body: string;
  if (rank === 'A') body = ace(suit);
  else if (PIPS[rank]) body = PIPS[rank]!.map(([x, y]) => suitMark(suit, x, y, PIP_SCALE[rank]!, y > 88)).join('');
  else body = court(rank, suit);
  const svg = `<svg class="card-face" viewBox="0 0 100 140" aria-hidden="true"><g style="fill:var(--suit-${suit})"><text x="7" y="32" class="card-rank"${rank === 'T' ? ' textLength="37" lengthAdjust="spacingAndGlyphs"' : ''}>${label}</text>${suitMark(suit, suitX, 20.5, 1.12)}${body}</g></svg>`;
  cache.set(key, svg);
  return svg;
}

/** The back of every card, as an address usable in CSS. */
export function cardBackUrl(): string {
  const leaf = (x: number, y: number): string =>
    `<g transform="translate(${x} ${y})"><path d="M0-7.5C3.4-4.4 3.4-1.6 0 0C-3.4-1.6-3.4-4.4 0-7.5ZM0 7.5C3.4 4.4 3.4 1.6 0 0C-3.4 1.6-3.4 4.4 0 7.5ZM-6.6 0C-4-2.8-1.6-2.8 0 0C-1.6 2.8-4 2.8-6.6 0ZM6.6 0C4-2.8 1.6-2.8 0 0C1.6 2.8 4 2.8 6.6 0Z" fill="#5c9079"/><circle r="1.4" fill="#e9c877"/></g>`;
  let pattern = '';
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < (row % 2 ? 4 : 5); col++) pattern += leaf(16 + col * 17 + (row % 2 ? 8.5 : 0), 17.3 + row * 15.05);
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 140"><rect width="100" height="140" fill="#fffaf0"/><rect x="5" y="5" width="90" height="130" rx="6" fill="#2f6a53"/><rect x="8.5" y="8.5" width="83" height="123" rx="4" fill="none" stroke="#a9c9b5" stroke-width="1"/>${pattern}</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}
