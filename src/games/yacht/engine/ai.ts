// The computer at Yacht, and the Hint. Pure.
//
// Hard works out the expected value of every choice of dice to keep over every possible throw, exactly, for
// the turn in hand. What a box is worth for later turns is an estimate: between what one turn aimed at it
// would bring (when it is the last chance) and a figure for early in the game, plus the chance of the bonus
// for 63. The early figures were tuned by playing thousands of games.
import type { Move } from '../../../engine/engine';
import type { Rng } from '../../../engine/rng';
import { allSame, BOX_NAMES, BOXES, bonusFor, openScores, upperTotal, UPPER_BONUS, UPPER_TARGET, YACHT, YACHT_BONUS } from './score';
import type { Card } from './score';
import type { YachtView } from './view';

export type Level = 'easy' | 'medium' | 'hard';

export type Decision = { kind: 'throw'; keep: boolean[] } | { kind: 'fill'; box: number; points: number };

/** The figures the Hard player judges by. */
export interface Weights {
  /** What each box is worth to leave open early in the game. */
  early: number[];
  /** How many open boxes it takes for a box to be worth its early figure. */
  horizon: number;
  /** Dice of its number an upper box is expected to take, and how much that varies. */
  pips: number;
  spread: number;
  /** What holding a 50 in the Yacht box is worth for each turn left. */
  second: number;
}

export const WEIGHTS: Weights = {
  early: [1.0, 4.0, 7.5, 11.5, 15.0, 19.0, 22.0, 14.0, 24.0, 28.0, 32.0, 14.0, 23.0],
  horizon: 7,
  pips: 2.9,
  spread: 1.1,
  second: 1.5,
};

// ---------- every throw ----------

/** The 252 different sets of five dice, and the 462 sets that can be kept. */
interface Tables {
  finals: number[][];
  keeps: number[][];
  /** For each kept set: the finals it can become (index, chance, index, chance...). */
  into: number[][];
  /** For each final: the kept sets that can be taken from it. */
  from: number[][];
  indexOf: Map<string, number>;
}

let tables: Tables | null = null;

function sorted(length: number, from = 1): number[][] {
  if (length === 0) return [[]];
  const all: number[][] = [];
  for (let die = from; die <= 6; die++) for (const rest of sorted(length - 1, die)) all.push([die, ...rest]);
  return all;
}

const keyOf = (dice: readonly number[]): string => [...dice].sort((a, b) => a - b).join('');

/** How many orders a set of dice can be thrown in. */
function orders(dice: readonly number[]): number {
  let ways = 1;
  let run = 1;
  for (let i = 1; i <= dice.length; i++) {
    ways *= i;
    run = i > 1 && dice[i - 1] === dice[i - 2] ? run + 1 : 1;
    ways /= run;
  }
  return ways;
}

function build(): Tables {
  const finals = sorted(5);
  const indexOf = new Map(finals.map((dice, i) => [dice.join(''), i]));
  const keeps = [0, 1, 2, 3, 4, 5].flatMap((size) => sorted(size));
  const keepIndex = new Map(keeps.map((dice, i) => [dice.join(''), i]));
  const into = keeps.map((kept) => {
    const rest = 5 - kept.length;
    const total = 6 ** rest;
    return sorted(rest).flatMap((thrown) => [indexOf.get(keyOf([...kept, ...thrown]))!, orders(thrown) / total]);
  });
  const from = finals.map((dice) => {
    const found = new Set<number>();
    for (let mask = 0; mask < 32; mask++) found.add(keepIndex.get(dice.filter((_, i) => mask & (1 << i)).join(''))!);
    return [...found];
  });
  return { finals, keeps, into, from, indexOf };
}

const theTables = (): Tables => (tables ??= build());

/** For each kept set, the average of `values` over the throws it leads to. */
function averages(t: Tables, values: Float64Array): Float64Array {
  const out = new Float64Array(t.keeps.length);
  for (let k = 0; k < t.keeps.length; k++) {
    const list = t.into[k]!;
    let sum = 0;
    for (let i = 0; i < list.length; i += 2) sum += values[list[i]!]! * list[i + 1]!;
    out[k] = sum;
  }
  return out;
}

/** The value of each set of dice with one more throw allowed. */
function oneMore(t: Tables, values: Float64Array): Float64Array {
  const kept = averages(t, values);
  const out = new Float64Array(t.finals.length);
  for (let f = 0; f < t.finals.length; f++) {
    let best = -Infinity;
    for (const k of t.from[f]!) if (kept[k]! > best) best = kept[k]!;
    out[f] = best;
  }
  return out;
}

// ---------- what a box is worth ----------

let single: number[] | null = null;

/** What one whole turn aimed at each box alone brings on average. */
export function oneTurnValues(): number[] {
  if (single) return single;
  const t = theTables();
  single = BOXES.map((_, box) => {
    const card: Card = BOXES.map((_name, b) => (b === box ? null : 0));
    // As an empty card would score it, so that the Yacht rule doesn't come into it.
    card[YACHT] = box === YACHT ? null : 0;
    const values = Float64Array.from(t.finals, (dice) => openScores(card, dice).find((c) => c.box === box)?.points ?? 0);
    const first = averages(t, oneMore(t, oneMore(t, values)));
    return first[0]!;
  });
  return single;
}

/** The chance of a normal curve falling below z. */
function below(z: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const tail = 0.3989423 * Math.exp((-z * z) / 2) * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return z > 0 ? 1 - tail : tail;
}

/** The chance of the upper bonus from here. */
export function bonusChance(card: Card, weights: Weights = WEIGHTS): number {
  const need = UPPER_TARGET - upperTotal(card);
  if (need <= 0) return 1;
  let mean = 0;
  let variance = 0;
  for (let box = 0; box < 6; box++) {
    if (card[box] !== null) continue;
    mean += (box + 1) * weights.pips;
    variance += ((box + 1) * weights.spread) ** 2;
  }
  if (variance === 0) return 0;
  return below((mean - need) / Math.sqrt(variance));
}

/** For a card about to be filled: what each choice is worth now and for later, against leaving it as it is. */
function judge(card: Card, weights: Weights): (dice: readonly number[]) => { box: number; points: number; value: number }[] {
  const one = oneTurnValues();
  const left = card.filter((points) => points === null).length;
  const later = Math.min(1, (left - 1) / weights.horizon);
  const worthOpen = BOXES.map((_, box) => one[box]! + (weights.early[box]! - one[box]!) * later);
  const before = bonusChance(card, weights);
  const after = new Map<number, number>();
  return (dice) =>
    openScores(card, dice).map(({ box, points }) => {
      let value = points - worthOpen[box]! + (bonusFor(card, dice) ? YACHT_BONUS : 0);
      if (box < 6) {
        const key = box * 100 + points;
        let chance = after.get(key);
        if (chance === undefined) {
          const filled = [...card];
          filled[box] = points;
          after.set(key, (chance = bonusChance(filled, weights)));
        }
        value += UPPER_BONUS * (chance - before);
      }
      if (box === YACHT && points === 50) value += weights.second * (left - 1);
      return { box, points, value };
    });
}

const best = <T extends { value: number }>(list: T[]): T => list.reduce((a, b) => (b.value > a.value ? b : a));

/** Which places to keep so that the dice held are exactly `values`. */
function keepMask(dice: readonly number[], values: readonly number[], kept: readonly boolean[]): boolean[] {
  const mask = [false, false, false, false, false];
  const wanted = [...values];
  // Dice already kept are chosen first, so that nothing is picked up only to be put down again.
  for (const already of [true, false]) {
    for (let i = 0; i < 5; i++) {
      if (mask[i] || Boolean(kept[i]) !== already) continue;
      const at = wanted.indexOf(dice[i]!);
      if (at < 0) continue;
      mask[i] = true;
      wanted.splice(at, 1);
    }
  }
  return mask;
}

function hard(view: YachtView, weights: Weights): Decision {
  const t = theTables();
  const scores = judge(view.card, weights);
  const now = best(scores(view.dice));
  const fill: Decision = { kind: 'fill', box: now.box, points: now.points };
  if (view.throws >= 3) return fill;
  const final = Float64Array.from(t.finals, (dice) => best(scores(dice)).value);
  const next = view.throws === 1 ? oneMore(t, final) : final;
  const values = averages(t, next);
  let keep = -1;
  let found = -Infinity;
  for (const k of t.from[t.indexOf.get(keyOf(view.dice))!]!) {
    // A hair in favour of stopping when throwing gains nothing.
    const value = values[k]! + (t.keeps[k]!.length === 5 ? 1e-9 : 0);
    if (value > found) {
      found = value;
      keep = k;
    }
  }
  if (t.keeps[keep]!.length === 5) return fill;
  return { kind: 'throw', keep: keepMask(view.dice, t.keeps[keep]!, view.kept) };
}

// ---------- the other two ----------

/** Numbers thrown most often first, higher numbers first among equals. */
function groups(dice: readonly number[]): { face: number; count: number }[] {
  const all = [1, 2, 3, 4, 5, 6].map((face) => ({ face, count: dice.filter((d) => d === face).length }));
  return all.filter((g) => g.count > 0).sort((a, b) => b.count - a.count || b.face - a.face);
}

function longestRun(dice: readonly number[]): number[] {
  let found: number[] = [];
  let run: number[] = [];
  for (let face = 1; face <= 6; face++) {
    run = dice.includes(face) ? [...run, face] : [];
    if (run.length > found.length) found = run;
  }
  return found;
}

/** Keeps the number it has most of; often forgets everything else. */
function easy(view: YachtView, rng: Rng): Decision {
  const choices = openScores(view.card, view.dice).map((c) => ({ ...c, value: c.points + rng.next() * 7 }));
  const pick = best(choices);
  const fill: Decision = { kind: 'fill', box: pick.box, points: pick.points };
  if (view.throws >= 3 || pick.points >= 30 || (pick.points >= 24 && rng.next() < 0.6)) return fill;
  const top = groups(view.dice)[0]!;
  let values = view.dice.filter((d) => d === top.face);
  if (top.count === 1) values = rng.next() < 0.5 ? [] : [Math.max(...view.dice)];
  else if (rng.next() < 0.2) values = values.slice(1);
  if (values.length === 5) return fill;
  return { kind: 'throw', keep: keepMask(view.dice, values, view.kept) };
}

/** What Medium expects of a box, to weigh a score against. */
const PAR = [2, 5, 8, 11, 14, 17, 20, 13, 17, 22, 18, 9, 22];

/** Plays sensibly by rules of thumb, without working out any chances. */
function medium(view: YachtView): Decision {
  const { card, dice } = view;
  const open = (box: number): boolean => card[box] === null;
  const choices = openScores(card, dice).map((c) => ({
    ...c,
    value: c.points - PAR[c.box]! + (c.box < 6 ? (c.points >= 3 * (c.box + 1) ? 6 : -4) : 0),
  }));
  const pick = best(choices);
  const fill: Decision = { kind: 'fill', box: pick.box, points: pick.points };
  if (view.throws >= 3) return fill;
  // A made pattern is taken at once.
  if (allSame(dice) || (pick.box >= 8 && pick.box <= 10 && pick.points > 0 && (pick.box !== 9 || !open(10)))) return fill;
  const [top, second] = groups(dice);
  const run = longestRun(dice);
  let values: number[];
  if ((open(9) || open(10)) && run.length >= 4) values = run;
  else if (open(8) && top!.count === 2 && second?.count === 2) values = dice.filter((d) => d === top!.face || d === second.face);
  else if (top!.count >= 2) values = dice.filter((d) => d === top!.face);
  else if ((open(9) || open(10)) && run.length === 3) values = run;
  else values = dice.filter((d) => d === Math.max(...dice)).slice(0, 1);
  if (values.length === 5) return fill;
  return { kind: 'throw', keep: keepMask(dice, values, view.kept) };
}

/** What to do with the dice on the table. `view.throws` must be at least 1. */
export function decide(view: YachtView, level: Level, rng: Rng, weights: Weights = WEIGHTS): Decision {
  if (level === 'easy') return easy(view, rng);
  if (level === 'medium') return medium(view);
  return hard(view, weights);
}

/**
 * The computer's next move, one at a time: each die picked up or set down is a move of its own, so that it
 * can be seen. The same view and generator give the same answer until the next throw.
 */
export function chooseMove(view: YachtView, level: Level, rng: Rng, weights: Weights = WEIGHTS): Move {
  if (view.throws === 0) return 'throw';
  const decision = decide(view, level, rng, weights);
  if (decision.kind === 'fill') return `fill:${BOXES[decision.box]}`;
  const change = decision.keep.findIndex((keep, i) => keep !== Boolean(view.kept[i]));
  return change >= 0 ? `keep:${change}` : 'throw';
}

// ---------- the hint ----------

export interface Hint {
  decision: Decision;
  text: string;
}

const PLURAL = ['', '1s', '2s', '3s', '4s', '5s', '6s'];
const NUMBER = ['no', 'one', 'two', 'three', 'four'];

const list = (words: string[]): string => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`);

function keepWords(view: YachtView, keep: readonly boolean[]): string {
  const values = view.dice.filter((_, i) => keep[i]).sort((a, b) => a - b);
  if (values.length === 0) return 'Throw all five again: nothing here is worth keeping.';
  const found = groups(values);
  const run = longestRun(values);
  const throwRest = `and throw the other ${values.length === 4 ? 'die' : NUMBER[5 - values.length]}`;
  if (values.length >= 3 && run.length === values.length) return `Keep ${list(values.map(String))} ${throwRest}: you are on the way to a straight.`;
  if (found.length === 1) {
    const what = values.length === 1 ? `the ${values[0]}` : `the ${NUMBER[values.length]} ${PLURAL[values[0]!]}`;
    const why = values.length >= 3 ? 'more of them scores well' : values.length === 2 ? 'a pair is a good start' : 'it is the best one to build on';
    return `Keep ${what} ${throwRest}: ${why}.`;
  }
  if (found.length === 2 && found.every((g) => g.count === 2)) return `Keep the two pairs ${throwRest}: you are one die from a full house.`;
  return `Keep ${list(values.map(String))} ${throwRest}: that gives the best chances.`;
}

function fillWords(view: YachtView, box: number, points: number): string {
  const name = BOX_NAMES[BOXES[box]!];
  const choices = openScores(view.card, view.dice);
  if (choices.length === 1) return `Fill ${name}: it is the only box open to you.`;
  if (points === 0) return `Put 0 in ${name}: it is the box you can best spare.`;
  if (box < 6 && upperTotal(view.card) < UPPER_TARGET && points >= 3 * (box + 1)) return `Fill ${name} for ${points}: it keeps you on the way to the bonus.`;
  if (box >= 8 && box <= 11) return `Fill ${name} for ${points}: the pattern is made, so take it.`;
  if (points >= Math.max(...choices.map((c) => c.points))) return `Fill ${name} for ${points}: it is the most you can score.`;
  return `Fill ${name} for ${points}: that saves your better boxes for later.`;
}

/** Y8: what the Hard player would do, and why in a few words. */
export function hintFor(view: YachtView, rng: Rng): Hint | null {
  if (view.throws === 0) return null;
  const decision = decide(view, 'hard', rng);
  if (decision.kind === 'fill') return { decision, text: fillWords(view, decision.box, decision.points) };
  return { decision, text: keepWords(view, decision.keep) };
}
