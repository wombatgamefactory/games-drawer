// Where the cards sit, and which pile each card is in.
import type { CardId } from '../../engine/cards';
import type { Pile } from '../../engine/solitaire';
import type { PilePlace, TableLayout, TableSpace } from '../../table/layout';
import { sortHand } from './engine/cards';
import { SEATS, sittingOut } from './engine/euchre';
import type { EuchreState, Seat } from './engine/euchre';
import { wasPickedUp, viewFor } from './engine/view';

const RATIO = 1.4;
const MAX_CARD = 130;

export function layout(space: TableSpace): TableLayout {
  const wide = space.orientation === 'landscape';
  const width = wide ? 9 : 6.6;
  const least = wide ? 4.5 : 5.4;
  const cardWidth = Math.min(MAX_CARD, (space.width - 16) / width, (space.height - 16) / (least * RATIO));
  // The table's height in card heights: spare room goes round the trick, in the middle.
  const height = (space.height - 16) / (cardWidth * RATIO);
  const mid = width / 2;
  // On a phone held upright the two boards take the top of the table, so the partner sits below them.
  const phone = space.compact && !wide;
  const top = phone ? 1.95 : 0;
  const centre = (top + 0.95 + height - 1.4) / 2;
  // The turned-up card sits high, clear of the bidding panel below it.
  const upcard = top + (wide || phone ? 0.98 : 1.5);
  const side = wide ? 1.25 : 0.72;
  const reach = wide ? 1.3 : 1.2;
  const backs = { direction: 'right', up: 0.22, down: 0.22 } as const;
  const hand = (id: string, label: string, x: number, y: number): PilePlace => ({ id, label, x, y, centred: true, scale: 0.6, fan: backs });
  // Where finished tricks and unused cards fade away to: towards whoever has them.
  const away = (id: string, x: number, y: number): PilePlace => ({ id, label: 'Finished cards', x: x - 0.5, y, hidden: true });
  const at: [number, number][] = [
    [mid, height - 1.4],
    [side, centre - 0.2],
    [mid, top + 0.34],
    [width - side, centre - 0.2],
  ];
  return {
    width,
    height: least,
    maxCardWidth: MAX_CARD,
    piles: [
      { id: 'south', label: 'Your hand', x: mid, bottom: 0.02, centred: true, fan: { direction: 'right', up: 1.06, down: 1.06 } },
      hand('west', 'Left’s hand', side, centre - 0.2),
      hand('north', 'Partner’s hand', mid, top + 0.34),
      hand('east', 'Right’s hand', width - side, centre - 0.2),
      { id: 'play-south', label: 'Your card', x: mid - 0.5, y: centre + 0.04, layer: 1 },
      { id: 'play-west', label: 'Left’s card', x: mid - 0.5 - reach, y: centre - 0.5, layer: 1 },
      { id: 'play-north', label: 'Partner’s card', x: mid - 0.5, y: centre - 1.04, layer: 1 },
      { id: 'play-east', label: 'Right’s card', x: mid - 0.5 + reach, y: centre - 0.5, layer: 1 },
      { id: 'kitty', label: 'Cards not dealt', x: mid - 0.5, y: upcard - 0.04, fan: { direction: 'right', up: 0.05, down: 0.05 } },
      { id: 'up', label: 'The turned-up card', x: mid - 0.4, y: upcard, layer: 1 },
      ...SEATS.map((name, seat) => away(`away-${name}`, at[seat]![0], at[seat]![1])),
    ],
    pins: [
      { id: 'south', x: wide ? 0.95 : 0.9, bottom: wide ? 0.55 : phone ? 1.95 : 1.22 },
      { id: 'west', x: side, y: centre - (phone ? 0.64 : 0.45) },
      { id: 'north', x: mid, y: top + 0.14 },
      { id: 'east', x: width - side, y: centre - (phone ? 0.64 : 0.45) },
      { id: 'prompt', x: mid, bottom: phone ? 1.4 : 1.22 },
    ],
  };
}

/** The cards in your hand, in the order they are shown. */
export const shownHand = (state: EuchreState): CardId[] => sortHand(state.hands[0]!, state.trumps);

export function pilesOf(state: EuchreState): Pile[] {
  const out = sittingOut(state);
  const over = state.phase === 'handDone' || state.phase === 'over';
  const bidding = state.phase === 'bid1' || state.phase === 'bid2';
  const picked = wasPickedUp(viewFor(state, 0));
  const thrown = over && state.last?.kind === 'thrown';
  const faceUp = (cards: CardId[], up: boolean) => cards.map((id) => ({ id, faceUp: up }));

  return [
    ...SEATS.map((name, seat) => ({
      id: name,
      cards: seat === out ? [] : faceUp(seat === 0 ? shownHand(state) : state.hands[seat]!, seat === 0),
    })),
    ...SEATS.map((name, seat) => ({ id: `play-${name}`, cards: faceUp(state.trick.filter((p) => p.seat === seat).map((p) => p.card), true) })),
    { id: 'kitty', cards: bidding || thrown ? faceUp(state.kitty, false) : [] },
    { id: 'up', cards: bidding || thrown ? faceUp([state.upcard], state.phase === 'bid1') : [] },
    ...SEATS.map((name, seat) => ({
      id: `away-${name}`,
      cards: faceUp(
        [
          ...state.done.filter((t) => t.winner === (seat as Seat)).flatMap((t) => t.plays.map((p) => p.card)),
          ...(seat === out ? state.hands[seat]! : []),
          ...(seat === state.dealer && state.discard ? [state.discard] : []),
          ...(seat === state.dealer && !bidding && !thrown ? [...state.kitty, ...(picked ? [] : [state.upcard])] : []),
        ],
        false,
      ),
    })),
  ];
}
