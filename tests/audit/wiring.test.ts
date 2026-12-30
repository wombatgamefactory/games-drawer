// Independent audit of what the Cribbage and Euchre screens do around their engines: who deals first
// (C5), "Go" said for the player (C12), what the computer is given (C7, E26), records (C28, E25) and no
// undo (G5). The match runner is replaced by a stand-in that hands its choices to the check.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, test, vi } from 'vitest';
import { game as cribbage } from '../../src/games/cribbage';
import { game as euchre } from '../../src/games/euchre';
import type { GameContext, GameModule } from '../../src/contracts/game';
import type { GameResult } from '../../src/contracts/result';
import { DEFAULT_SETTINGS } from '../../src/contracts/settings';
import { game as pyramid } from '../../src/games/pyramid';

const held = vi.hoisted(() => ({ options: null as any, actions: [] as unknown[] }));

vi.mock('../../src/table/match', () => ({
  TableMatch: class {
    state = null;
    constructor(options: unknown) {
      held.options = options;
    }
    start() {}
    snapshot() {}
    leave() {
      return null;
    }
    stop() {}
  },
}));
vi.mock('../../src/table/stage', () => ({
  CardStage: class {
    moveMs = 0;
    element = { classList: { add() {} }, querySelectorAll: () => [] };
    show = () => Promise.resolve();
    deal = () => Promise.resolve();
    pin() {}
    clearMarks() {}
    flag() {}
    setText() {}
    dispose() {}
  },
}));
vi.mock('../../src/table/seats', () => ({
  createSeat: () => ({ element: { dataset: {} }, setActive() {}, setBadges() {}, setNote() {}, say() {} }),
  createPrompt: () => ({ element: {}, set() {} }),
}));
vi.mock('../../src/ui/dom', () => ({
  el: () => ({ append() {}, remove() {}, style: { setProperty() {} }, dataset: {}, classList: { add() {} } }),
  wait: () => Promise.resolve(),
}));
vi.mock('../../src/ui/components', () => ({ button: () => ({}) }));
vi.mock('../../src/games/cribbage/board', () => ({ createBoard: () => ({ element: {}, size() {}, set() {}, dispose() {} }) }));
vi.mock('../../src/games/euchre/panels', () => ({ createBoards: () => ({ elements: [], set() {} }) }));

beforeAll(() => {
  (globalThis as { window?: unknown }).window ??= globalThis;
});

function mount(module: GameModule<any>, options: Record<string, string>, previous: Partial<GameResult> | null = null, seed = 1): any {
  held.actions = [];
  const context = {
    root: { classList: { add() {} }, dataset: {}, append() {} },
    game: { runId: 'r', seed, options, settingKey: options.level, knownWinnable: false, previous, resume: null },
    chrome: { setStatus() {}, setActions: (a: unknown[]) => held.actions.push(...a), setMenuItems() {} },
    ui: { toast() {}, ask: () => new Promise(() => {}) },
    settings: { get: (key: keyof typeof DEFAULT_SETTINGS) => DEFAULT_SETTINGS[key], onChange: () => () => {} },
    platform: { reducedMotion: () => true },
    save() {},
    finish() {},
    goHome() {},
  } as unknown as GameContext<any>;
  module.mount(context);
  return held.options;
}

const playing = (match: any, state: any, move: string) => {
  const a = match.engine.apply(state, move);
  if (!a.ok) throw new Error(a.reason);
  return a.state;
};

describe('Cribbage screen', () => {
  test('[C5] after a finished game the loser deals first; with none, the cards are cut', () => {
    for (const [previous, want] of [[{ ending: 'won' }, 'deal:opponent'], [{ ending: 'natural' }, 'deal:player']] as const) {
      const match = mount(cribbage, { level: 'medium', count: 'off' }, previous);
      const turn = match.next(match.engine.create(1, {}));
      expect(turn.choose()).toBe(want);
    }
    const match = mount(cribbage, { level: 'medium', count: 'off' });
    expect(match.next(match.engine.create(1, {}))).toBe('player');
  });

  test('[C12][G5] "Go" is said for the player after a pause, and there is no undo', () => {
    const match = mount(cribbage, { level: 'medium', count: 'off' });
    const state = { ...match.engine.create(1, {}), phase: 'play', dealer: 'opponent', turn: 'player', hands: { player: ['KS'], opponent: ['AS'] }, seq: [], total: 30 };
    const turn = match.next(state);
    expect([turn.choose(state), turn.pause]).toEqual(['player:go', 'read']);
    expect(match.next({ ...state, total: 0 })).toBe('player');
    expect(held.actions).toEqual([]);
  });

  test('[C7] the screen gives the computer only what it may see, at every level', () => {
    const wrong: string[] = [];
    for (const level of ['easy', 'medium', 'hard']) {
      for (let seed = 1; seed <= 4; seed++) {
        const match = mount(cribbage, { level, count: 'off' }, null, seed);
        let s = playing(match, match.engine.create(seed, {}), 'deal:player');
        const turn = match.next(s);
        // The player's six and the pack change places: nothing the computer can see.
        const hidden = [...s.deck, ...s.hands.player];
        const t = { ...s, hands: { ...s.hands, player: hidden.slice(0, 6) }, deck: hidden.slice(6) };
        const a = turn.choose(s);
        const b = match.next(t).choose(t);
        if (a !== b) wrong.push(`${level} seed ${seed}: ${a} became ${b}`);
        s = playing(match, s, a);
      }
    }
    expect(wrong).toEqual([]);
  });

  test("[C27][C28] the result keeps both scores, the skunk and the player's best hand", () => {
    const match = mount(cribbage, { level: 'medium', count: 'off' });
    const state = { ...match.engine.create(1, {}), score: { player: 121, opponent: 60 }, winner: 'player', best: 24 };
    const report = match.report(state);
    expect(report.highlights).toMatchObject({ you: 121, computer: 60, bestHand: 24, skunk: 'double', winner: 'player' });
    expect(report.summary.join()).toMatch(/Double skunk to you/);
    const lost = match.report({ ...state, score: { player: 90, opponent: 121 }, winner: 'opponent' });
    expect(lost.highlights.skunk).toBe('skunk');
    expect(lost.summary.join()).toMatch(/Skunk to the computer/);
  });
});

describe('Euchre screen', () => {
  test('[E26][G5] the screen gives each computer seat only what it may see, and there is no undo', () => {
    const wrong: string[] = [];
    for (const level of ['easy', 'medium', 'hard']) {
      for (let seed = 1; seed <= 8; seed++) {
        const match = mount(euchre, { level }, null, seed);
        const s = match.engine.create(seed, {});
        if (s.turn === 0) continue;
        // The other three hands and the unseen cards change places.
        const others = [0, 1, 2, 3].filter((i) => i !== s.turn);
        const pool = [...others.flatMap((i) => s.hands[i]), ...s.kitty].reverse();
        const hands = s.hands.map((h: string[], i: number) => (i === s.turn ? h : pool.splice(0, 5)));
        const t = { ...s, hands, kitty: pool };
        const a = match.next(s).choose(s);
        const b = match.next(t).choose(t);
        if (a !== b) wrong.push(`${level} seed ${seed}: ${a} became ${b}`);
      }
      expect(held.actions).toEqual([]);
    }
    expect(wrong).toEqual([]);
  });

  test("[E10] the dealer's partner's button says what happens (read from the source)", () => {
    const panels = readFileSync(path.resolve(import.meta.dirname, '../../src/games/euchre/panels.ts'), 'utf8');
    expect(panels).toContain("'Turn it down (play alone)'");
  });

  test('[E25] the result keeps who won and the lone marches', () => {
    const match = mount(euchre, { level: 'medium' });
    const state = { ...match.engine.create(1, {}), phase: 'over', score: [11, 4], tally: { hands: 9, marches: [2, 0], loneMarches: [1, 0], euchres: [1, 0] } };
    expect(match.report(state).highlights).toMatchObject({ us: 11, them: 4, loneMarches: 1 });
  });
});

describe('Pyramid screen', () => {
  const open = (module: GameModule<any>, options: Record<string, string>, state: unknown) => {
    const asked: string[] = [];
    let game: any = null;
    const context = {
      root: { classList: { add() {} }, dataset: {}, append() {} },
      game: { runId: 'r', seed: 1, options, settingKey: 'x', knownWinnable: false, previous: null, resume: state ? { moves: [], state, extra: {} } : null },
      chrome: { setStatus() {}, setActions() {}, setMenuItems() {} },
      ui: { toast() {}, ask: (d: { title: string }) => new Promise(() => void asked.push(d.title)) },
      settings: { get: (key: keyof typeof DEFAULT_SETTINGS) => DEFAULT_SETTINGS[key], onChange: () => () => {} },
      platform: { reducedMotion: () => true },
      save() {},
      finish() {},
      restarted() {},
    } as unknown as GameContext<any>;
    game = module.mount(context);
    return { game, asked };
  };

  test('[P12][P13][G9] no pairs left says so, and leaving records the cards left', async () => {
    const py: (string | null)[] = Array(28).fill(null);
    py[21] = 'AS';
    py[22] = '2S';
    const t = open(pyramid, { redeals: '0' }, { redeals: 0, redealsUsed: 0, pyramid: py, stock: ['3S'], waste: [], gone: [] });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(open(pyramid, { redeals: '0' }, null).game.leave()).toBeNull(); // nothing is recorded before a move
    t.game.play('turn');
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(t.asked).toEqual(['No more pairs']);
    expect(t.game.leave()).toMatchObject({ ending: 'natural', measures: { cardsLeft: 2 } });
  });
});
