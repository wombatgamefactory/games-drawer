// The computer players, at three levels. Each choice is a function of the view and nothing else (E26):
// any chance comes from a hash of the view itself, so the same position always gets the same answer.
//
//   easy    plays by simple habits and often slips
//   medium  plays by sound rules of thumb
//   hard    counts cards, then tries each choice on many deals that fit everything it has seen
import { suitOf } from '../../../engine/cards';
import type { CardId, Suit } from '../../../engine/cards';
import type { Move } from '../../../engine/engine';
import { createRng, hashText } from '../../../engine/rng';
import type { Rng } from '../../../engine/rng';
import { effectiveSuit, isLeftBower, isRightBower, legalCards, power, sameColour, strengthInSuit, SUIT_ORDER, winningPlay } from './cards';
import { euchreEngine, nextSeat, partnerOf, SEATS, sideOf, sittingOut, WINNING_SCORE } from './euchre';
import type { EuchreState, Seat } from './euchre';
import { canBeBeaten, toPlayAfter, unseenCards, viewFor, voids, wasPickedUp } from './view';
import type { EuchreView } from './view';

export type Level = 'easy' | 'medium' | 'hard';

/** The partner is never worse than Medium: a foolish partner is no fun. */
export const levelFor = (seat: Seat, level: Level): Level => (seat === 2 && level === 'easy' ? 'medium' : level);

/** How many imagined deals Hard tries. */
const PLAY_SAMPLES = 80;
const BID_SAMPLES = 100;
const ALONE_MARGIN = 0.45;

export function chooseMove(view: EuchreView, level: Level): Move {
  if (level === 'medium') return ruleMove(view);
  const me = SEATS[view.seat];
  const rng = createRng(hashText(`${level}|${JSON.stringify(view)}`));
  switch (view.phase) {
    case 'bid1':
    case 'bid2':
      return `${me}:${level === 'hard' ? hardBid(view, rng) : easyBid(view, rng)}`;
    case 'discard':
      return level === 'hard' ? ruleMove(view) : `${me}:discard:${easyDiscard(view)}`;
    case 'play':
      return `${me}:${level === 'hard' ? hardCard(view, rng) : easyCard(view, rng)}`;
    default:
      return ruleMove(view);
  }
}

/** Medium, and how Hard expects everyone to carry on when it looks ahead. */
function ruleMove(view: EuchreView): Move {
  const me = SEATS[view.seat];
  switch (view.phase) {
    case 'bid1':
    case 'bid2':
      return `${me}:${ruleBid(view)}`;
    case 'discard':
      return `${me}:discard:${ruleDiscard(view.hand, view.trumps!)}`;
    case 'play':
      return `${me}:${ruleCard(view)}`;
    case 'trickDone':
      return 'clear';
    default:
      return 'next';
  }
}

// ---------- valuing a hand ----------

const TRUMP_WORTH = [0, 1, 1.1, 1.2, 1.35, 1.6, 2, 2.5, 3.2];

/** Roughly how many "points of strength" a hand has with these trumps. About 6 is worth calling on. */
export function handStrength(hand: readonly CardId[], trumps: Suit): number {
  let score = 0;
  let count = 0;
  const side = new Map<Suit, number>();
  for (const card of hand) {
    const suit = effectiveSuit(card, trumps);
    if (suit === trumps) {
      score += TRUMP_WORTH[strengthInSuit(card, trumps)]!;
      count++;
    } else side.set(suit, (side.get(suit) ?? 0) + 1);
  }
  for (const card of hand) {
    const suit = effectiveSuit(card, trumps);
    if (suit === trumps) continue;
    if (strengthInSuit(card, trumps) === 6) score += side.get(suit)! <= 2 ? 1.3 : 1;
    else if (strengthInSuit(card, trumps) === 5 && side.get(suit) === 1) score += 0.2;
  }
  if (count >= 2) score += 0.45 * Math.min(2, 3 - side.size);
  if (count >= 3) score += 0.6 * (count - 2);
  return score;
}

/** E12: any card may go. Keep the strongest five. */
export function ruleDiscard(six: readonly CardId[], trumps: Suit): CardId {
  let best = six[0]!;
  let bestValue = -Infinity;
  for (const card of six) {
    const value = handStrength(six.filter((c) => c !== card), trumps) - strengthInSuit(card, trumps) * 0.01 - (effectiveSuit(card, trumps) === trumps ? 1 : 0);
    if (value > bestValue) [best, bestValue] = [card, value];
  }
  return best;
}

function easyDiscard(view: EuchreView): CardId {
  const trumps = view.trumps!;
  const worth = (c: CardId) => (effectiveSuit(c, trumps) === trumps ? 10 : 0) + strengthInSuit(c, trumps);
  return view.hand.reduce((low, card) => (worth(card) < worth(low) ? card : low));
}

// ---------- bidding ----------

const NEEDED = { order: 5.9, call: 6, alone: 9.8, dealersPartnerAlone: 8.5 };

interface Option {
  kind: string;
  /** Strength of the hand if this is chosen, with allowances for who gets the up-card. */
  value: number;
  alone: boolean;
}

/** Everything that can be said now except "pass". */
function bidOptions(view: EuchreView): Option[] {
  const me = view.seat;
  const up = suitOf(view.upcard);
  if (view.phase === 'bid1') {
    let value: number;
    if (me === view.dealer) {
      const six = [...view.hand, view.upcard];
      const out = ruleDiscard(six, up);
      value = handStrength(six.filter((c) => c !== out), up);
    } else value = handStrength(view.hand, up);
    if (me === partnerOf(view.dealer)) return [{ kind: 'alone', value, alone: true }]; // E10
    // The up-card goes into an opponent's hand.
    if (sideOf(me) !== sideOf(view.dealer)) value -= 0.2 + 0.25 * TRUMP_WORTH[strengthInSuit(view.upcard, up)]!;
    return [
      { kind: 'order', value, alone: false },
      { kind: 'alone', value, alone: true },
    ];
  }
  return SUIT_ORDER.filter((suit) => suit !== up).flatMap((suit) => {
    // Sitting first, a suit of the turned-down colour is a little more likely to suit your side.
    const value = handStrength(view.hand, suit) + (me === nextSeat(view.dealer) && suit === sameColour(up) ? 0.35 : 0);
    return [
      { kind: `call:${suit}`, value, alone: false },
      { kind: `call:${suit}:alone`, value, alone: true },
    ];
  });
}

/** Going alone needs the top trumps as well as a strong total. */
function fitToGoAlone(view: EuchreView, option: Option): boolean {
  const trumps = (option.kind.split(':')[1] as Suit | undefined) ?? suitOf(view.upcard);
  const cards = view.phase === 'bid1' && view.seat === view.dealer ? [...view.hand, view.upcard] : view.hand;
  const mine = cards.filter((c) => effectiveSuit(c, trumps) === trumps);
  return mine.length >= 3 && mine.some((c) => isRightBower(c, trumps) || isLeftBower(c, trumps));
}

function ruleBid(view: EuchreView): string {
  const options = bidOptions(view);
  const need = (o: Option): number => {
    if (o.alone) return view.phase === 'bid1' && view.seat === partnerOf(view.dealer) ? NEEDED.dealersPartnerAlone : NEEDED.alone;
    return view.phase === 'bid1' ? NEEDED.order : NEEDED.call;
  };
  const fair = options.filter((o) => o.value >= need(o) && (!o.alone || fitToGoAlone(view, o) || view.seat === partnerOf(view.dealer)));
  if (fair.length === 0) return 'pass';
  // Alone where the hand is strong enough for it, otherwise the best suit.
  fair.sort((a, b) => Number(b.alone) - Number(a.alone) || b.value - a.value);
  return fair[0]!.kind;
}

/** Timid and muddled: judges by counting trumps, and not very well. */
function easyBid(view: EuchreView, rng: Rng): string {
  const wobble = rng.next() * 4 - 2;
  const options = bidOptions(view).filter((o) => !o.alone || (view.phase === 'bid1' && view.seat === partnerOf(view.dealer)));
  options.sort((a, b) => b.value - a.value);
  const best = options[0]!;
  return best.value + wobble >= (best.alone ? 8 : 6.4) ? best.kind : 'pass';
}

function hardBid(view: EuchreView, rng: Rng): string {
  const worth = bidOptions(view).filter((o) => (o.alone ? o.value >= (view.phase === 'bid1' && view.seat === partnerOf(view.dealer) ? 7 : 8.4) && fitToGoAlone(view, o) : o.value >= 4));
  if (worth.length === 0) return 'pass';
  const me = SEATS[view.seat];
  const kinds = ['pass', ...worth.map((o) => o.kind)];
  const totals = kinds.map(() => 0);
  for (let i = 0; i < BID_SAMPLES; i++) {
    const world = imagine(view, rng);
    kinds.forEach((kind, k) => {
      totals[k]! += playOut(world, `${me}:${kind}`, view.seat);
    });
  }
  let best = 0;
  // Calling has to be clearly better than passing, which keeps wild bids down, and going alone clearly better
  // than taking the partner along: players expect it to be a special hand.
  const scores = totals.map((total, k) => total / BID_SAMPLES - (kinds[k]!.endsWith('alone') ? ALONE_MARGIN : 0));
  for (let k = 1; k < kinds.length; k++) if (scores[k]! > scores[best]! + (best === 0 ? 0.08 : 0)) best = k;
  return kinds[best]!;
}

// ---------- playing ----------

const legalNow = (view: EuchreView): CardId[] => legalCards(view.hand, view.trick[0]?.card, view.trumps!);

/**
 * Is the partner's card, now winning, safe without help? A side-suit card nothing in the suit can beat counts
 * as safe unless an opponent still to play has shown they are out of the suit: trumping it "just in case" is
 * the sort of thing that spoils a partnership.
 */
function partnerIsSafe(view: EuchreView): boolean {
  const trumps = view.trumps!;
  const best = winningPlay(view.trick, trumps);
  if (best.seat !== partnerOf(view.seat)) return false;
  const opponents = toPlayAfter(view).filter((seat) => sideOf(seat) !== sideOf(view.seat));
  if (opponents.length === 0) return true;
  const led = effectiveSuit(view.trick[0]!.card, trumps);
  if (!canBeBeaten(view, best.card, led, opponents)) return true;
  if (effectiveSuit(best.card, trumps) === trumps) return false;
  const higher = unseenCards(view).some((c) => effectiveSuit(c, trumps) === led && power(c, trumps, led) > power(best.card, trumps, led));
  const shown = voids(view);
  return !higher && !opponents.some((seat) => shown[seat]!.has(led) && !shown[seat]!.has(trumps));
}

/** The cards worth considering: never one that takes the partner's safe trick when another will do. */
function sensibleCards(view: EuchreView): CardId[] {
  const legal = legalNow(view);
  if (view.trick.length === 0 || !partnerIsSafe(view)) return legal;
  const led = effectiveSuit(view.trick[0]!.card, view.trumps);
  const best = winningPlay(view.trick, view.trumps!).card;
  const under = legal.filter((c) => power(c, view.trumps!, led) < power(best, view.trumps!, led));
  return under.length > 0 ? under : legal;
}

/** How much a card is worth keeping. The lowest is the one to throw. */
function keepValue(view: EuchreView, card: CardId): number {
  const trumps = view.trumps!;
  const suit = effectiveSuit(card, trumps);
  if (suit === trumps) return 100 + strengthInSuit(card, trumps);
  const boss = !unseenCards(view).some((c) => effectiveSuit(c, trumps) === suit && strengthInSuit(c, trumps) > strengthInSuit(card, trumps));
  const single = view.hand.filter((c) => effectiveSuit(c, trumps) === suit).length === 1;
  const hasTrumps = view.hand.some((c) => effectiveSuit(c, trumps) === trumps);
  return strengthInSuit(card, trumps) * 2 + (boss ? 20 : 0) - (single && hasTrumps ? 3 : 0);
}

const lowest = (view: EuchreView, cards: readonly CardId[]): CardId =>
  cards.reduce((low, card) => (keepValue(view, card) < keepValue(view, low) ? card : low));

function ruleLead(view: EuchreView): CardId {
  const trumps = view.trumps!;
  const unseen = unseenCards(view);
  const shown = voids(view);
  const me = view.seat;
  const strong = (a: CardId, b: CardId) => strengthInSuit(b, trumps) - strengthInSuit(a, trumps);
  const mine = view.hand.filter((c) => effectiveSuit(c, trumps) === trumps).sort(strong);
  const side = view.hand.filter((c) => effectiveSuit(c, trumps) !== trumps);
  const boss = (card: CardId) =>
    !unseen.some((c) => effectiveSuit(c, trumps) === effectiveSuit(card, trumps) && strengthInSuit(c, trumps) > strengthInSuit(card, trumps));
  const opponents = [nextSeat(me), partnerOf(nextSeat(me))].filter((seat) => seat !== sittingOut(view));
  const theyMayHaveTrumps = unseen.some((c) => effectiveSuit(c, trumps) === trumps) && opponents.some((seat) => !shown[seat]!.has(trumps));
  const ourCall = view.maker !== null && sideOf(view.maker) === sideOf(me);

  if (ourCall && theyMayHaveTrumps && mine.length > 0) {
    // Lead trumps back to a partner who called them.
    if (view.maker !== me) return mine[0]!;
    if (boss(mine[0]!) && (mine.length >= 2 || view.done.length > 0)) return mine[0]!;
    if (mine.length >= 3) return mine[mine.length - 1]!;
  }
  const count = (suit: Suit) => side.filter((c) => effectiveSuit(c, trumps) === suit).length;
  const winners = side.filter(boss).sort((a, b) => count(effectiveSuit(a, trumps)) - count(effectiveSuit(b, trumps)));
  if (winners.length > 0) return winners[0]!;
  if (mine.length > 0 && boss(mine[0]!) && (ourCall || side.length === 0)) return mine[0]!;
  // Otherwise a low card from a short suit, hoping to trump it later.
  if (side.length > 0) {
    return side.reduce((pick, card) => {
      const value = (c: CardId) => count(effectiveSuit(c, trumps)) * 10 + strengthInSuit(c, trumps);
      return value(card) < value(pick) ? card : pick;
    });
  }
  return mine[mine.length - 1]!;
}

function ruleCard(view: EuchreView): CardId {
  const legal = sensibleCards(view);
  if (legal.length === 1) return legal[0]!;
  if (view.trick.length === 0) return ruleLead(view);
  const trumps = view.trumps!;
  const led = effectiveSuit(view.trick[0]!.card, trumps);
  const best = winningPlay(view.trick, trumps);
  const of = (c: CardId) => power(c, trumps, led);
  const winners = legal.filter((c) => of(c) > of(best.card)).sort((a, b) => of(a) - of(b));
  const losers = legal.filter((c) => of(c) <= of(best.card));
  const opponents = toPlayAfter(view).filter((seat) => sideOf(seat) !== sideOf(view.seat));
  const unbeatable = winners.filter((c) => !canBeBeaten(view, c, led, opponents));

  if (best.seat === partnerOf(view.seat)) {
    if (losers.length === 0) return winners[0]!;
    // Partner's low card, with an opponent still to come: make sure of the trick if it can be made sure.
    const weak = effectiveSuit(best.card, trumps) !== trumps && strengthInSuit(best.card, trumps) <= 4;
    if (!partnerIsSafe(view) && weak && unbeatable.length > 0) return unbeatable[0]!;
    return lowest(view, losers);
  }
  if (winners.length === 0) return lowest(view, legal);
  if (opponents.length === 0) return winners[0]!;
  if (unbeatable.length > 0) return unbeatable[0]!;
  const following = effectiveSuit(winners[0]!, trumps) === led;
  // Third hand plays high; otherwise win as cheaply as can be.
  return view.trick.length === 2 && following ? winners[winners.length - 1]! : winners[0]!;
}

/** Grabs tricks without much thought, and now and then plays anything at all. */
function easyCard(view: EuchreView, rng: Rng): CardId {
  const legal = legalNow(view);
  if (rng.next() < 0.3) return rng.pick(legal);
  const trumps = view.trumps!;
  if (view.trick.length === 0) return rng.pick(legal);
  const led = effectiveSuit(view.trick[0]!.card, trumps);
  const of = (c: CardId) => power(c, trumps, led);
  const sorted = [...legal].sort((a, b) => of(a) - of(b) || strengthInSuit(a, trumps) - strengthInSuit(b, trumps));
  const best = winningPlay(view.trick, trumps);
  const high = sorted[sorted.length - 1]!;
  const ours = best.seat === partnerOf(view.seat);
  return of(high) > of(best.card) && (!ours || rng.next() < 0.4) ? high : sorted[0]!;
}

function hardCard(view: EuchreView, rng: Rng): CardId {
  const cards = sensibleCards(view);
  if (cards.length === 1) return cards[0]!;
  const habit = ruleCard(view);
  const ordered = [habit, ...cards.filter((c) => c !== habit)];
  const totals = ordered.map(() => 0);
  const me = SEATS[view.seat];
  for (let i = 0; i < PLAY_SAMPLES; i++) {
    const world = imagine(view, rng);
    ordered.forEach((card, k) => {
      totals[k]! += playOut(world, `${me}:${card}`, view.seat);
    });
  }
  let best = 0;
  // Keep to the rule of thumb unless another card does measurably better.
  for (let k = 1; k < ordered.length; k++) if (totals[k]! > totals[best]! + PLAY_SAMPLES * (best === 0 ? 0.015 : 0)) best = k;
  return ordered[best]!;
}

// ---------- imagining the cards that can't be seen ----------

/** One deal of the unseen cards that fits everything this seat has seen. */
export function imagine(view: EuchreView, rng: Rng): EuchreState {
  const me = view.seat;
  const trumps = view.trumps;
  const shown = voids(view);
  const out = sittingOut(view);
  const unseen = unseenCards(view);
  const others = ([0, 1, 2, 3] as Seat[]).filter((s) => s !== me && s !== out);
  others.sort((a, b) => shown[b]!.size - shown[a]!.size);
  let hands: CardId[][] = [];
  let rest: CardId[] = [];
  for (let attempt = 0; attempt < 12; attempt++) {
    let pool = rng.shuffle(unseen);
    hands = [[], [], [], []];
    // A dealer who took the up-card has very likely still got it.
    if (wasPickedUp(view) && view.dealer !== me && pool.includes(view.upcard) && rng.next() < 0.92) {
      hands[view.dealer]!.push(view.upcard);
      pool = pool.filter((c) => c !== view.upcard);
    }
    let fits = true;
    for (const seat of others) {
      for (const card of pool) {
        if (hands[seat]!.length >= view.held[seat]!) break;
        if (card === view.upcard && wasPickedUp(view) && seat !== view.dealer) continue;
        if (!shown[seat]!.has(effectiveSuit(card, trumps)) || attempt === 11) hands[seat]!.push(card);
      }
      pool = pool.filter((c) => !hands[seat]!.includes(c));
      fits &&= hands[seat]!.length === view.held[seat]!;
    }
    rest = pool;
    if (!fits) continue;
    // Whoever called probably had at least two trumps to call on.
    const maker = view.maker;
    if (trumps && maker !== null && maker !== me && attempt < 6) {
      const had = [...hands[maker]!, ...[...view.done.flatMap((t) => t.plays), ...view.trick].filter((p) => p.seat === maker).map((p) => p.card)];
      if (had.filter((c) => effectiveSuit(c, trumps) === trumps).length < 2) continue;
    }
    break;
  }
  hands[me] = view.hand;
  if (out !== null && out !== me) hands[out] = rest.splice(0, view.held[out]!);
  return {
    seed: 0, handNo: view.handNo, dealer: view.dealer, phase: view.phase, turn: view.turn, hands, upcard: view.upcard, kitty: rest.slice(0, 3),
    bids: view.bids, trumps: view.trumps, maker: view.maker, alone: view.alone, discard: view.discard, leader: view.leader, trick: view.trick,
    done: view.done, tricks: view.tricks, score: view.score, last: null,
    tally: { hands: 1, marches: [0, 0], loneMarches: [0, 0], euchres: [0, 0] },
  };
}

/** Make a move, let rules of thumb finish the hand, and say how good that was for this seat. */
function playOut(world: EuchreState, move: Move, seat: Seat): number {
  let state = world;
  let next: Move = move;
  for (;;) {
    const applied = euchreEngine.apply(state, next);
    if (!applied.ok) throw new Error(`playOut: ${next}: ${applied.reason}`);
    state = applied.state;
    if (state.phase === 'handDone') break;
    next = ruleMove(viewFor(state, state.turn));
  }
  const last = state.last!;
  if (last.kind === 'thrown') return 0;
  const sign = last.side === sideOf(seat) ? 1 : -1;
  const wins = state.score[last.side] >= WINNING_SCORE ? 3 : 0;
  return sign * (last.points + wins) + 0.02 * state.tricks[sideOf(seat)];
}
