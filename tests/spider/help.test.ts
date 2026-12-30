// Automatic safe plays (G11), hints (G12) and the stuck notice (G13) in Spider.
import { expect, test } from 'vitest';
import { spiderEngine as engine } from '../../src/games/spider/engine/spider';

test('G11: Spider has nothing to add, since completed suits leave by themselves (S8)', () => {
  expect(engine.safePlay).toBeUndefined();
});

test('G12: the best first, then every other move, the deal among them', () => {
  const state = engine.create(11, { suits: '1' });
  const hints = engine.hints!(state);
  expect(hints[0]!.move).toBe(engine.hint(state)!.move);
  expect(hints.flatMap((h) => [...(h.move ? [h.move] : []), ...(h.alike ?? [])]).sort()).toEqual(engine.legalMoves(state).sort());
  expect(hints.map((h) => h.move)).toContain('deal');
  expect(hints.every((h) => h.cards.length > 0 && h.to)).toBe(true);
});

test('G13: with cards still to deal the game is never stuck (S13)', () => {
  expect(engine.stuck(engine.create(1, {}))).toBe(false);
});
