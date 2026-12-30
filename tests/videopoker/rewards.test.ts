// V10 and RW3a: pieces never depend on the coins, the bet or the hand, and a quick game earns by time.
import { describe, expect, test } from 'vitest';
import type { Ended } from '../../src/rewards/engine/state';
import { settle } from '../../src/rewards/engine/state';
import { amounts, begun, game, noon, play, rules, STOCK } from '../rewards/helpers';
import { findGame } from './players';

const poker = (changes: Partial<Ended> = {}) => game('videopoker', changes);
/** A state on a day when a game of Video Poker has already counted. */
const seen = () => play(begun(), poker()).state;

describe('rewards', () => {
  test('V10: 2 for the end of a game, 1 more for a win, 1 from the fifth game of the day', () => {
    expect(amounts(play(seen(), poker({ ending: 'natural' })).last)).toEqual({ finish: 2 });
    expect(amounts(play(seen(), poker({ ending: 'won' })).last)).toEqual({ finish: 2, win: 1 });
    const busy = play(begun(), poker(), poker(), poker(), poker()).state;
    expect(amounts(play(busy, poker({ ending: 'won' })).last)).toEqual({ finish: 1 });
  });

  test('V10: coins, hands and the hand made change nothing, won or lost, and there is no “best yet”', () => {
    for (const ending of ['won', 'natural'] as const) {
      let state = seen();
      for (const [day, most] of [41, 45, 50, 60, 90, 4040, 5000].entries()) {
        const ended = poker({ ending, endedAt: noon(2 + day), measures: { coins: most }, highlights: { mostCoins: most, coins: most, bestHand: day % 2 ? 'Royal flush' : 'none', hands: 10 + day * 50 } });
        const award = settle(state, ended, rules, STOCK);
        state = award.state;
        expect(amounts(award.award)).toEqual(ending === 'won' ? { finish: 2, win: 1, first: 6 } : { finish: 2, first: 6 });
      }
    }
  });

  test('RW3a: under 10 hands earns by time, with nothing extra for a win', () => {
    const quick = (activeSeconds: number, ending: 'won' | 'natural') => play(seen(), poker({ ending, activeSeconds, highlights: { brief: true } })).last;
    for (const ending of ['won', 'natural'] as const) {
      expect(quick(149, ending).pieces).toBe(0);
      expect(quick(150, ending).lines).toEqual([{ id: 'time', n: 1 }]);
      expect(quick(100_000, ending).lines).toEqual([{ id: 'time', n: 2 }]);
    }
  });

  test('RW3a: a quick bust earns nothing at all, not even the day’s first-game pieces', () => {
    const award = play(begun(), poker({ activeSeconds: 60, highlights: { brief: true } })).last;
    expect(award).toMatchObject({ pieces: 0, lines: [] });
  });

  test('quick busts don’t out-earn proper games, piece for piece or minute for minute', () => {
    // Five coins a hand until broke: the quickest way to the end of a game.
    const bust = findGame(5, (_, last) => !last.won && last.hands === 4);
    expect(bust.states.at(-1)!.hands).toBeLessThan(10);
    const state = seen();
    for (const seconds of [20, 60, 120, 200, 400]) {
      const quick = play(state, poker({ activeSeconds: seconds, highlights: { brief: true } })).last.pieces;
      const proper = play(state, poker({ activeSeconds: seconds, highlights: { brief: false } })).last.pieces;
      expect(quick).toBeLessThanOrEqual(proper);
      // Never faster than one piece in two and a half minutes.
      expect(quick).toBeLessThanOrEqual(seconds / 150);
    }
  });

  test('the measure history keeps is the most coins in a won game', () => {
    expect(rules('videopoker')).toEqual({ opponent: false, best: { key: 'coins', better: 'higher' } });
  });
});
