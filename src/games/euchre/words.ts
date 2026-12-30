// Everything the table says.
import { suitWord } from '../../engine/cards';
import type { Suit } from '../../engine/cards';
import { effectiveSuit, winningPlay } from './engine/cards';
import { partnerOf, sideOf, sittingOut } from './engine/euchre';
import type { Bid, EuchreState, Seat } from './engine/euchre';

export const NAMES = ['You', 'Left', 'Partner', 'Right'] as const;

export const sideName = (side: number): string => (side === 0 ? 'you and Partner' : 'Left and Right');
const lower = (suit: Suit): string => suitWord(suit).toLowerCase();
const points = (n: number): string => `${n} ${n === 1 ? 'point' : 'points'}`;

/** The speech bubble for a bid. */
export function bidWords(bid: Bid, dealer: Seat): string {
  switch (bid.kind) {
    case 'pass':
      return 'Pass';
    case 'order':
      return bid.seat === dealer ? 'I’ll pick it up' : 'Order it up';
    case 'alone':
      if (bid.seat === partnerOf(dealer)) return 'Turn it down. I’m alone';
      return bid.seat === dealer ? 'Pick it up. I’m alone' : 'Order it up. I’m alone';
    case 'call':
      return suitWord(bid.suit!);
    case 'call-alone':
      return `${suitWord(bid.suit!)}, alone`;
  }
}

export function prompt(state: EuchreState): string {
  const { phase, turn, trumps } = state;
  const name = NAMES[turn];
  if (phase === 'trickDone') {
    const winner = winningPlay(state.trick, trumps!).seat;
    return winner === 0 ? 'You take the trick' : `${NAMES[winner]} takes the trick`;
  }
  if (phase === 'bid1') return turn === 0 ? '' : `${name} is deciding`;
  if (phase === 'bid2') return turn === 0 ? '' : `${suitWord(state.upcard[1] as Suit)} turned down. ${name} is deciding`;
  if (phase === 'discard') return turn === 0 ? '' : `${name} is throwing a card away`;
  if (phase !== 'play') return '';
  if (sittingOut(state) === 0) return 'Partner is alone: you sit this one out';
  if (turn !== 0) return `${name} is playing`;
  const led = state.trick[0];
  if (!led) return 'Your lead: play any card';
  const suit = effectiveSuit(led.card, trumps);
  const can = state.hands[0]!.some((card) => effectiveSuit(card, trumps) === suit);
  return can ? `Your turn: follow ${lower(suit)}` : `No ${lower(suit)}: play any card`;
}

export interface HandWords {
  title: string;
  lines: string[];
}

/** What happened in the hand just finished, and who scored what. */
export function handWords(state: EuchreState): HandWords {
  const last = state.last!;
  const scores = `The score: you ${state.score[0]}, them ${state.score[1]}.`;
  if (last.kind === 'thrown') {
    const next = ((last.dealer + 1) % 4) as Seat;
    return {
      title: 'Thrown in',
      lines: ['Everyone passed twice, so there’s no score this hand.', `${next === 0 ? 'You deal' : `${NAMES[next]} deals`} next.`],
    };
  }
  const { maker, suit, alone, makerTricks, side } = last;
  const who = maker === 0 ? 'You' : NAMES[maker];
  const euchred = side !== sideOf(maker);
  const called = alone ? `${who} went alone in ${lower(suit)}` : `${who} called ${lower(suit)}`;
  const took = makerTricks === 5 ? 'all five tricks' : `${makerTricks === 0 ? 'no' : ['', 'one', 'two', 'three', 'four'][makerTricks]} ${makerTricks === 1 ? 'trick' : 'tricks'}`;
  const tookWho = alone ? `and took ${took}` : `and ${maker === 0 || maker === 2 ? 'your side' : 'their side'} took ${took}`;
  const title = euchred ? 'Euchred!' : makerTricks === 5 ? (alone ? 'A lone march!' : 'A march!') : side === 0 ? 'Your point' : 'Their point';
  return {
    title,
    lines: [`${called} ${tookWho}.`, `${points(last.points)} to ${sideName(side)}.`, scores],
  };
}
