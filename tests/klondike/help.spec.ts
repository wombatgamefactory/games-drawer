// The help the game gives, in a real WebKit: automatic safe plays (G11), hints (G12) and noticing a lost
// game (G13), with Home from either notice in every solitaire that can be left in one.
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { GameResult, SavedGame } from '../../src/contracts/result';
import { replay } from '../../src/engine/engine';
import { klondikeEngine as engine } from '../../src/games/klondike/engine/klondike';
import type { KlondikeState } from '../../src/games/klondike/engine/klondike';
import { STUCK as STUCK_FREECELL } from '../freecell/games';
import { openDeal, openHome, settled, stored, tap, topOf, watchForErrors } from '../helpers/app';
import { STUCK as STUCK_PYRAMID } from '../pyramid/games';
import { STUCK, WON_DRAW_1 } from './games';
import { leaveAt } from './leave-at';

const status = (page: Page) => page.locator('.game-status');
const toast = (page: Page) => page.locator('.toast.is-shown');

/** The positions after `move` and after each safe play that follows it. */
function followed(state: KlondikeState, move: string): KlondikeState[] {
  const steps = replayFrom(state, move);
  for (let safe = engine.safePlay!(steps.at(-1)!, move); safe && !engine.outcome(steps.at(-1)!); safe = engine.safePlay!(steps.at(-1)!, move)) {
    steps.push(...replayFrom(steps.at(-1)!, safe));
  }
  return steps;
}
function replayFrom(state: KlondikeState, move: string): KlondikeState[] {
  const applied = engine.apply(state, move);
  if (!applied.ok) throw new Error(move);
  return [applied.state];
}

/** A deal, the moves made by hand so far, and a move that at least `plays` safe plays follow. */
function chain(plays: number): { seed: number; draw: string; moves: string[]; next: string; autos: number } {
  for (let seed = 1; seed < 500; seed++) {
    let state = engine.create(seed, { draw: '1' });
    const moves: string[] = [];
    for (let i = 0; i < 120 && !engine.stuck(state); i++) {
      const next = engine.hint(state)?.move;
      if (!next) break;
      const autos = followed(state, next).length - 1;
      if (autos >= plays && /^(c\d>c\d|w>c\d)/.test(next)) return { seed, draw: '1', moves, next, autos };
      state = replayFrom(state, next)[0]!;
      moves.push(next);
    }
  }
  throw new Error('no such deal');
}

/** Carry out an engine move by two taps (or one on the stock), with "Picks it up" chosen. */
async function makeMove(page: Page, move: string): Promise<void> {
  if (move === 'stock') return tap(page, await topOf(page, 'stock'));
  const [, from, to, count] = /^(\w+)>(\w+)(?::(\d+))?$/.exec(move)!;
  const pile = from === 'w' ? 'waste' : from!;
  const top = page.locator(`.card[data-pile="${pile}"][data-top]`);
  const index = Number(await top.getAttribute('data-index')) - (Number(count ?? 1) - 1);
  const card = page.locator(`.card[data-pile="${pile}"][data-index="${index}"]`);
  const suit = (await card.getAttribute('data-card'))![1];
  const target = await topOf(page, to === 'f' ? `f${suit}` : to!);
  await tap(page, card);
  await tap(page, target);
}

async function settings(page: Page, ...values: string[]): Promise<void> {
  await openHome(page);
  await page.locator('[data-id="settings"]').tap();
  for (const value of values) await page.locator(`[data-value="${value}"]`).tap();
}

const places = (page: Page) =>
  page.locator('.stage .card').evaluateAll((cards) => cards.map((c) => `${c.getAttribute('data-card')} ${c.getAttribute('data-pile')} ${c.getAttribute('data-index')}`).sort());
const atHome = (page: Page) => page.locator('.card[data-pile^="f"]');
const homeCount = (s: KlondikeState) => s.home.S + s.home.H + s.home.D + s.home.C;

test('G11: the setting is on, explained, and can be changed during a game', async ({ page }) => {
  await openDeal(page, 'klondike', 21);
  await page.locator('[data-id="menu"]').tap();
  await page.getByRole('dialog').locator('[data-id="settings"]').tap();
  const choice = page.getByRole('group', { name: 'Play safe cards for me' });
  await expect(choice).toContainText('go up by themselves');
  await expect(choice.locator('[data-value="on"]')).toHaveAttribute('aria-checked', 'true');
  await choice.locator('[data-value="off"]').tap();
  await expect(choice.locator('[data-value="off"]')).toHaveAttribute('aria-checked', 'true');
});

test('G11: with it off, nothing goes up by itself and Undo takes one move', async ({ page }) => {
  const game = chain(2);
  await settings(page, 'choose', 'quick', 'off');
  await leaveAt(page, 'klondike', game.seed, { draw: game.draw }, game.moves);
  await makeMove(page, game.next);
  await expect(status(page)).toHaveText(`${game.moves.length + 1} moves`);
  await settled(page);
  const state = replay(engine, game.seed, { draw: game.draw }, [...game.moves, game.next]).at(-1)!;
  await expect(atHome(page)).toHaveCount(homeCount(state));
  await page.locator('[data-id="undo"]').tap();
  await expect(status(page)).toHaveText(`${game.moves.length} moves`);
});

test('G11: safe cards go up one after another, and one Undo takes all back, even after closing', async ({ page, context }) => {
  const errors = watchForErrors(page);
  const game = chain(2);
  const count = game.moves.length;
  await settings(page, 'choose', 'relaxed');
  await leaveAt(page, 'klondike', game.seed, { draw: game.draw }, game.moves);
  const before = await places(page);
  // Note when each card sets off for a suit pile.
  await page.evaluate(() => {
    const times: number[] = [];
    (window as unknown as { times: number[] }).times = times;
    new MutationObserver((changes) => {
      for (const change of changes) {
        const card = change.target as HTMLElement;
        if (card.dataset.pile?.startsWith('f') && change.oldValue && !change.oldValue.startsWith('f')) times.push(performance.now());
      }
    }).observe(document.querySelector('.stage')!, { subtree: true, attributes: true, attributeFilter: ['data-pile'], attributeOldValue: true });
  });
  await makeMove(page, game.next);
  await expect(status(page)).toHaveText(`${count + 1 + game.autos} moves`);
  const end = followed(replay(engine, game.seed, { draw: game.draw }, game.moves).at(-1)!, game.next).at(-1)!;
  await expect(atHome(page)).toHaveCount(homeCount(end));
  const times = await page.evaluate(() => (window as unknown as { times: number[] }).times);
  for (let i = times.length - game.autos + 1; i < times.length; i++) expect(times[i]! - times[i - 1]!).toBeGreaterThan(150);
  await settled(page);
  const saved = await stored<SavedGame>(page, 'saves', 'klondike');
  expect(saved.moves).toHaveLength(count + 1 + game.autos);
  expect((saved.extra as { automatic: number[] }).automatic).toEqual(Array.from({ length: game.autos }, (_, i) => count + 1 + i));
  await page.close({ runBeforeUnload: false });

  const again = await context.newPage();
  await openHome(again);
  await again.locator('[data-id="continue"]').tap();
  await settled(again);
  await expect(status(again)).toHaveText(`${count + 1 + game.autos} moves`);
  await again.locator('[data-id="undo"]').tap();
  await expect(status(again)).toHaveText(`${count} moves`);
  await settled(again);
  expect(await places(again)).toEqual(before);
  expect(errors).toEqual([]);
});

test('G11: cards still on their way never hold up the next touch', async ({ page }) => {
  const errors = watchForErrors(page);
  const game = chain(2);
  await settings(page, 'choose', 'relaxed');
  await leaveAt(page, 'klondike', game.seed, { draw: game.draw }, game.moves);
  const before = await places(page);
  await makeMove(page, game.next);
  await page.locator('[data-id="undo"]').tap();
  await expect(status(page)).toHaveText(`${game.moves.length} moves`);
  await settled(page);
  expect(await places(page)).toEqual(before);
  expect(errors).toEqual([]);
});

test('G11: a safe play that wins ends the game properly', async ({ page }) => {
  const errors = watchForErrors(page);
  const states = replay(engine, WON_DRAW_1.seed, { draw: '1' }, WON_DRAW_1.moves);
  const index = WON_DRAW_1.moves.findIndex((move, i) => {
    const steps = followed(states[i]!, move);
    return steps.length > 1 && engine.outcome(steps.at(-1)!) !== null;
  });
  expect(index).toBeGreaterThan(0);
  const next = WON_DRAW_1.moves[index]!;
  await settings(page, 'choose', 'quick');
  await leaveAt(page, 'klondike', WON_DRAW_1.seed, { draw: '1' }, WON_DRAW_1.moves.slice(0, index));
  await makeMove(page, next);
  await expect(page.getByRole('heading', { name: 'You won. Well done.' })).toBeVisible();
  const [result] = await stored<GameResult[]>(page, 'results');
  expect(result).toMatchObject({ ending: 'won', moves: index + followed(states[index]!, next).length });
  expect(await stored(page, 'saves', 'klondike')).toBeUndefined();
  await expect(atHome(page)).toHaveCount(52);
  expect(errors).toEqual([]);
});

test('G11: nothing goes up before the first move, nor after Undo until the next', async ({ page }) => {
  // A deal with an Ace showing from the start.
  let seed = 1;
  while (!engine.safePlay!(engine.create(seed, { draw: '3' }))) seed++;
  await openDeal(page, 'klondike', seed, { draw: '3' });
  await expect(atHome(page)).toHaveCount(0);
  await expect(status(page)).toHaveText('0 moves');
  await tap(page, await topOf(page, 'stock'));
  await expect(atHome(page)).not.toHaveCount(0);
  await settled(page);
  await page.locator('[data-id="undo"]').tap();
  await expect(status(page)).toHaveText('0 moves');
  await settled(page);
  await expect(atHome(page)).toHaveCount(0);
  expect((await stored<SavedGame>(page, 'saves', 'klondike')).moves).toEqual([]);
});

test('G13: the notice comes by itself, once the automatic plays have finished', async ({ page }) => {
  // Moving the red Seven turns up an Ace, which goes up by itself, and then nothing is left to do.
  const columns = ['3C|8S', 'AH|7D', '5C|8C', '7C|TS', '9C|TC', '3S|4S', '7S|QS'].map((text) => {
    const [down, up] = text.split('|');
    return { down: [down!], up: [up!] };
  });
  const state: KlondikeState = { draw: 1, stock: [], waste: [], home: { S: 0, H: 0, D: 0, C: 0 }, columns };
  const [moved] = replayFrom(state, 'c2>c1');
  expect(engine.stuck(state)).toBe(false);
  expect(engine.stuck(replayFrom(moved!, 'c2>f')[0]!)).toBe(true);
  await settings(page, 'choose', 'relaxed');
  await leaveAt(page, 'klondike', 1, { draw: '1' }, [], state);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await makeMove(page, 'c2>c1');
  await expect(noMoves(page)).toBeVisible();
  // By then the Ace had arrived.
  await expect(page.locator('.card[data-pile="fH"]')).toHaveCount(1);
  await expect(status(page)).toHaveText('2 moves');
});

test('G12: a chosen card lights every place it can go', async ({ page }) => {
  // A deal where some card has two places or more.
  let seed = 0;
  let found: { pile: string; index: number; targets: string[] } | undefined;
  while (!found) {
    const state = engine.create(++seed, { draw: '1' });
    for (let i = 0; i < 7 && !found; i++) {
      const at = { pile: `c${i + 1}`, index: i };
      const targets = engine.targets(state, at).map((t) => t.pile);
      if (targets.length >= 2) found = { ...at, targets };
    }
  }
  await settings(page, 'choose');
  await openDeal(page, 'klondike', seed, { draw: '1' });
  await tap(page, await topOf(page, found.pile));
  await expect(page.locator('.is-selected')).toHaveCount(1);
  await expect(page.locator('.is-target')).toHaveCount(found.targets.length);
  for (const pile of found.targets) await expect(await topOf(page, pile)).toHaveClass(/is-target/);
});

test('G12: each press of Hint shows the next move, says when all have been shown, and a move starts afresh', async ({ page }) => {
  const seed = 21;
  const hints = engine.hints!(engine.create(seed, { draw: '1' }));
  await openDeal(page, 'klondike', seed, { draw: '1' });
  const press = () => page.locator('[data-id="hint"]').tap();
  for (const hint of hints) {
    await press();
    await expect(toast(page)).toHaveText([hint.text, hint.why].filter(Boolean).join(' '));
    await expect(page.locator('.card.is-hint')).toHaveCount(hint.cards.length);
    if (hint.to) await expect(page.locator('.is-hint-target')).toHaveCount(1 + (hint.also?.length ?? 0));
  }
  await press();
  await expect(toast(page)).toContainText(/That’s (all of them|the only one)/);
  await expect(toast(page)).toContainText(hints[0]!.text);
  await press();
  await tap(page, await topOf(page, 'stock'));
  await expect(page.locator('.is-hint')).toHaveCount(0);
  await settled(page);
  const state = replay(engine, seed, { draw: '1' }, (await stored<SavedGame>(page, 'saves', 'klondike')).moves).at(-1)!;
  await press();
  await expect(toast(page)).toContainText(engine.hints!(state)[0]!.text);
  await expect(toast(page)).not.toContainText('That’s');
});

/** A Draw 3 deal that can be turned right through with nothing going up and a move still to find. */
function idle(): { seed: number; turns: number } {
  for (let seed = 1; ; seed++) {
    const states = [engine.create(seed, { draw: '3' })];
    while (states.length < 30) {
      states.push(replayFrom(states.at(-1)!, 'stock')[0]!);
      const state = states.at(-1)!;
      if (engine.safePlay!(state) || engine.stuck(state)) break;
      if (engine.rightThrough!(states)) return { seed, turns: states.length - 1 };
    }
  }
}

async function turnThrough(page: Page, turns: number, from: number): Promise<void> {
  for (let i = 1; i <= turns; i++) {
    await tap(page, await topOf(page, 'stock'));
    await expect(status(page)).toHaveText(new RegExp(`^${from + i} moves?$`));
    await settled(page);
  }
}

test('G13: right through the deck without playing a card brings the gentle notice, once', async ({ page }) => {
  const errors = watchForErrors(page);
  const { seed, turns } = idle();
  await settings(page, 'quick');
  await openDeal(page, 'klondike', seed, { draw: '3' });
  const notice = page.getByRole('dialog', { name: 'Right through the deck' });
  await turnThrough(page, turns - 1, 0);
  await expect(notice).toHaveCount(0);
  await turnThrough(page, 1, turns - 1);
  await expect(notice).toBeVisible();
  await expect(notice).toContainText('There is still a move to find.');
  for (const name of ['Show me', 'Undo', 'New deal', 'Home', 'Keep looking']) await expect(notice.getByRole('button', { name })).toBeVisible();
  await notice.getByRole('button', { name: 'Show me' }).tap();
  const state = replay(engine, seed, { draw: '3' }, Array<string>(turns).fill('stock')).at(-1)!;
  await expect(toast(page)).toContainText(engine.hint(state)!.text);
  await expect(page.locator('.is-hint-target')).not.toHaveCount(0);
  // Round again: not a second time.
  await turnThrough(page, turns + 1, turns);
  await expect(notice).toHaveCount(0);
  // Leaving now is not the game's natural end.
  await page.locator('[data-id="new-game"]').tap();
  await page.getByRole('dialog').locator('[data-id="new"]').tap();
  await expect.poll(() => stored<GameResult[]>(page, 'results')).toHaveLength(1);
  expect((await stored<GameResult[]>(page, 'results'))[0]).toMatchObject({ ending: 'early' });
  expect(errors).toEqual([]);
});

test('G13: the gentle notice comes back only after a card is played, and Undo and New deal work from it', async ({ page }) => {
  const { seed, turns } = idle();
  await settings(page, 'quick', 'choose', 'off');
  await openDeal(page, 'klondike', seed, { draw: '3' });
  const notice = page.getByRole('dialog', { name: 'Right through the deck' });
  await turnThrough(page, turns, 0);
  await notice.getByRole('button', { name: 'Undo' }).tap();
  await expect(status(page)).toHaveText(`${turns - 1} moves`);
  await settled(page);
  await turnThrough(page, 1, turns - 1);
  await expect(notice).toHaveCount(0);
  // Play a card, then turn right through again.
  let state = replay(engine, seed, { draw: '3' }, Array<string>(turns).fill('stock')).at(-1)!;
  let played = turns;
  while (!engine.legalMoves(state).some((m) => m !== 'stock' && !m.startsWith('f'))) {
    await turnThrough(page, 1, played++);
    state = replayFrom(state, 'stock')[0]!;
  }
  const move = engine.legalMoves(state).find((m) => m !== 'stock' && !m.startsWith('f'))!;
  await makeMove(page, move);
  await expect(status(page)).toHaveText(`${++played} moves`);
  await settled(page);
  const states = replayFrom(state, move);
  while (!engine.rightThrough!(states)) states.push(replayFrom(states.at(-1)!, 'stock')[0]!);
  expect(engine.stuck(states.at(-1)!)).toBe(false);
  await turnThrough(page, states.length - 1, played);
  await expect(notice).toBeVisible();
  await notice.getByRole('button', { name: 'New deal' }).tap();
  await expect.poll(() => stored<GameResult[]>(page, 'results')).toHaveLength(1);
  expect((await stored<GameResult[]>(page, 'results'))[0]).toMatchObject({ ending: 'early' });
});

const noMoves = (page: Page) => page.getByRole('dialog').filter({ has: page.getByRole('button', { name: 'Keep looking' }) });
const atHomeScreen = (page: Page) => expect(page.getByRole('heading', { name: 'The Games Drawer' })).toBeVisible();

/** Every button of a notice can be hit, is on the screen, and only one of them stands out. */
async function tidy(page: Page): Promise<void> {
  for (const [width, height] of [[1180, 820], [820, 1180], [390, 844]] as const) {
    await page.setViewportSize({ width, height });
    const buttons = page.getByRole('dialog').getByRole('button');
    await expect(buttons).toHaveCount(5);
    for (const button of await buttons.all()) {
      const box = (await button.boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.width).toBeGreaterThanOrEqual(120);
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
      expect(box.y + box.height).toBeLessThanOrEqual(height);
    }
    await expect(page.getByRole('dialog').locator('.btn-primary')).toHaveCount(1);
    await expect(page.getByRole('dialog').locator('[data-id="home"] svg')).toBeAttached();
  }
}

for (const [game, seed, options, moves] of [
  ['klondike', STUCK.seed, { draw: STUCK.draw }, STUCK.moves],
  ['freecell', STUCK_FREECELL.seed, {}, STUCK_FREECELL.moves],
  ['pyramid', STUCK_PYRAMID.seed, { redeals: STUCK_PYRAMID.redeals }, STUCK_PYRAMID.moves],
] as const) {
  test(`G9, G13: Home from the "no moves" notice finishes the lost game in ${game}: paid once, never resumed`, async ({ page }) => {
    const errors = watchForErrors(page);
    await leaveAt(page, game, seed, { ...options }, [...moves]);
    await expect(noMoves(page)).toBeVisible();
    await expect(noMoves(page).getByRole('button')).toHaveText(['Undo', 'Restart this deal', 'New deal', 'Home', 'Keep looking']);
    await tidy(page);
    await noMoves(page).getByRole('button', { name: 'Home' }).tap();
    // It earned pieces, so the end panel comes first.
    await expect(page.getByRole('heading', { name: 'Good game.' })).toBeVisible();
    await page.locator('[data-id="choose-game"]').tap();
    await atHomeScreen(page);
    await expect(page.locator('[data-id="continue"]')).toHaveCount(0);
    expect(await stored(page, 'saves', game)).toBeUndefined();
    const results = await stored<GameResult[]>(page, 'results');
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({ gameId: game, ending: 'natural', award: 'recorded', moves: moves.length });
    const paid = await stored(page, 'rewards', 'state');
    await page.reload();
    await atHomeScreen(page);
    expect(await stored(page, 'rewards', 'state')).toEqual(paid);
    expect(await stored<GameResult[]>(page, 'results')).toHaveLength(1);
    await page.locator(`[data-game="${game}"]`).tap();
    await expect(page.locator('[data-id="play"]')).toBeVisible();
    expect(errors).toEqual([]);
  });
}

test('G13: Home from a lost game that earned nothing goes straight home', async ({ page }) => {
  // Nothing fits anything, and no move has been made: under five moves earns no pieces.
  const columns = ['3C|8S', '5C|8C', '7C|TS', '9C|TC', '3S|6S', '5S|6C', '7S|QS'].map((text) => {
    const [down, up] = text.split('|');
    return { down: [down!], up: [up!] };
  });
  const dead: KlondikeState = { draw: 1, stock: [], waste: [], home: { S: 0, H: 0, D: 0, C: 0 }, columns };
  await leaveAt(page, 'klondike', 1, { draw: '1' }, [], dead);
  await noMoves(page).getByRole('button', { name: 'Home' }).tap();
  await atHomeScreen(page);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await stored(page, 'saves', 'klondike')).toBeUndefined();
  expect(await stored<GameResult[]>(page, 'results')).toMatchObject([{ ending: 'natural', moves: 0 }]);
});

test('G13: Home from a deal that was lost before a card was touched keeps nothing', async ({ page }) => {
  // Seed 374 in Draw 3 has no way on from the start.
  expect(engine.stuck(engine.create(374, { draw: '3' }))).toBe(true);
  await openDeal(page, 'klondike', 374, { draw: '3' });
  await noMoves(page).getByRole('button', { name: 'Home' }).tap();
  await atHomeScreen(page);
  await expect(page.locator('[data-id="continue"]')).toHaveCount(0);
  await expect.poll(() => stored(page, 'saves', 'klondike')).toBeUndefined();
  expect(await stored(page, 'results')).toEqual([]);
});

test('G13: Home from the gentle notice keeps the game, and it resumes exactly', async ({ page }) => {
  const errors = watchForErrors(page);
  const { seed, turns } = idle();
  await settings(page, 'quick');
  await openDeal(page, 'klondike', seed, { draw: '3' });
  await turnThrough(page, turns, 0);
  const notice = page.getByRole('dialog', { name: 'Right through the deck' });
  await expect(notice.getByRole('button')).toHaveText(['Show me', 'Undo', 'New deal', 'Home', 'Keep looking']);
  await tidy(page);
  await page.setViewportSize({ width: 1180, height: 820 });
  await settled(page);
  const before = await places(page);
  const save = await stored<SavedGame>(page, 'saves', 'klondike');
  await notice.getByRole('button', { name: 'Home' }).tap();
  await atHomeScreen(page);
  expect(await stored(page, 'results')).toEqual([]);
  await page.locator('[data-id="continue"]').tap();
  await settled(page);
  await expect(status(page)).toHaveText(`${turns} moves`);
  expect(await places(page)).toEqual(before);
  expect(await stored<SavedGame>(page, 'saves', 'klondike')).toMatchObject({ runId: save.runId, moves: save.moves, state: save.state });
  // Answered once: it doesn't come straight back.
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(errors).toEqual([]);
});
