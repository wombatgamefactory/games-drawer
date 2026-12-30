// Independent rules audit: what every check shares. The checks are written from the rules
// specification, not from the games. Set GD_AUDIT_LONG=1 for the long version.
import { expect, test } from 'vitest';
import { createRng } from '../../src/engine/rng';
import type { Engine, GameOptions, Move } from '../../src/engine/engine';

export const LONG = process.env.GD_AUDIT_LONG === '1';
/** Games for each option. */
export const GAMES = LONG ? 1500 : 300;
export const TIMEOUT = LONG ? 900_000 : 60_000;

export const rankValue = (card: string): number => 'A23456789TJQK'.indexOf(card[0]!) + 1;
export const suit = (card: string): string => card[1]!;
export const red = (card: string): boolean => suit(card) === 'H' || suit(card) === 'D';
export const SUITS = ['S', 'H', 'D', 'C'];
export const RANKS = 'A23456789TJQK'.split('');
export const top = <T>(list: readonly T[]): T | undefined => list[list.length - 1];

/** A rule that can't be checked by driving an engine. */
export function notTestable(rule: string, why: string): void {
  test.skip(`[${rule}] not testable here: ${why}`, () => undefined);
}

export function freeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(freeze);
  }
  return value;
}

/** Collects failures with what is needed to reproduce them, one example for each kind. */
export class Faults {
  private readonly found = new Map<string, { count: number; example: string }>();
  add(kind: string, example: () => string): void {
    const held = this.found.get(kind);
    if (held) held.count++;
    else this.found.set(kind, { count: 1, example: example() });
  }
  report(): string[] {
    return [...this.found].map(([kind, { count, example }]) => `${kind} (${count} times). First: ${example}`);
  }
  expectNone(): void {
    expect(this.report()).toEqual([]);
  }
}

export const how = (seed: number, options: GameOptions, moves: readonly Move[]): string =>
  `seed ${seed} options ${JSON.stringify(options)} moves [${moves.join(' ')}]`;

/** My own model of a game, to be played beside the engine. */
export interface Referee<S, R> {
  start(state: S, seed: number, options: GameOptions): R;
  /** Every legal move by the rules, in the engine's grammar. */
  legal(ref: R): Move[];
  apply(ref: R, move: Move): R;
  /** Both sides put into the same words. */
  seen(state: S): string;
  mine(ref: R): string;
  /** Moves worth trying whether legal or not. */
  universe?(ref: R): Move[];
}

export interface Walk<S, R> {
  engine: Engine<S>;
  referee: Referee<S, R>;
  options: GameOptions;
  games: number;
  maxSteps: number;
  pick(legal: Move[], ref: R, rng: ReturnType<typeof createRng>): Move;
  /** Try the whole universe of moves at every Nth step. */
  refusalsEvery?: number;
  each?(state: S, ref: R, context: () => string, step: number, moves: readonly Move[]): void;
  end?(state: S, ref: R, context: () => string): void;
}

/** Random play, comparing the engine with the referee at every step. */
export function walk<S, R>(w: Walk<S, R>, faults: Faults): { steps: number; finished: number; won: number } {
  const totals = { steps: 0, finished: 0, won: 0 };
  for (let seed = 1; seed <= w.games; seed++) {
    const rng = createRng(seed * 7919 + 17);
    let state = freeze(w.engine.create(seed, w.options));
    let ref = w.referee.start(state, seed, w.options);
    const moves: Move[] = [];
    const context = () => how(seed, w.options, moves);
    for (let step = 0; step <= w.maxSteps; step++) {
      const seen = w.referee.seen(state);
      const mine = w.referee.mine(ref);
      if (seen !== mine) {
        faults.add('state differs from the referee', () => `${context()} engine=${seen} referee=${mine}`);
        break;
      }
      w.each?.(state, ref, context, step, moves);
      const outcome = w.engine.outcome(state);
      if (outcome) {
        totals.finished++;
        if (outcome.won) totals.won++;
        break;
      }
      const legal = w.referee.legal(ref);
      const offered = w.engine.legalMoves(state);
      const allowed = new Set(legal);
      const listed = new Set(offered);
      for (const move of legal) if (!listed.has(move)) faults.add(`legal move not offered (${shape(move)})`, () => `${context()} missing ${move}`);
      for (const move of offered) if (!allowed.has(move)) faults.add(`illegal move offered (${shape(move)})`, () => `${context()} offered ${move}`);
      if (w.referee.universe && step % (w.refusalsEvery ?? 9) === 0) {
        const before = JSON.stringify(state);
        for (const move of w.referee.universe(ref)) {
          const applied = w.engine.apply(state, move);
          if (applied.ok !== allowed.has(move)) {
            faults.add(applied.ok ? `illegal move accepted (${shape(move)})` : `legal move refused (${shape(move)})`, () => `${context()} then ${move}`);
          }
          if (!applied.ok && !applied.reason) faults.add('refusal with no reason', () => `${context()} then ${move}`);
        }
        if (JSON.stringify(state) !== before) faults.add('a move changed the position it was made from', context);
      }
      if (step === w.maxSteps || legal.length === 0) break;
      const move = w.pick(legal, ref, rng);
      const applied = w.engine.apply(state, move);
      if (!applied.ok) {
        faults.add('legal move refused in play', () => `${context()} then ${move}: ${applied.reason}`);
        break;
      }
      state = freeze(applied.state);
      ref = w.referee.apply(ref, move);
      moves.push(move);
      totals.steps++;
    }
    w.end?.(state, ref, context);
  }
  return totals;
}

const shape = (move: Move): string => move.replace(/[0-9]+/g, 'n').replace(/:[A-Z0-9,n-]+$/, '');
