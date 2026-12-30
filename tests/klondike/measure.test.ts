// Figures, not checks of behaviour: how fast hints are in all four solitaires, and how soon a dead game
// of Klondike is noticed (G13). Skipped unless GD_MEASURE is set; writes test-output/measure.txt.
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import type { GameOptions } from '../../src/engine/engine';
import { createRng } from '../../src/engine/rng';
import type { SolitaireEngine } from '../../src/engine/solitaire';
import { freecellEngine } from '../../src/games/freecell/engine/freecell';
import { klondikeEngine as engine, reachableWaste } from '../../src/games/klondike/engine/klondike';
import type { KlondikeState } from '../../src/games/klondike/engine/klondike';
import { pyramidEngine } from '../../src/games/pyramid/engine/pyramid';
import { spiderEngine } from '../../src/games/spider/engine/spider';
import { solve } from './solver';

const OUT = 'test-output/measure.txt';
const note = (line: string): void => appendFileSync(OUT, `${line}\n`);
const percent = (part: number, whole: number): string => `${((100 * part) / whole).toFixed(1)}%`;
const middle = (values: number[]): number => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;
const ninth = (values: number[]): number => [...values].sort((a, b) => a - b)[Math.floor(values.length * 0.9)] ?? 0;

const apply = <S>(rules: SolitaireEngine<S>, state: S, move: string): S => {
  const applied = rules.apply(state, move);
  if (!applied.ok) throw new Error(`${move}: ${applied.reason}`);
  return applied.state;
};

const KLONDIKE_STUCK = engine.stuck;

describe.skipIf(!process.env.GD_MEASURE)('measurements', () => {
  mkdirSync('test-output', { recursive: true });
  writeFileSync(OUT, '');

  test('hint speed over 400 random positions in each game', () => {
    const games: [SolitaireEngine<unknown>, GameOptions[]][] = [
      [engine as SolitaireEngine<unknown>, [{ draw: '1' }, { draw: '3' }]],
      [spiderEngine as SolitaireEngine<unknown>, [{ suits: '1' }, { suits: '2' }, { suits: '4' }]],
      [freecellEngine as SolitaireEngine<unknown>, [{}]],
      [pyramidEngine as SolitaireEngine<unknown>, [{ redeals: '0' }, { redeals: '2' }, { redeals: 'unlimited' }]],
    ];
    for (const [rules, options] of games) {
      const hints: number[] = [];
      const stuck: number[] = [];
      for (let seed = 1; hints.length < 400; seed++) {
        const random = createRng(seed * 101);
        const chosen = options[seed % options.length]!;
        let state = rules.create(seed, chosen);
        // A random depth into the game, part by hints and part at random.
        const depth = random.int(140);
        for (let i = 0; i < depth && !rules.outcome(state) && !rules.stuck(state); i++) {
          const best = random.int(3) > 0 ? rules.hint(state)?.move : undefined;
          state = apply(rules, state, best ?? random.pick(rules.legalMoves(state)));
        }
        if (rules.outcome(state)) continue;
        // A copy, so that nothing remembered about the position helps.
        const fresh = JSON.parse(JSON.stringify(state)) as unknown;
        let from = performance.now();
        rules.hints!(fresh);
        hints.push(performance.now() - from);
        from = performance.now();
        rules.stuck(fresh);
        stuck.push(performance.now() - from);
      }
      note(
        `${rules.id}: hints over ${hints.length} positions, median ${middle(hints).toFixed(1)} ms, 90% ${ninth(hints).toFixed(1)} ms, worst ${Math.max(...hints).toFixed(1)} ms (${hints.filter((ms) => ms > 60).length} over 60 ms); stuck worst ${Math.max(...stuck).toFixed(1)} ms`,
      );
    }
  }, 600_000);

  /** K15 as it was worded before, for comparison. */
  function oldStuck(s: KlondikeState): boolean {
    const goesHome = (card: string) => s.home[card[1] as 'S'] === 'A23456789TJQK'.indexOf(card[0]!);
    if (reachableWaste(s).some(({ card }) => engine.legalMoves({ ...s, stock: [], waste: [card] }).some((m) => m.startsWith('w>')))) return false;
    return !engine.legalMoves(s).some((move) => {
      const parts = /^c(\d)>(f|c\d)(?::(\d+))?$/.exec(move);
      if (!parts) return false;
      if (parts[2] === 'f') return true;
      const column = s.columns[Number(parts[1]) - 1]!;
      const count = Number(parts[3] ?? 1);
      return count === column.up.length || goesHome(column.up[column.up.length - count - 1]!);
    });
  }

  /** The automatic plays that follow a move, as with the setting on. */
  function after(state: KlondikeState, move: string): KlondikeState {
    let next = apply(engine, state, move);
    for (let safe = engine.safePlay!(next, move); safe && !engine.outcome(next); safe = engine.safePlay!(next, move)) next = apply(engine, next, safe);
    return next;
  }

  /** Moves from here until a notice, playing as `choose` does; null if none in 600. */
  function until(start: KlondikeState, choose: (s: KlondikeState) => string | undefined): { moves: number; kind: 'stuck' | 'trip' } | null {
    let state = start;
    let since = [state];
    for (let moves = 0; moves < 600; moves++) {
      if (KLONDIKE_STUCK(state)) return { moves, kind: 'stuck' };
      if (engine.rightThrough!(since)) return { moves, kind: 'trip' };
      const move = choose(state);
      if (!move) return null;
      const own = apply(engine, state, move);
      state = after(state, move);
      // As in the app: a safe play after the turn is a card played, so the trip starts again.
      since = move === 'stock' && JSON.stringify(own) === JSON.stringify(state) ? [...since, state] : [state];
    }
    return null;
  }

  test('G13: dead and winnable positions of Klondike', () => {
    for (const draw of ['1', '3']) {
      const dead: KlondikeState[] = [];
      const winnable: KlondikeState[] = [];
      for (let seed = 1; (dead.length < 200 || winnable.length < 200) && seed < 20_000; seed++) {
        const random = createRng(seed * 53);
        let state = engine.create(seed, { draw });
        let foundWin = false;
        const depth = 10 + random.int(90);
        for (let i = 0; i <= depth && !engine.outcome(state); i++) {
          if (i === depth || engine.stuck(state) || i % 25 === 24) {
            // With no short cuts, so that "dead" is proof.
            const verdict = solve(state, { budget: 60_000 });
            if (verdict === 'lose') {
              if (dead.length < 200) dead.push(state);
              break;
            }
            if (verdict === 'win' && !foundWin && winnable.length < 200) {
              winnable.push(state);
              foundWin = true;
            }
            if (engine.stuck(state) || i === depth) break;
          }
          const best = random.int(4) > 0 ? engine.hint(state)?.move : undefined;
          state = after(state, best ?? random.pick(engine.legalMoves(state)));
        }
      }
      // The player who just keeps turning the stock.
      const turning = dead.map((s) => until(s, (now) => (now.stock.length + now.waste.length > 0 ? 'stock' : engine.hint(now)?.move)));
      // The player who makes every move the hints would.
      const playing = dead.map((s) => until(s, (now) => engine.hint(now)?.move));
      note(`Klondike Draw ${draw}: ${dead.length} dead positions`);
      const none = dead.filter((s) => s.stock.length + s.waste.length === 0).length;
      note(`  no spare cards left in ${none} of them (so there is no deck to go through)`);
      note(`  "no moves" notice at once: ${percent(dead.filter((s) => engine.stuck(s)).length, dead.length)} (old K15: ${percent(dead.filter(oldStuck).length, dead.length)})`);
      for (const [name, runs] of [['only turns the stock', turning], ['follows hints', playing]] as const) {
        const told = runs.filter((r) => r !== null);
        note(
          `  player who ${name}: told ${percent(told.length, dead.length)}; first notice "no moves" ${told.filter((r) => r.kind === 'stuck').length}, "right through" ${told.filter((r) => r.kind === 'trip').length}; moves until told: median ${middle(told.map((r) => r.moves))}, 90% ${ninth(told.map((r) => r.moves))}, worst ${Math.max(0, ...told.map((r) => r.moves))}`,
        );
      }
      const wrongly = winnable.filter((s) => engine.stuck(s)).length;
      const wronglyOld = winnable.filter(oldStuck).length;
      // The gentle notice: only once every card the stock can show has been seen.
      let early = 0;
      for (const start of winnable) {
        const states = [start];
        const seen = new Set([start.waste.at(-1)]);
        while (states.length < 80 && start.stock.length + start.waste.length > 0 && !engine.rightThrough!(states)) {
          states.push(apply(engine, states.at(-1)!, 'stock'));
          seen.add(states.at(-1)!.waste.at(-1));
        }
        if (states.length > 1 && engine.rightThrough!(states) && !reachableWaste(start).every(({ card }) => seen.has(card))) early++;
      }
      note(`  ${winnable.length} winnable positions: "no moves" shown wrongly ${wrongly} (old K15: ${wronglyOld}); "right through" before the whole deck had shown ${early}`);
      expect(dead.length).toBeGreaterThanOrEqual(200);
      expect(winnable.length).toBeGreaterThanOrEqual(200);
      expect(wrongly).toBe(0);
      expect(early).toBe(0);
    }
  }, 3_000_000);
});
