// How hard is a winnable deal for a person, who can't see the hidden cards or look far ahead? These
// stand-in players say, and the lists are put gentlest first by them (see `gentleness`).
import { rngFor } from '../../src/engine/rng';
import type { Move } from '../../src/engine/engine';
import { solve as solveFreeCell } from '../../src/games/freecell/engine/solver';
import type { FreeCellState } from '../../src/games/freecell/engine/freecell';
import type { DealList } from './lists';

/* eslint-disable @typescript-eslint/no-explicit-any */

export interface Play {
  won: boolean;
  moves: number;
  /** From 0 to 1: how near the win it got. */
  progress: number;
  /** For each move, how many other moves there were to choose from, added up. */
  choices: number;
}

const MOST_MOVES = { klondike: 600, spider: 900, freecell: 400, pyramid: 200 };

function progress(game: DealList['game'], state: any): number {
  if (game === 'klondike') {
    const home = state.home.S + state.home.H + state.home.D + state.home.C;
    const hidden = state.columns.reduce((n: number, c: any) => n + c.down.length, 0);
    return (home + (21 - hidden)) / 73;
  }
  if (game === 'spider') {
    const hidden = state.columns.reduce((n: number, c: any) => n + c.down.length, 0);
    return (state.done.length * 13 + (44 - hidden)) / 148;
  }
  if (game === 'freecell') return (state.home.S + state.home.H + state.home.D + state.home.C) / 52;
  return state.pyramid.filter((c: string | null) => c === null).length / 28;
}

/** A move, then the safe cards the app puts away by itself (G11, on unless switched off). */
function move(list: DealList, state: any, chosen: Move): { state: any; played: number } | null {
  const applied = list.engine.apply(state, chosen);
  if (!applied.ok) return null;
  let next: any = applied.state;
  let played = 1;
  while (list.engine.safePlay && !list.engine.outcome(next)) {
    const safe = list.engine.safePlay(next, chosen);
    if (safe === null) break;
    const after = list.engine.apply(next, safe);
    if (!after.ok) break;
    next = after.state;
    played++;
  }
  return { state: next, played };
}

/** Does exactly what Hint says, every time, until the game is won or the hints lead nowhere new. */
export function followHints(list: DealList, seed: number): Play {
  let state: any = list.engine.create(seed, list.options);
  const seen = new Set([JSON.stringify(state)]);
  let moves = 0;
  let choices = 0;
  while (moves < MOST_MOVES[list.game] && !list.engine.outcome(state)) {
    const hint = list.engine.hint(state);
    if (!hint?.move) break;
    choices += Math.max(0, list.engine.legalMoves(state).length - 1);
    const after = move(list, state, hint.move);
    if (!after) break;
    state = after.state;
    moves += after.played;
    // Spider counts its moves in the state, so they are left out when looking for a circle.
    const key = JSON.stringify(state, (name, value) => (name === 'moves' ? undefined : value));
    if (seen.has(key)) break;
    seen.add(key);
  }
  return { won: list.engine.outcome(state)?.won === true, moves, progress: progress(list.game, state), choices };
}

/**
 * Pyramid as people play it: take what is there, pyramid cards first and Kings at once, turn over when
 * there is nothing, with no looking ahead. Returns the share of `goes` won, ties broken at random.
 */
export function takeWhatIsThere(list: DealList, seed: number, goes: number, from = 0): number {
  let won = 0;
  for (let go = from; go < from + goes; go++) {
    const rng = rngFor(seed, 'greedy', go);
    let state: any = list.engine.create(seed, list.options);
    const seen = new Set<string>();
    for (let n = 0; n < 200 && !list.engine.outcome(state); n++) {
      const legal = list.engine.legalMoves(state);
      const removals = legal.filter((m) => m !== 'turn' && m !== 'redeal');
      const fromPyramid = removals.filter((m) => m.includes('p'));
      const king = fromPyramid.find((m) => !m.includes('+'));
      const turn = legal.find((m) => m === 'turn' || m === 'redeal');
      let chosen: Move | undefined = king ?? (fromPyramid.length > 0 ? rng.pick(fromPyramid) : undefined);
      // Two spare cards that make 13 are taken about half the time.
      chosen ??= removals.length > 0 && (!turn || rng.next() < 0.5) ? rng.pick(removals) : turn;
      if (chosen === undefined) break;
      const after = list.engine.apply(state, chosen);
      if (!after.ok) break;
      state = after.state;
      if (chosen === 'redeal') {
        const key = JSON.stringify([state.pyramid, state.stock]);
        if (seen.has(key)) break;
        seen.add(key);
      }
    }
    if (list.engine.outcome(state)?.won) won++;
  }
  return won / goes;
}

/** The fewest positions, from a short ladder, that the game's own FreeCell solver needs: how deep the planning goes. */
export function lookahead(list: DealList, seed: number): number {
  const state = list.engine.create(seed, list.options) as FreeCellState;
  const ladder = [60, 120, 250, 500, 1000, 2000, 4000, 8000, 16_000];
  const at = ladder.findIndex((budget) => solveFreeCell(state, budget) !== null);
  return at < 0 ? ladder.length : at;
}

export interface Rating {
  seed: number;
  hint: Play;
  /** Pyramid: the share of games a player who takes what is there wins. FreeCell: the lookahead step. */
  other: number;
  /** Lower is gentler. */
  key: number;
}

/**
 * The order of a list, gentlest first. Except in Pyramid, a deal that following the hints wins comes before
 * one it doesn't; after that:
 *   Klondike, Spider   won: fewest moves, plus a quarter of the other choices met on the way (a long game
 *                      with much to choose from gives more chances to go wrong). Lost: the nearer the
 *                      hints got to winning, the gentler.
 *   FreeCell           the hints are a solver and win nearly everything, so first by how far ahead a
 *                      solver has to look, then by length and choices.
 *   Pyramid            by how often a player who just takes what is there wins (60 goes), then the length
 *                      of the hinted game.
 */
export function gentleness(list: DealList, seed: number): Rating {
  const hint = followHints(list, seed);
  let other = 0;
  let key: number;
  const length = hint.moves + hint.choices / 4;
  if (list.game === 'freecell') {
    other = lookahead(list, seed);
    key = other * 1000 + length;
  } else if (list.game === 'pyramid') {
    other = takeWhatIsThere(list, seed, 60);
    key = (1 - other) * 10_000 + length;
  } else {
    key = hint.won ? length : (1 - hint.progress) * 10_000;
  }
  // Not for Pyramid: its hints look far ahead, and the deals they lose are no harder for a person.
  if (!hint.won && list.game !== 'pyramid') key += 1_000_000;
  return { seed, hint, other, key: Math.round(key * 100) / 100 };
}

/**
 * A second opinion, used only to check the order and never to make it: follows the hints, but one move in
 * seven does something else. Returns the share of `goes` won.
 */
export function carelessPlayer(list: DealList, seed: number, goes: number): number {
  let won = 0;
  for (let go = 0; go < goes; go++) {
    const rng = rngFor(seed, 'careless', go);
    let state: any = list.engine.create(seed, list.options);
    for (let n = 0; n < MOST_MOVES[list.game] && !list.engine.outcome(state); ) {
      let chosen: Move | undefined;
      if (rng.next() < 1 / 7) {
        const legal = list.engine.legalMoves(state).filter((m) => !m.startsWith('f'));
        if (legal.length > 0) chosen = rng.pick(legal);
      }
      chosen ??= list.engine.hint(state)?.move;
      if (chosen === undefined) break;
      const after = move(list, state, chosen);
      if (!after) break;
      state = after.state;
      n += after.played;
    }
    if (list.engine.outcome(state)?.won) won++;
  }
  return won / goes;
}
