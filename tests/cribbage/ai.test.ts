// The computer player: it sees only its own seat (C7), plays legally at every level and is quick.
import { describe, expect, test } from 'vitest';
import { standardDeck } from '../../src/engine/cards';
import { createRng, rngFor } from '../../src/engine/rng';
import { chooseDiscard, chooseMove, expectedCrib } from '../../src/games/cribbage/engine/ai';
import type { Level } from '../../src/games/cribbage/engine/ai';
import { cribbageEngine } from '../../src/games/cribbage/engine/cribbage';
import type { CribbageState, Seat } from '../../src/games/cribbage/engine/cribbage';
import { countShow } from '../../src/games/cribbage/engine/score';
import { viewFor } from '../../src/games/cribbage/engine/view';
import { apply, autoMove, cards, pegging, playGame } from './helpers';

const LEVELS: Level[] = ['easy', 'medium', 'hard'];
const SEED = 77;

/** Everything a seat can't see, dealt again at random: their hand, their two crib cards and the pack. */
function reshuffleHidden(state: CribbageState, seat: Seat, salt: number): CribbageState {
  const them = seat === 'player' ? 'opponent' : 'player';
  const seen = new Set([...state.hands[seat], ...state.discards[seat], ...state.laid.player, ...state.laid.opponent, ...(state.starter ? [state.starter] : [])]);
  const pool = createRng(salt).shuffle(standardDeck().filter((c) => !seen.has(c)));
  const theirs = pool.splice(0, state.hands[them].length);
  const thrown = pool.splice(0, state.discards[them].length);
  return {
    ...state,
    seed: salt,
    hands: { ...state.hands, [them]: theirs },
    kept: { ...state.kept, [them]: state.kept[them].length ? [...theirs, ...state.laid[them]] : [] },
    discards: { ...state.discards, [them]: thrown },
    crib: [...state.discards[seat], ...thrown],
    deck: pool.slice(0, state.deck.length),
  };
}

describe('C7: the computer chooses without knowing the hidden cards', () => {
  for (const level of LEVELS) {
    test(`${level}: the same choice however the hidden cards lie`, () => {
      let state = cribbageEngine.create(SEED, {});
      let checked = 0;
      let plays = 0;
      for (let count = 0; checked < 40 && !cribbageEngine.outcome(state); count++) {
        if (state.phase === 'discard' || state.phase === 'play') {
          const seat: Seat = state.phase === 'play' ? state.turn : state.discards.opponent.length === 0 ? 'opponent' : 'player';
          const choose = (s: CribbageState) => chooseMove(viewFor(s, seat), level, rngFor(1, count));
          const move = choose(state);
          for (const salt of [1, 2, 3]) {
            const changed = reshuffleHidden(state, seat, salt + count * 10);
            expect(viewFor(changed, seat)).toEqual(viewFor(state, seat));
            expect(choose(changed)).toBe(move);
          }
          checked++;
          if (state.phase === 'play') plays++;
        }
        state = apply(state, autoMove(state, { player: 'easy', opponent: 'easy' }, SEED, count));
      }
      expect(plays).toBeGreaterThan(10);
    });
  }

  test('a view carries no hidden card', () => {
    const state = apply(cribbageEngine.create(SEED, {}), 'deal:player');
    const text = JSON.stringify(viewFor(state, 'player'));
    for (const card of [...state.hands.opponent, ...state.deck]) expect(text).not.toContain(card);
    expect(viewFor(state, 'player')).not.toHaveProperty('seed');
  });
});

test('every level plays whole games legally', () => {
  for (let seed = 1; seed <= 3; seed++) {
    for (const level of LEVELS) {
      expect(playGame(seed, { player: level, opponent: 'easy' }, 'deal:opponent').state.winner).not.toBeNull();
    }
  }
});

test('hard weighs who owns the crib when throwing', () => {
  const state = apply(cribbageEngine.create(SEED, {}), 'deal:player');
  const hand = cards('5S 5H JC QD KS 2H');
  const view = (dealer: Seat) => viewFor({ ...state, dealer, hands: { ...state.hands, player: hand } }, 'player');
  const thrown = (dealer: Seat) => chooseDiscard(view(dealer), 'hard', createRng(1));
  // Never gives a five away into the computer's crib.
  expect(thrown('opponent').filter((c) => c.startsWith('5'))).toEqual([]);
});

test('the crib average matches counting every case (C20, C21)', () => {
  const hand = cards('5S JH 2C 9D KD 7S');
  const unseen = standardDeck().filter((c) => !hand.includes(c));
  const discards: [string, string] = ['5S', 'JH'];
  let sum = 0;
  let cases = 0;
  const random = createRng(3);
  for (let i = 0; i < 60000; i++) {
    const [a, b, starter] = random.shuffle(unseen).slice(0, 3) as [string, string, string];
    sum += countShow([...discards, a, b], starter, true).total;
    cases++;
  }
  expect(Math.abs(expectedCrib(discards, unseen) - sum / cases)).toBeLessThan(0.1);
});

test('hard takes the win when it can, and keeps from handing over a fifteen', () => {
  const near = { ...pegging('5S 2D', 'TH 9H'), total: 10, seq: [{ by: 'opponent' as const, card: 'TC' }], score: { player: 119, opponent: 0 } };
  expect(chooseMove(viewFor(near, 'player'), 'hard', createRng(1))).toBe('player:play:5S');
  const lead = pegging('5S 3D 8C 9H', 'TH JH QH KH');
  expect(chooseMove(viewFor(lead, 'player'), 'hard', createRng(1))).not.toBe('player:play:5S');
});

test('hard decides quickly', () => {
  const times: number[] = [];
  for (let seed = 1; seed <= 10; seed++) {
    let state = apply(cribbageEngine.create(seed, {}), 'deal:opponent');
    for (let count = 0; state.phase !== 'show' && state.phase !== 'over'; count++) {
      const start = performance.now();
      const move = autoMove(state, { player: 'hard', opponent: 'hard' }, seed, count);
      if (state.phase === 'discard' || state.phase === 'play') times.push(performance.now() - start);
      state = apply(state, move);
    }
  }
  times.sort((a, b) => a - b);
  // Under half a second on an iPad; the bound here leaves room for a busy machine.
  expect(times[Math.floor(times.length / 2)]!).toBeLessThan(250);
});
