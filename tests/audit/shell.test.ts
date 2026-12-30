// Independent audit of the rules that the shared solitaire screen and the services carry out:
// G3 to G13, K14, F12, P13, C28. The card table is replaced by a stand-in, so nothing is drawn.
import { beforeAll, describe, expect, test, vi } from 'vitest';
import type { AskOptions, EndReport, GameContext, GameModule, GameProgress } from '../../src/contracts/game';
import { replay } from '../../src/engine/engine';
import { createDealSource } from '../../src/deals/source';
import { game as freecell } from '../../src/games/freecell';
import { game as klondike } from '../../src/games/klondike';
import { game as pyramid } from '../../src/games/pyramid';
import { game as spider } from '../../src/games/spider';
import { GAMES } from '../../src/games/registry';
import { gameStats } from '../../src/history/stats';
import { GameClock } from '../../src/shell/clock';
import { DEFAULT_SETTINGS } from '../../src/contracts/settings';
import type { GameResult } from '../../src/contracts/result';
import { notTestable } from './helpers';
import { position as kPosition } from './positions';

vi.mock('../../src/table/stage', () => ({
  CardStage: class {
    moveMs = 0;
    layout = null;
    element = { isConnected: false, classList: { add() {} }, querySelector: () => null };
    show = () => Promise.resolve();
    deal = () => Promise.resolve();
    celebrate = () => Promise.resolve();
    pin() {}
    setText() {}
    clearMarks() {}
    showHint() {}
    select() {}
    showTargets() {}
    shake() {}
    flag() {}
    dim() {}
    dispose() {}
  },
}));
vi.mock('../../src/ui/dom', () => ({
  el: () => ({ classList: { add() {} }, set textContent(_t: string) {} }),
  wait: () => Promise.resolve(),
}));

beforeAll(() => {
  (globalThis as { window?: unknown }).window ??= globalThis;
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

interface Notice {
  title: string;
  buttons: string[];
  answer(id: string | null): Promise<void>;
}

interface Table {
  game: any;
  notices: Notice[];
  toasts: string[];
  finished: EndReport[];
  home: (EndReport | null | undefined)[];
  dealt: number;
  actions: string[];
  press(id: string): void;
  saved: GameProgress | null;
}

function open(module: GameModule<any>, options: Record<string, string>, state?: unknown, seed = 1, safeCards = true, resume?: GameProgress): Table {
  let actions: { id: string; onPress(): void; disabled?: boolean }[] = [];
  const table: Table = {
    game: null,
    notices: [],
    toasts: [],
    finished: [],
    home: [],
    dealt: 0,
    actions: [],
    saved: null,
    press(id) {
      actions.find((a) => a.id === id)!.onPress();
    },
  };
  const context: GameContext<any> = {
    root: { classList: { add() {} } } as unknown as HTMLElement,
    game: {
      runId: 'r',
      seed,
      options,
      settingKey: 'x',
      knownWinnable: false,
      previous: null,
      resume: resume ?? (state ? { moves: [], state, extra: { touched: false, stuckSeen: false } } : null),
    },
    chrome: {
      setStatus() {},
      setActions: (a) => {
        actions = a;
        table.actions = a.map((x) => x.id);
      },
      setMenuItems() {},
    },
    ui: {
      toast: (m) => void table.toasts.push(m),
      ask: <T extends string>(dialog: AskOptions<T>) =>
        new Promise<T | null>((resolve) => {
          table.notices.push({
            title: dialog.title,
            buttons: dialog.buttons.map((b) => b.id),
            answer: async (id) => {
              resolve(id as T | null);
              await settle();
            },
          });
        }),
    },
    settings: { get: (key) => (key === 'safeCards' ? safeCards : DEFAULT_SETTINGS[key]) as never, onChange: () => () => {} },
    platform: { reducedMotion: () => true } as never,
    save: (progress) => (table.saved = progress),
    finish: (report) => void table.finished.push(report),
    askForNewGame() {},
    dealAgain: () => void table.dealt++,
    goHome: (lost) => void table.home.push(lost),
    restarted() {},
  };
  table.game = module.mount(context);
  return table;
}

const moves = (t: Table): string[] => t.game.snapshot().moves;
const state = (t: Table): any => t.game.snapshot().state;
async function move(t: Table, m: string): Promise<void> {
  t.game.play(m);
  await settle();
}

/** Klondike with the black Fours out and the red Fours out: the red Five and black Five are safe. */
const fives = () => kPosition({ home: { S: 4, H: 4, D: 4, C: 4 }, stock: ['9S', '9H'], cols: [{ down: ['8D'], up: ['6C', '5H'] }, { down: [], up: ['KS'] }, { down: ['8C'], up: ['JD'] }] });

describe('automatic safe plays (G11)', () => {
  test('[G11] on by default; nothing moves before the first move; then every safe card goes, one move each', async () => {
    expect(DEFAULT_SETTINGS.safeCards).toBe(true);
    const t = open(klondike, { draw: '1' }, fives());
    await settle();
    expect(state(t).home.H).toBe(4);
    await move(t, 'stock'); // turns the Nine of Hearts
    expect(moves(t)).toEqual(['stock', 'c1>f']);
    expect([state(t).home.H, state(t).columns[0].up]).toEqual([5, ['6C']]);
  });

  test('[G5][G6][G11] one Undo takes back the move and its automatic plays, and nothing replays until the next move', async () => {
    const start = fives();
    const t = open(klondike, { draw: '1' }, start);
    await move(t, 'stock');
    t.press('undo');
    await settle();
    expect(moves(t)).toEqual([]);
    expect(state(t)).toEqual(start);
  });

  test('[G11] switched off, nothing goes by itself', async () => {
    const t = open(klondike, { draw: '1' }, fives(), 1, false);
    await move(t, 'stock');
    expect(moves(t)).toEqual(['stock']);
  });

  test('[G11] Draw 1 takes the safe turned card; Draw 3 never does', async () => {
    const s = (draw: number) => kPosition({ draw, home: { S: 4, H: 4, D: 4, C: 4 }, stock: ['9S', '9H', '9D', '5H'], cols: [{ down: [], up: ['KS'] }] });
    const one = open(klondike, { draw: '1' }, s(1));
    await move(one, 'stock');
    expect(moves(one)).toEqual(['stock', 'w>f']);
    const three = open(klondike, { draw: '3' }, s(3));
    await move(three, 'stock');
    expect(moves(three)).toEqual(['stock']);
  });

  test('[G11][P6] a free King in the pyramid goes by itself; one among the spare cards stays', async () => {
    const py: (string | null)[] = Array(28).fill(null);
    py[21] = 'KS';
    py[22] = '5H';
    const s = { redeals: 2, redealsUsed: 0, pyramid: py, stock: ['KH', 'AS'], waste: [], gone: [] };
    const t = open(pyramid, { redeals: '2' }, s);
    await move(t, 'turn');
    expect(moves(t)).toEqual(['turn', 'p7-1']);
    expect(state(t).stock).toEqual(['KH']);
  });

  test('[G11][K8] how long a safe card brought back down stays down', async () => {
    const s = kPosition({ home: { S: 4, H: 5, D: 4, C: 4 }, stock: ['9S'], cols: [{ down: [], up: ['6C'] }] });
    const t = open(klondike, { draw: '1' }, s);
    await move(t, 'fH>c1'); // the red Five comes back onto the black Six
    expect(state(t).columns[0].up).toEqual(['6C', '5H']);
    await move(t, 'stock'); // the very next move
    // The rule sends every safe card up after each move, so this is what the words require.
    expect([moves(t), state(t).columns[0].up]).toEqual([['fH>c1', 'stock', 'c1>f'], ['6C']]);
  });
});

/** Seven columns whose end cards can do nothing for each other, so there is no way on. */
const lost = (stock: string[] = []) =>
  kPosition({ stock, cols: ['KS', 'KH', 'KD', 'KC', '9S', '9H', '9D'].map((card, n) => ({ down: [['AH', 'AS', 'AD', 'AC', '2H', '2S', '2D'][n]!], up: [card] })) });

describe('a lost game (G9, G13)', () => {
  const stuckTable = async () => {
    const t = open(klondike, { draw: '1' }, lost(['5C']));
    await settle();
    await move(t, 'stock');
    return t;
  };

  test('[G9][G13] the notice comes at once, offering Undo, Restart, New deal, Home and Keep looking', async () => {
    const t = await stuckTable();
    expect(t.notices).toHaveLength(1);
    expect(t.notices[0]!.buttons).toEqual(['undo', 'restart', 'new', 'home', 'look']);
    expect(t.finished).toEqual([]); // never records a loss by itself
    await t.notices[0]!.answer('look');
    await move(t, 'stock');
    expect(t.notices).toHaveLength(1);
  });

  test('[G9][G13] a game stuck from the deal says so at once', async () => {
    const t = open(klondike, { draw: '1' }, lost());
    await settle();
    expect(t.notices).toHaveLength(1);
  });

  test('[G13] Home from "no moves left" ends the game as lost, and so does leaving it', async () => {
    const t = await stuckTable();
    await t.notices[0]!.answer('home');
    expect(t.home.map((r) => r?.ending)).toEqual(['natural']);
    const u = await stuckTable();
    await u.notices[0]!.answer('look');
    expect(u.game.leave().ending).toBe('natural');
  });

  test('[G9] Undo and Restart from the notice', async () => {
    const t = await stuckTable();
    await t.notices[0]!.answer('undo');
    expect(moves(t)).toEqual([]);
    const u = await stuckTable();
    await u.notices[0]!.answer('new');
    expect(u.dealt).toBe(1);
  });

  const through = async () => {
    // Two spare cards that can't go anywhere, and a column move still to find.
    const s = kPosition({ stock: ['3C', '3S'], cols: [{ down: ['2H'], up: ['9H'] }, { down: ['2D'], up: ['TS'] }] });
    const t = open(klondike, { draw: '1' }, s);
    await settle();
    return t;
  };

  test('[G13] once through the deck: the gentler notice, once, and leaving then is an early end', async () => {
    const t = await through();
    await move(t, 'stock');
    expect(t.notices).toHaveLength(0);
    await move(t, 'stock');
    expect(t.notices.map((n) => n.title)).toEqual(['Right through the deck']);
    expect(t.notices[0]!.buttons).toEqual(['show', 'undo', 'new', 'home', 'look']);
    await t.notices[0]!.answer('look');
    for (let i = 0; i < 6; i++) await move(t, 'stock');
    expect(t.notices).toHaveLength(1);
    expect(t.game.leave().ending).toBe('early');
    // Again only after another card is played and another full trip.
    await move(t, 'c1>c2');
    for (let i = 0; i < 6 && t.notices.length < 2; i++) await move(t, 'stock');
    expect(t.notices).toHaveLength(2);
  });

  test('[G13] Home from the gentler notice keeps the game; Show me gives the first hint', async () => {
    const t = await through();
    await move(t, 'stock');
    await move(t, 'stock');
    await t.notices[0]!.answer('home');
    expect(t.home).toEqual([undefined]);
    const u = await through();
    await move(u, 'stock');
    await move(u, 'stock');
    const before = u.toasts.length;
    await u.notices[0]!.answer('show');
    expect(u.toasts.slice(before).join()).toMatch(/Nine of Hearts/);
  });
});

describe('hints on the table (G12)', () => {
  test('[G12] each press shows the next, then says so and starts again; a move starts afresh', async () => {
    const t = open(klondike, { draw: '1' }, undefined, 7);
    await settle();
    const all = klondike.engine as any;
    const count = all.hints(state(t)).length;
    for (let i = 0; i <= count; i++) t.press('hint');
    expect(t.toasts).toHaveLength(count + 1);
    expect(t.toasts[count]).toContain(count === 1 ? 'the only one' : 'all of them');
    expect(t.toasts[count]).toContain(t.toasts[0]!);
    await move(t, 'stock');
    t.press('hint');
    expect(t.toasts[t.toasts.length - 1]).not.toContain('all of them');
  });
});

describe('the first hint (G12)', () => {
  const SPIDER = 'deal deal c7>c2 c10>c7 deal deal c10>c9 c9>c2 c9>c7 c5>c1 deal c9>c4 c6>c3 c3>c6:2 c7>c3 c3>c6:2 c3>c2:2';

  // The engine says when it sees no way forward. The table must still offer a move to try.
  async function firstPress(module: GameModule<any>, options: Record<string, string>, s: any): Promise<void> {
    const engine = module.engine as any;
    expect(engine.stuck(s)).toBe(false);
    const all = engine.hints(s).filter((hint: any) => hint.move);
    const t = open(module, options, s);
    await settle();
    t.press('hint');
    expect(t.toasts[0]).toContain('you could try this');
    expect(t.toasts[0]).toContain(all[0].text);
    // Every move still comes round once before the first is shown again.
    for (let i = 1; i <= all.length; i++) t.press('hint');
    expect(t.toasts[all.length - 1]).not.toContain('all of them');
    expect(t.toasts[all.length]).toContain('all of them');
  }

  test('[G12] FreeCell seed 2301, at the deal: the first press names a card and a place', async () => {
    await firstPress(freecell, {}, (freecell.engine as any).create(2301, {}));
  });

  test('[G12] Spider one suit, seed 53: the first press names a card and a place', async () => {
    await firstPress(spider, { suits: '1' }, replay(spider.engine as any, 53, { suits: '1' }, SPIDER.split(' ')).pop());
  });
});

describe('undo, move counts and Finish (G5, G6, K14, F12)', () => {
  test('[G5][G6] undo restores every earlier position exactly, in all four solitaires', async () => {
    for (const [module, options] of [[klondike, { draw: '3' }], [spider, { suits: '2' }], [freecell, {}], [pyramid, { redeals: '2' }]] as const) {
      const t = open(module as GameModule<any>, options as Record<string, string>, undefined, 9);
      await settle();
      const history = [JSON.stringify(state(t))];
      const counts = [0];
      for (let i = 0; i < 40; i++) {
        const legal = module.engine.legalMoves(state(t));
        if (!legal.length || module.engine.outcome(state(t))) break;
        await move(t, legal[(i * 7) % legal.length]!);
        history.push(JSON.stringify(state(t)));
        counts.push(moves(t).length);
      }
      expect(JSON.stringify(replay(module.engine as any, 9, options as never, moves(t)).pop())).toBe(history[history.length - 1]);
      while (history.length > 1) {
        history.pop();
        counts.pop();
        t.press('undo');
        expect(JSON.stringify(state(t))).toBe(history[history.length - 1]);
        expect(moves(t)).toHaveLength(counts[counts.length - 1]!);
      }
    }
  });

  test('[G5] a game resumed from its save can still be undone to the start', async () => {
    const t = open(klondike, { draw: '1' }, undefined, 4);
    await settle();
    for (let i = 0; i < 10; i++) await move(t, klondike.engine.legalMoves(state(t))[0]!);
    const u = open(klondike, { draw: '1' }, undefined, 4, true, t.saved!);
    await settle();
    while (moves(u).length) u.press('undo');
    expect(state(u)).toEqual(klondike.engine.create(4, { draw: '1' }));
  });

  test('[K14] the Finish button appears, and each card it plays counts one move', async () => {
    const s = kPosition({ home: { S: 11, H: 11, D: 11, C: 11 }, cols: [{ up: ['KS', 'QH'] }, { up: ['KH', 'QS'] }, { up: ['KD', 'QC'] }, { up: ['KC', 'QD'] }] as never });
    const t = open(klondike, { draw: '1' }, s, 1, false);
    await settle();
    expect(t.actions).toContain('finish');
    t.press('finish');
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(moves(t)).toHaveLength(8);
    expect(t.finished.map((r) => [r.ending, r.moves])).toEqual([['won', 8]]);
  });

  test('[G6] time runs from the first move, only while on screen, and undo cannot wind it back', () => {
    const clock = new GameClock(0);
    clock.touch(5000);
    expect(clock.read(5000).playMs).toBe(0);
    clock.startPlaying(10_000);
    clock.setVisible(false, 20_000);
    clock.setVisible(true, 50_000);
    expect(clock.read(55_000).playMs).toBe(15_000);
    clock.touch(400_000);
    expect(clock.read(400_000).playMs).toBe(360_000);
  });
});

const result = (part: Partial<GameResult>): GameResult => ({
  schema: 1, id: Math.random().toString(), gameId: 'klondike', options: { draw: '1' }, settingKey: 'draw-1', seed: 1, dealKey: 'klondike|draw-1|1', knownWinnable: false,
  ending: 'won', startedAt: 0, endedAt: 1, utcOffsetMinutes: 0, activeSeconds: 1, playSeconds: 1, moves: 100, measures: { moves: 100, seconds: 100 }, highlights: {}, appVersion: 'x', award: 'recorded', ...part,
});

describe('records and deals (G7, G10, P13)', () => {
  test('[G7] records are kept for each game and setting, and nothing is a streak', () => {
    const stats = gameStats(GAMES, [result({}), result({ settingKey: 'draw-3', dealKey: 'klondike|draw-3|1' })]);
    expect(stats[0]!.settings.map((s) => s.settingKey)).toEqual(['draw-1', 'draw-3']);
    expect(Object.keys(stats[0]!).join()).not.toMatch(/streak/i);
  });

  test('[G7] each time a deal is played counts, and the better result is kept', () => {
    const stats = gameStats(GAMES, [result({}), result({ moves: 90, measures: { moves: 90, seconds: 80 } })]);
    expect(stats[0]!.settings[0]!.bests[0]!.value).toBe(90);
    expect(stats[0]!.settings[0]!).toMatchObject({ played: 2, won: 2 });
  });

  test('[P13] the fewest cards left is shown until a first win', () => {
    const lostGame = result({ gameId: 'pyramid', settingKey: 'redeals-2', ending: 'natural', measures: { cardsLeft: 6, moves: 20, seconds: 9 } });
    const bests = gameStats(GAMES, [lostGame])[0]!.settings[0]!.bests;
    expect(bests.map((b) => [b.measure.key, b.value])).toEqual([['cardsLeft', 6]]);
  });

  test('[G10] "any deal" is a setting and winnable deals are the default', () => {
    expect(DEFAULT_SETTINGS.winnableDeals).toBe(true);
  });

  const source = createDealSource({ storage: null as never, randomSeed: () => 1 });
  const solitaires = GAMES.filter((g) => g.winnableDeals);
  if (solitaires.every((g) => source.hasAnyBank(g.id))) {
    notTestable('G10', 'banks of winnable deals are present, but their solutions are not stored to be replayed here');
  } else {
    notTestable('G10', `no bank of winnable deals yet for ${solitaires.filter((g) => !source.hasAnyBank(g.id)).map((g) => g.id).join(', ')}: those deals are random`);
  }

  notTestable('G9', 'how kindly the notice reads and looks is for the final testing');
  notTestable('G12', 'how the lit cards and places look is for the final testing');
});
