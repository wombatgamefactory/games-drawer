// For each of the ten games: how to make a first move by touch, and saved games one step from a win and
// from a loss, with the touches that finish them. Used by the whole-app journeys and the screenshots.
import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { SavedGame } from '../../src/contracts/result';
import type { GameId } from '../../src/contracts/game';
import { replay } from '../../src/engine/engine';
import type { Engine, GameOptions, Move } from '../../src/engine/engine';
import { showing as countedNow } from '../../src/games/cribbage/engine/cribbage';
import type { CribbageState } from '../../src/games/cribbage/engine/cribbage';
import { chooseMove as euchreChoice } from '../../src/games/euchre/engine/ai';
import { euchreEngine } from '../../src/games/euchre/engine/euchre';
import type { EuchreState } from '../../src/games/euchre/engine/euchre';
import { viewFor as euchreView } from '../../src/games/euchre/engine/view';
import { emptySheet } from '../../src/games/fourrows/engine/sheet';
import { freecellEngine } from '../../src/games/freecell/engine/freecell';
import { klondikeEngine } from '../../src/games/klondike/engine/klondike';
import { pyramidEngine } from '../../src/games/pyramid/engine/pyramid';
import { spiderEngine } from '../../src/games/spider/engine/spider';
import { BOXES } from '../../src/games/yacht/engine/score';
import { solve } from '../../src/games/sudoku/engine/logic';
import { cellName, sudokuEngine, valuesOf } from '../../src/games/sudoku/engine/sudoku';
import { positionWhere } from '../cribbage/table';
import { findPosition } from '../euchre/browser';
import { thrown } from '../fourrows/positions';
import * as freecell from '../freecell/games';
import { openHome, settled, tap, topOf } from '../helpers/app';
import * as klondike from '../klondike/games';
import * as pyramid from '../pyramid/games';
import * as spider from '../spider/games';
import { playGame, sensible } from '../videopoker/players';
import { card as yachtCard, position as yachtPosition } from '../yacht/positions';

export interface Position {
  seed: number;
  options: GameOptions;
  settingKey: string;
  moves: Move[];
  state: unknown;
  extra?: unknown;
  /** The touches that finish the game from here. */
  finish(page: Page): Promise<void>;
}

export interface GameJourney {
  id: GameId;
  name: string;
  /** Make the first move of a game just started with Play. */
  firstMove(page: Page): Promise<void>;
  win(): Position;
  /** Sudoku can't be lost. */
  loss?(): Position;
}

/** Everything on the table is still and, for the games that say so, waiting for a touch. */
export async function arrived(page: Page, game: GameId): Promise<void> {
  const root = page.locator('.game-root');
  await expect(root).toBeVisible();
  if (game === 'sudoku') return expect(page.locator('.sudoku[data-ready]')).toBeVisible();
  if (game === 'yacht' || game === 'fourrows') {
    return expect(page.locator(`.game-root.${game}[data-ready="true"], .dialog-end`).first()).toBeVisible({ timeout: 60_000 });
  }
  if (game === 'cribbage') await expect(page.locator('.cribbage-over[data-ready="true"], .dialog-end').first()).toBeVisible({ timeout: 60_000 });
  if (game === 'euchre') await expect(page.locator('.game-root.euchre[data-wait], .dialog-end').first()).toBeVisible({ timeout: 90_000 });
  if (game === 'videopoker') await expect(page.locator('.game-root.videopoker[data-wait], .dialog-end').first()).toBeVisible();
  await settled(page);
}

const button = (page: Page, id: string) => page.locator(`[data-id="${id}"]:visible`).first();

/** Put a position into storage as if the game had been left there. The app must be open already. */
export async function put(page: Page, game: GameId, at: Position, runId = `journey-${game}-${at.seed}`): Promise<void> {
  const now = Date.now();
  const save: SavedGame = {
    schema: 1, runId, gameId: game, seed: at.seed, options: at.options, settingKey: at.settingKey, knownWinnable: false, engineVersion: 1,
    moves: at.moves, state: at.state, extra: at.extra ?? { touched: true }, startedAt: now, updatedAt: now, activeMs: 400_000, playMs: 400_000,
  };
  await page.evaluate(
    ([key, value]) =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open('games-drawer');
        open.onsuccess = () => {
          const tx = open.result.transaction('saves', 'readwrite');
          tx.objectStore('saves').put(value, key);
          tx.oncomplete = () => {
            open.result.close();
            resolve(null);
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    [game, save] as const,
  );
}

/** Put a position into storage and open the game on it. */
export async function openAt(page: Page, game: GameId, at: Position, runId?: string): Promise<void> {
  await openHome(page);
  await put(page, game, at, runId);
  await page.goto(`./#/play/${game}`);
  await arrived(page, game);
}

const after = <S>(engine: Engine<S>, seed: number, options: GameOptions, moves: Move[]): S => replay(engine, seed, options, moves).at(-1)!;

/** A recorded solitaire stopped where the Finish button appears. */
function nearlyWon<S>(engine: Engine<S> & { finish(state: S): Move[] | null }, seed: number, options: GameOptions, settingKey: string, moves: Move[]): Position {
  const states = replay(engine, seed, options, moves);
  const at = states.findIndex((state) => engine.finish(state) !== null && !engine.outcome(state));
  return {
    seed, options, settingKey, moves: moves.slice(0, at), state: states[at],
    finish: async (page) => button(page, 'finish').tap(),
  };
}

/** A solitaire with nothing left to do: the notice comes by itself, and Home ends it as lost. */
function lost<S>(engine: Engine<S>, seed: number, options: GameOptions, settingKey: string, moves: Move[]): Position {
  return {
    seed, options, settingKey, moves, state: after(engine, seed, options, moves),
    finish: async (page) => page.getByRole('dialog').locator('[data-id="home"]').tap(),
  };
}

/** A four-suit game of Spider dealt out until there was no helpful move left (seed 5). */
const STUCK_SPIDER = 'deal deal deal deal c10>c1 c7>c6 deal c4>c10 c4>c9 c8>c7 c10>c5 c1>c7 c7>c4:2 c4>c7:2 c5>c10 c10>c5 c5>c10 c10>c5 c5>c10 c3>c5'.split(' ');

async function tapHinted<S>(page: Page, engine: { create(seed: number, options: GameOptions): S; hint(state: S): { cards: string[] } | null }, options: GameOptions): Promise<void> {
  const seed = Number(await page.locator('.game-root').getAttribute('data-seed'));
  const hint = engine.hint(engine.create(seed, options))!;
  const id = hint.cards[0];
  if (id) await tap(page, page.locator(`.card[data-card="${id}"]`));
  else await tap(page, await topOf(page, 'stock'));
}

/** The first move of a solitaire: the stock, which is always there to be tapped. */
const turnStock = (pile: string) => async (page: Page) => {
  await tap(page, await topOf(page, pile));
};

function sudokuNearlyDone(): Position {
  const options = { level: 'gentle', check: 'on' };
  const seed = 11;
  const moves: Move[] = ['puzzle:1'];
  let state = after(sudokuEngine, seed, options, moves);
  const answer = solve(valuesOf(state.givens)).values;
  const empty = [...state.givens].flatMap((v, i) => (v === '0' ? [i] : []));
  for (const cell of empty.slice(0, -1)) {
    const move = `${cellName(cell)}=${answer[cell]}`;
    const applied = sudokuEngine.apply(state, move);
    if (!applied.ok) throw new Error(applied.reason);
    state = applied.state;
    moves.push(move);
  }
  const last = empty.at(-1)!;
  return {
    seed, options, settingKey: 'gentle', moves, state, extra: { touched: true, notesOn: false },
    finish: async (page) => {
      await page.locator(`[data-cell="${cellName(last)}"]`).tap();
      await page.locator(`[data-digit="${answer[last]}"]`).tap();
    },
  };
}

/** In the count, with the first hand to be counted worth enough to take its owner to 121. */
function cribbageAt(winner: 'player' | 'opponent'): Position {
  const dealer = winner === 'player' ? 'opponent' : 'player';
  const at = positionWhere(5, (s) => s.phase === 'show' && s.dealer === dealer && s.show!.index === 0 && s.show!.step === 0 && countedNow(s)!.count.total > 0);
  const score = winner === 'player' ? { player: 120, opponent: 80 } : { player: 80, opponent: 120 };
  const state: CribbageState = { ...at.state, score, back: { player: score.player - 10, opponent: score.opponent - 10 } };
  return {
    seed: state.seed, options: { level: 'medium', count: 'off' }, settingKey: 'medium', moves: at.moves, state,
    finish: async (page) => {
      for (let i = 0; i < 8 && (await page.locator('.dialog-end').count()) === 0; i++) {
        await arrived(page, 'cribbage');
        const next = page.locator('.cribbage-panel [data-id="next"]');
        if (await next.isVisible()) await next.tap();
      }
    },
  };
}

/** The player's last card of the hand, with both sides on 9, so that the hand decides the game. */
function euchreAt(won: boolean): Position {
  const last = (s: EuchreState): boolean => s.phase === 'play' && s.turn === 0 && s.done.length === 4 && s.hands[0]!.length === 1;
  const ends = (s: EuchreState): [number, number] => {
    let now = s;
    while (!euchreEngine.outcome(now)) {
      const move = now.phase === 'trickDone' ? 'clear' : now.phase === 'handDone' ? 'next' : euchreChoice(euchreView(now, now.turn), 'medium');
      const applied = euchreEngine.apply(now, move);
      if (!applied.ok) throw new Error(applied.reason);
      now = applied.state;
    }
    return now.score;
  };
  const found = findPosition((s) => {
    if (!last(s)) return false;
    const [us, them] = ends({ ...s, score: [9, 9] });
    return (us > them) === won;
  });
  const state: EuchreState = { ...found.state, score: [9, 9] };
  return {
    seed: found.seed, options: { level: 'medium' }, settingKey: 'medium', moves: found.moves, state,
    finish: async (page) => {
      await tap(page, page.locator('.card[data-pile="south"]').first());
      // The hand's point is shown first; the button under it goes on to the end.
      await page.locator('.euchre-panel [data-id="next"]').tap({ timeout: 60_000 });
    },
  };
}

function videoPokerAt(won: boolean): Position {
  let best: ReturnType<typeof playGame> | null = null;
  for (let seed = 1; seed < 600; seed++) {
    const game = playGame(seed, 5, sensible);
    if (game.states.at(-1)!.won === won && (!best || game.moves.length < best.moves.length)) best = game;
  }
  const { seed, moves, states } = best!;
  const last = moves.at(-1)!;
  return {
    seed, options: {}, settingKey: 'standard', moves: moves.slice(0, -1), state: states.at(-2), extra: { held: [], hinted: false },
    finish: async (page) => {
      if (last === 'finish') return button(page, 'finish-now').tap();
      // The losing move of a game is its last draw: nothing held, or what the recorded game held.
      for (const place of last.slice(5).replace('-', '')) await button(page, `hold-${Number(place) + 1}`).tap();
      await button(page, 'draw').tap();
    },
  };
}

/** One box left to fill after three throws of 6 6 6 6 6. */
function yachtAt(won: boolean): Position {
  const filled = (points: number) => yachtCard(Object.fromEntries(BOXES.filter((box) => box !== 'chance').map((box) => [box, points])));
  const mine = filled(won ? 20 : 1);
  const theirs = yachtCard(Object.fromEntries(BOXES.map((box) => [box, 10])));
  const state = yachtPosition('6 6 6 6 6', mine, { throws: 3, throwNo: 38, cards: { player: mine, computer: theirs } });
  return {
    seed: state.seed, options: { level: 'medium' }, settingKey: 'medium', moves: [], state,
    finish: async (page) => page.locator('.yacht-box[data-box="chance"]').tap(),
  };
}

/** Step 2 with three misses and nothing crossed: leaving it is the fourth, which ends the game. */
function fourRowsAt(won: boolean): Position {
  const rich = { ...emptySheet(), rows: { ...emptySheet().rows, red: [2, 3, 4, 5, 6, 7, 8, 9], green: [12, 11, 10, 9, 8, 7] } };
  const state = {
    ...thrown({ mine: won ? { ...rich, misses: 3 } : { ...emptySheet(), misses: 3 }, theirs: won ? emptySheet() : rich }),
    phase: 'colour' as const, throwNo: 20,
  };
  return {
    seed: state.seed, options: { level: 'medium' }, settingKey: 'medium', moves: [], state,
    finish: async (page) => {
      await page.locator('.fr-actions [data-id="leave"]').tap();
      await page.locator('.fr-actions [data-id="carry-on"]').tap({ timeout: 3000 }).catch(() => undefined);
    },
  };
}

export const JOURNEYS: GameJourney[] = [
  {
    id: 'klondike',
    name: 'Klondike',
    firstMove: turnStock('stock'),
    win: () => nearlyWon(klondikeEngine, klondike.WON_DRAW_1.seed, { draw: '1' }, 'draw-1', klondike.WON_DRAW_1.moves),
    loss: () => lost(klondikeEngine, klondike.STUCK.seed, { draw: klondike.STUCK.draw }, `draw-${klondike.STUCK.draw}`, klondike.STUCK.moves),
  },
  {
    id: 'spider',
    name: 'Spider',
    firstMove: turnStock('st5'),
    win: () => {
      const { seed, suits, moves } = spider.WON_ONE_SUIT;
      const states = replay(spiderEngine, seed, { suits }, moves);
      const before = states.at(-2)!;
      const [from, to] = moves.at(-1)!.split(':')[0]!.split('>') as [string, string];
      const column = before.columns[Number(from.slice(1)) - 1]!;
      const count = Number(moves.at(-1)!.split(':')[1] ?? 1);
      const index = column.down.length + column.up.length - count;
      return {
        seed, options: { suits }, settingKey: 'suits-1', moves: moves.slice(0, -1), state: before,
        finish: async (page) => {
          await tap(page, page.locator(`.card[data-pile="${from}"][data-index="${index}"]`));
          await expect.poll(async () => page.locator(`.card[data-pile="${from}"][data-index="${index}"]`).count(), { message: `the run goes to ${to}` }).toBe(0);
        },
      };
    },
    loss: () => lost(spiderEngine, 5, { suits: '4' }, 'suits-4', STUCK_SPIDER),
  },
  {
    id: 'freecell',
    name: 'FreeCell',
    firstMove: async (page) => tapHinted(page, freecellEngine, {}),
    win: () => nearlyWon(freecellEngine, freecell.WON.seed, {}, 'standard', freecell.WON.moves),
    loss: () => lost(freecellEngine, freecell.STUCK.seed, {}, 'standard', freecell.STUCK.moves),
  },
  {
    id: 'pyramid',
    name: 'Pyramid',
    firstMove: async (page) => page.locator('.slot[data-pile="turn"]').tap(),
    win: () => {
      const { seed, redeals, moves } = pyramid.WON;
      const [a, b] = moves.at(-1)!.split('+') as [string, string];
      return {
        seed, options: { redeals }, settingKey: `redeals-${redeals}`, moves: moves.slice(0, -1), state: after(pyramidEngine, seed, { redeals }, moves.slice(0, -1)),
        finish: async (page) => {
          await tap(page, await topOf(page, a));
          await tap(page, await topOf(page, b));
        },
      };
    },
    loss: () => lost(pyramidEngine, pyramid.STUCK.seed, { redeals: pyramid.STUCK.redeals }, `redeals-${pyramid.STUCK.redeals}`, pyramid.STUCK.moves),
  },
  {
    id: 'cribbage',
    name: 'Cribbage',
    firstMove: async (page) => page.locator('.cribbage-dock [data-id="cut"]').tap(),
    win: () => cribbageAt('player'),
    loss: () => cribbageAt('opponent'),
  },
  {
    id: 'euchre',
    name: 'Euchre',
    firstMove: async (page) => {
      // The first thing asked of the player, whatever it is.
      const root = page.locator('.game-root.euchre');
      const wanted = await root.getAttribute('data-wait');
      if (wanted === 'bid') await page.locator('.euchre-panel [data-id="pass"]').tap();
      else if (wanted === 'play') await tap(page, page.locator('.card[data-pile="south"]:not(.is-dim)').first());
      else {
        await tap(page, page.locator('.card[data-pile="south"]').first());
        await page.locator('.euchre-panel [data-id="discard"]').tap();
      }
    },
    win: () => euchreAt(true),
    loss: () => euchreAt(false),
  },
  {
    id: 'sudoku',
    name: 'Sudoku',
    firstMove: async (page) => {
      await page.locator('.sudoku-cell:not(.is-given)').first().tap();
      await page.locator('[data-digit="1"]').tap();
    },
    win: sudokuNearlyDone,
  },
  {
    id: 'videopoker',
    name: 'Video Poker',
    firstMove: async (page) => {
      await page.locator('[data-id="bank"]').tap();
      await page.locator('.videopoker [data-id="deal"]').tap();
    },
    win: () => videoPokerAt(true),
    loss: () => videoPokerAt(false),
  },
  {
    id: 'yacht',
    name: 'Yacht',
    firstMove: async (page) => page.locator('[data-id="throw"]').tap(),
    win: () => yachtAt(true),
    loss: () => yachtAt(false),
  },
  {
    id: 'fourrows',
    name: 'Four Rows',
    firstMove: async (page) => {
      // Either the player throws, or the computer has thrown and there is step 1 to answer.
      const throwIt = page.locator('.fr-actions [data-id="throw"]');
      if (await throwIt.isVisible()) await throwIt.tap();
      else await page.locator('.fr-actions [data-id="leave"]').tap();
    },
    win: () => fourRowsAt(true),
    loss: () => fourRowsAt(false),
  },
];
