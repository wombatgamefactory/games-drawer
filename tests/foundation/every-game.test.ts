// Checks that apply to every game marked `ready`, now and later. A new game is covered as soon as its
// manifest says so; nothing here needs editing.
import { describe, expect, test } from 'vitest';
import { GAME_IDS } from '../../src/contracts/game';
import type { GameManifest } from '../../src/contracts/game';
import { createRng } from '../../src/engine/rng';
import { replay } from '../../src/engine/engine';
import type { Engine, GameOptions } from '../../src/engine/engine';
import type { SolitaireEngine } from '../../src/engine/solitaire';
import { GAMES, loadGame } from '../../src/games/registry';
import { tidyOptions } from '../../src/shell/game-host';

function freeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(freeze);
  }
  return value;
}

/** Every combination of new-game options. */
function allOptions(manifest: GameManifest): GameOptions[] {
  return manifest.options
    .filter((spec) => spec.applies === 'new-game')
    .reduce<GameOptions[]>((sets, spec) => sets.flatMap((set) => spec.choices.map((c) => ({ ...set, [spec.key]: c.value }))), [{}])
    .map((set) => tidyOptions(manifest.options, set));
}

const isSolitaire = (engine: Engine<unknown>): engine is SolitaireEngine<unknown> => 'piles' in engine && 'targets' in engine;

test('all ten games are registered once, in order', () => {
  expect(GAMES.map((g) => g.id)).toEqual([...GAME_IDS]);
});

for (const manifest of GAMES) {
  describe(manifest.name, () => {
    test('manifest', () => {
      expect(manifest.name).toBeTruthy();
      expect(manifest.tileArt).toMatch(/^<svg viewBox="0 0 160 120"/);
      if (manifest.status !== 'ready') return;
      expect(manifest.howToPlay.sections.length).toBeGreaterThanOrEqual(3);
      expect(manifest.measures.filter((m) => m.personalBest)).toHaveLength(1);
      for (const spec of manifest.options) expect(spec.choices.map((c) => c.value)).toContain(spec.default);
      const keys = allOptions(manifest).map((options) => manifest.settingKey(options));
      for (const key of keys) {
        expect(key).toMatch(/^[a-z0-9-]+$/);
        expect(manifest.settingLabel(key)).toBeTruthy();
      }
      // An option that can change mid-game must not move the game to another set of records.
      for (const spec of manifest.options.filter((s) => s.applies === 'any-time')) {
        const base = tidyOptions(manifest.options, {});
        for (const c of spec.choices) expect(manifest.settingKey({ ...base, [spec.key]: c.value })).toBe(manifest.settingKey(base));
      }
    });

    if (manifest.status !== 'ready') return;

    test('module and engine identify themselves', async () => {
      const game = await loadGame(manifest.id);
      expect(game.manifest).toBe(manifest);
      expect(game.engine.id).toBe(manifest.id);
      expect(game.engine.version).toBeGreaterThanOrEqual(1);
    });

    for (const options of allOptions(manifest)) {
      test(`random play with ${JSON.stringify(options)}: repeatable, plain JSON, nothing mutated, refusals explained`, async () => {
        const { engine } = await loadGame(manifest.id);
        for (let seed = 1; seed <= 6; seed++) {
          const random = createRng(seed * 7919);
          let state = freeze(engine.create(seed, options));
          expect(engine.create(seed, options)).toEqual(state);
          const cards = isSolitaire(engine) ? tally(engine, state) : null;
          const moves: string[] = [];
          for (let i = 0; i < 150 && !engine.outcome(state); i++) {
            expect(JSON.parse(JSON.stringify(state))).toEqual(state);
            const legal = engine.legalMoves(state);
            if (legal.length === 0) break;
            if (isSolitaire(engine)) {
              expect(tally(engine, state)).toEqual(cards);
              checkSolitaire(engine, state, legal);
            }
            const move = random.pick(legal);
            const applied = engine.apply(state, move);
            expect(applied.ok, `${move} was offered but refused`).toBe(true);
            if (!applied.ok) break;
            state = freeze(applied.state);
            moves.push(move);
          }
          expect(replay(engine, seed, options, moves).at(-1)).toEqual(state);
          const nonsense = engine.apply(state, 'no such move');
          expect(nonsense.ok).toBe(false);
          if (!nonsense.ok) expect(nonsense.reason).toBeTruthy();
        }
      });
    }
  });
}

/** Every card id on the table, sorted: none may be lost or doubled. */
function tally(engine: SolitaireEngine<unknown>, state: unknown): string[] {
  const ids = engine.piles(state).flatMap((pile) => pile.cards.map((card) => card.id)).sort();
  expect(new Set(ids).size).toBe(ids.length);
  return ids;
}

function checkSolitaire(engine: SolitaireEngine<unknown>, state: unknown, legal: string[]): void {
  for (const pile of engine.piles(state)) {
    pile.cards.forEach((_card, index) => {
      const at = { pile: pile.id, index };
      const grab = engine.grab(state, at);
      const targets = engine.targets(state, at);
      if (!grab.ok) expect(targets).toEqual([]);
      for (const target of targets) expect(engine.apply(state, target.move).ok, `target ${target.move}`).toBe(true);
    });
  }
  const hint = engine.hint(state);
  if (hint?.move) expect(engine.apply(state, hint.move).ok, `hint ${hint.move}`).toBe(true);
  // Not stuck means there is something to suggest, and at least one legal move.
  if (!engine.stuck(state)) {
    expect(hint, 'no hint although the game is not stuck').not.toBeNull();
    expect(legal.length).toBeGreaterThan(0);
  }
  // G12: every legal move is suggested exactly once, the engine's own hint first.
  const hints = engine.hints!(state);
  const offered = hints.flatMap((h) => [...(h.move ? [h.move] : []), ...(h.alike ?? [])]);
  expect(new Set(offered).size, `a move suggested twice: ${offered.join(' ')}`).toBe(offered.length);
  expect([...offered].sort()).toEqual([...legal].sort());
  if (hint) expect({ move: hints[0]?.move, text: hints[0]?.text }).toEqual({ move: hint.move, text: hint.text });
  // G11: a safe play is a legal move.
  const safe = engine.safePlay?.(state);
  if (safe) expect(engine.apply(state, safe).ok, `safe play ${safe}`).toBe(true);
  const finish = engine.finish(state);
  if (finish) {
    let end = state;
    for (const move of finish) {
      const applied = engine.apply(end, move);
      expect(applied.ok, `finish ${move}`).toBe(true);
      if (applied.ok) end = applied.state;
    }
    expect(engine.outcome(end)).toEqual({ won: true });
  }
}
