// The smaller shared parts: cards, random numbers, the clock, deals, layouts, devices and addresses.
import { describe, expect, test } from 'vitest';
import { GAME_IDS } from '../../src/contracts/game';
import type { GameId } from '../../src/contracts/game';
import { createDealSource } from '../../src/deals/source';
import { cardWords, isRed, standardDeck, valueOf } from '../../src/engine/cards';
import type { Engine } from '../../src/engine/engine';
import { createRng, hashText, rngFor } from '../../src/engine/rng';
import { createMemoryStorage } from '../../src/platform/memory-storage';
import { detectDevice, detectInstall } from '../../src/platform/web/web-platform';
import { readRoute } from '../../src/shell/app';
import { GameClock } from '../../src/shell/clock';
import { timeText } from '../../src/shell/game-host';
import { SolitaireSession } from '../../src/solitaire/session';
import { solveLayout } from '../../src/table/layout';

describe('cards (G1, G2)', () => {
  test('52 different cards', () => {
    expect(new Set(standardDeck()).size).toBe(52);
    expect(cardWords('TS')).toBe('Ten of Spades');
    expect(cardWords('KH-2')).toBe('King of Hearts');
    expect(isRed('4D')).toBe(true);
    expect([valueOf('AS'), valueOf('TS'), valueOf('KS')]).toEqual([1, 10, 13]);
  });
});

describe('seeded random numbers (G3)', () => {
  test('never change: saved games and banks of deals depend on these', () => {
    expect(createRng(1).shuffle(standardDeck()).slice(0, 8).join(' ')).toMatchInlineSnapshot(`"QH 6C JH JS 5C 6D QC 3C"`);
    expect(hashText('games-drawer')).toMatchInlineSnapshot(`2417228554`);
    expect(rngFor(1, 'hand', 2).int(1000)).toMatchInlineSnapshot(`887`);
  });
  test('a shuffle keeps every card, and different purposes differ', () => {
    expect(createRng(99).shuffle(standardDeck()).sort()).toEqual(standardDeck().sort());
    expect(rngFor(1, 'hand', 1).next()).not.toBe(rngFor(1, 'hand', 2).next());
  });
});

describe('the clock', () => {
  test('active time caps each gap at 60 seconds; play time does not (G6)', () => {
    const clock = new GameClock(0);
    clock.touch(10_000);
    clock.startPlaying(10_000);
    clock.touch(310_000);
    expect(clock.read(310_000)).toEqual({ activeMs: 70_000, playMs: 300_000 });
  });
  test('nothing counts while the app is out of sight', () => {
    const clock = new GameClock(0);
    clock.startPlaying(0);
    clock.setVisible(false, 5_000);
    clock.setVisible(true, 900_000);
    clock.touch(905_000);
    expect(clock.read(905_000)).toEqual({ activeMs: 10_000, playMs: 10_000 });
  });
  test('carries on from a save, survives the clock going back, and restarts the record time only', () => {
    const clock = new GameClock(1_000_000, { activeMs: 5_000, playMs: 4_000, playing: true });
    clock.touch(900_000);
    clock.touch(902_000);
    expect(clock.read(902_000)).toEqual({ activeMs: 7_000, playMs: 6_000 });
    clock.restart(902_000);
    clock.touch(903_000);
    expect(clock.read(903_000)).toEqual({ activeMs: 8_000, playMs: 0 });
  });
  test('time in words', () => {
    expect([1, 60, 250, 700].map(timeText)).toEqual(['1 second', '1 minute', '4 minutes 10 seconds', '11 minutes']);
  });
});

describe('where deals come from (G10)', () => {
  const bank = { './banks/klondike.draw-1.json': async () => ({ version: 1 as const, seeds: [11, 22, 33] }) };
  let n = 0;
  const platform = { storage: createMemoryStorage(), randomSeed: () => (n += 7) };

  test('without a bank any deal is given, and none is called winnable', async () => {
    const source = createDealSource(platform, {});
    expect(source.hasAnyBank()).toBe(false);
    expect((await source.next('klondike', 'draw-1', true)).knownWinnable).toBe(false);
  });
  test('with a bank no deal comes round again until all have been used', async () => {
    const source = createDealSource(platform, bank);
    expect(source.hasBank('klondike', 'draw-1')).toBe(true);
    expect(source.hasBank('klondike', 'draw-3')).toBe(false);
    const seeds = [];
    for (let i = 0; i < 3; i++) seeds.push((await source.next('klondike', 'draw-1', true)).seed);
    expect(seeds.sort()).toEqual([11, 22, 33]);
    expect(await source.next('klondike', 'draw-1', true)).toMatchObject({ knownWinnable: true });
    expect((await source.next('klondike', 'draw-1', false)).knownWinnable).toBe(false);
  });
  test('a bank that fails to load is no obstacle', async () => {
    const source = createDealSource(platform, { './banks/klondike.draw-1.json': async () => { throw new Error('gone'); } });
    expect((await source.next('klondike', 'draw-1', true)).knownWinnable).toBe(false);
  });
});

describe('layout', () => {
  const pile = (id: string, up: number, down = 0) => ({
    id,
    cards: Array.from({ length: up + down }, (_, i) => ({ id: `${id}-${i}`, faceUp: i >= down })),
  });
  const columns = (count: number, room?: number) => ({
    width: count * 1.1 - 0.1,
    height: 2,
    piles: Array.from({ length: count }, (_, i) => ({ id: `c${i}`, label: `c${i}`, x: i * 1.1, y: 0, fan: { direction: 'down' as const, up: 0.28, down: 0.12, room } })),
  });

  test('a long column is squeezed until it fits, face-down cards first', () => {
    const solved = solveLayout(columns(10), [pile('c0', 14, 5)], { width: 820, height: 420 });
    const cards = solved.cards.filter((c) => c.pile === 'c0');
    expect(cards.at(-1)!.y + solved.cardHeight).toBeLessThanOrEqual(420);
    const step = (i: number) => cards[i + 1]!.y - cards[i]!.y;
    expect(step(0)).toBeLessThan(0.12 * solved.cardHeight);
    expect(step(10)).toBeGreaterThan(step(0));
  });
  test('ten columns, eight and a pyramid stay inside the space', () => {
    for (const [width, height] of [[1180, 756], [820, 1040], [390, 700], [1440, 836]] as const) {
      for (const count of [7, 8, 10]) {
        const solved = solveLayout(columns(count), [pile(`c${count - 1}`, 3)], { width, height });
        for (const card of solved.cards) {
          expect(card.x).toBeGreaterThanOrEqual(0);
          expect(card.x + solved.cardWidth).toBeLessThanOrEqual(width);
        }
      }
      const rows = Array.from({ length: 7 }, (_, r) => Array.from({ length: r + 1 }, (_c, i) => ({ id: `p${r}-${i}`, label: '', x: 3.3 - r * 0.55 + i * 1.1, y: r * 0.5, layer: r }))).flat();
      const solved = solveLayout({ width: 7.6, height: 5.3, piles: rows }, rows.map((r) => pile(r.id, 1)), { width, height });
      expect(solved.cards).toHaveLength(28);
      for (const card of solved.cards) {
        expect(card.x).toBeGreaterThanOrEqual(0);
        expect(card.x + solved.cardWidth).toBeLessThanOrEqual(width);
        expect(card.y + solved.cardHeight).toBeLessThanOrEqual(height);
      }
      expect(solved.cards.find((c) => c.pile === 'p6-0')!.z).toBeGreaterThan(solved.cards.find((c) => c.pile === 'p5-0')!.z);
    }
  });
});

describe('undo history', () => {
  // A counter: "+n" adds.
  const counter: Engine<{ n: number }> = {
    id: 'counter', version: 1, create: () => ({ n: 0 }), legalMoves: () => ['+1'], outcome: () => null,
    apply: (s, m) => (/^\+\d$/.test(m) ? { ok: true, state: { n: s.n + Number(m.slice(1)) } } : { ok: false, reason: 'no' }),
  };
  test('undo restores the very state before, without limit (G5)', () => {
    const session = SolitaireSession.start(counter, 1, {});
    const states = [session.state];
    for (let i = 0; i < 200; i++) {
      session.play('+1');
      states.push(session.state);
    }
    for (let i = 199; i >= 0; i--) {
      session.undo();
      expect(session.state).toBe(states[i]);
      expect(session.moveCount).toBe(i);
    }
    expect(session.undo()).toBe(false);
    expect(session.touched).toBe(true);
  });
  test('a save from an engine whose rules have changed keeps its position', () => {
    const session = SolitaireSession.resume(counter, 1, {}, { moves: ['+1', 'old move'], state: { n: 42 }, touched: true });
    expect(session.state).toEqual({ n: 42 });
    expect(session.canUndo).toBe(false);
    expect(session.moveCount).toBe(2);
  });
});

describe('devices and addresses', () => {
  test('an iPad is known by its touch screen even when it calls itself a Mac', () => {
    const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.4 Safari/605.1.15';
    expect(detectDevice({ userAgent: mac, platform: 'MacIntel', maxTouchPoints: 5 })).toBe('ipad');
    expect(detectDevice({ userAgent: mac, platform: 'MacIntel', maxTouchPoints: 0 })).toBe('other');
    expect(detectDevice({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X)', platform: 'iPhone', maxTouchPoints: 5 })).toBe('iphone');
    expect(detectInstall('ipad', false)).toBe('ios-safari');
    expect(detectInstall('ipad', true)).toBe('installed');
    expect(detectInstall('other', false)).toBe('other');
  });
  test('addresses', () => {
    const isGame = (id: string): id is GameId => (GAME_IDS as readonly string[]).includes(id);
    expect(readRoute('', isGame)).toEqual({ screen: 'home' });
    expect(readRoute('#/settings', isGame)).toEqual({ screen: 'settings' });
    expect(readRoute('#/play/klondike?seed=5&draw=3', isGame)).toEqual({ screen: 'game', gameId: 'klondike', seed: 5, options: { draw: '3' } });
    expect(readRoute('#/play/poker', isGame)).toEqual({ screen: 'home' });
    expect(readRoute('#/constructor', isGame)).toEqual({ screen: 'home' });
  });
});
