// The reward design, rule by rule, against the pure engine.
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { createRng, hashText } from '../../src/engine/rng';
import { dateText, dayKey, dayNumber } from '../../src/rewards/engine/day';
import { gridFor, knobsFor, overlaps, pieceOrder, piecePaths } from '../../src/rewards/engine/picture';
import { fresh, noteList, openApp, place, settle, upgrade, welcome } from '../../src/rewards/engine/state';
import type { State } from '../../src/rewards/engine/state';
import { AMOUNTS, PAID_DEALS_KEPT, PIECES } from '../../src/rewards/engine/values';
import type { RewardGame } from '../../src/rewards/engine/values';
import * as words from '../../src/rewards/engine/words';
import { amounts, begun, earned, game, noon, pictures, play, rules, STOCK, stockOf } from './helpers';

const GAMES: RewardGame[] = ['klondike', 'spider', 'freecell', 'pyramid', 'cribbage', 'euchre', 'sudoku', 'videopoker', 'yacht', 'fourrows'];
/** RW5 and RW7 as the design prints them: finish, extra for a win, game 5 onwards. */
const TABLE: Record<RewardGame, [number, number, number]> = {
  pyramid: [2, 1, 1],
  klondike: [3, 1, 2],
  freecell: [4, 1, 2],
  sudoku: [4, 1, 2],
  spider: [5, 2, 3],
  cribbage: [5, 2, 3],
  euchre: [5, 2, 3],
  videopoker: [2, 1, 1],
  yacht: [4, 1, 2],
  fourrows: [4, 1, 2],
};

/** A state on a day when `n` games of `gameId` have already counted, and nothing else is new. */
function afterGames(gameId: RewardGame, n: number): State {
  return play(begun(), ...Array.from({ length: n }, () => game(gameId))).state;
}

describe('amounts', () => {
  test('RW1: the same games always give the same amounts, whatever picture is in progress', () => {
    const games = GAMES.map((id) => game(id, { ending: 'won' }));
    const run = (prefix: string) => {
      let state = begun();
      return games.map((ended) => {
        const result = settle(state, ended, rules, stockOf(pictures(12, prefix)));
        state = result.state;
        return result.award.pieces;
      });
    };
    expect(run('a')).toEqual(run('b'));
  });

  test('RW2: pieces are never removed, and no wording speaks of streaks, chances or hurry', () => {
    const rng = createRng(1);
    let state = begun();
    for (let i = 0; i < 400; i++) {
      const before = earned(state);
      const at = noon(1) + (rng.int(60) - 20) * 3_600_000 * 9;
      state = settle(state, game(rng.pick(GAMES), { ending: rng.pick(['won', 'natural', 'early']), endedAt: at, utcOffsetMinutes: rng.pick([-600, 0, 60, 720]) }), rules, STOCK).state;
      expect(earned(state)).toBeGreaterThanOrEqual(before);
    }
    const all = JSON.stringify([words.WORDS, words.HOW_PIECES_WORK, words.statusLine(0, false), words.statusLine(9, false)]);
    expect(all).not.toMatch(/streak|so close|hurry|don’t miss|expire|lose|lost|chance|lucky|coins|spin|today only|last chance/i);
  });

  for (const id of GAMES) {
    const [finish, win, later] = TABLE[id];
    test(`RW3, RW5: ${id} finishes for ${finish}, winning adds ${win}`, () => {
      // Video Poker alone has no "best yet" pieces (RW11a).
      expect(AMOUNTS[id]).toEqual({ finish, win, later, ...(id === 'videopoker' ? { best: false } : {}) });
      const seen = afterGames(id, 1);
      expect(play(seen, game(id)).last.lines).toEqual([{ id: 'finish', n: finish }]);
      expect(play(seen, game(id, { ending: 'won' })).last.lines).toEqual([{ id: 'finish', n: finish }, { id: 'win', n: win }]);
    });

    test(`RW7: from the fifth game of a day, ${id} gives ${later} and no win bonus`, () => {
      const busy = afterGames(id, 4);
      expect(play(busy, game(id, { ending: 'won' })).last.lines).toEqual([{ id: 'finish', n: later }]);
      // No daily cap beyond this.
      expect(play(busy, ...Array.from({ length: 20 }, () => game(id))).awards.every((a) => a.pieces === later)).toBe(true);
    });

    const opponent = ['cribbage', 'euchre', 'yacht', 'fourrows'].includes(id);
    test(`RW4: ${id} left early ${opponent ? 'earns nothing' : 'earns a piece for each 150 seconds, up to the finishing value'}`, () => {
      const seen = afterGames(id, 1);
      const left = (seconds: number, state = seen) => play(state, game(id, { ending: 'early', activeSeconds: seconds })).last;
      expect(left(149).pieces).toBe(0);
      if (opponent) return expect(left(100_000).pieces).toBe(0);
      expect(left(150).lines).toEqual([{ id: 'time', n: 1 }]);
      expect(left(299).pieces).toBe(1);
      expect(left(150 * finish).pieces).toBe(finish);
      expect(left(100_000).pieces).toBe(finish);
      expect(left(100_000, afterGames(id, 4)).pieces).toBe(later);
    });

    test(`RW3: a ${id} ${opponent ? 'game lost in few moves still earns in full' : 'dead end under 5 moves earns nothing'}`, () => {
      const seen = afterGames(id, 1);
      expect(play(seen, game(id, { moves: 4 })).last.pieces).toBe(opponent ? finish : 0);
      expect(play(seen, game(id, { moves: 5 })).last.pieces).toBe(finish);
    });
  }

  test('RW4: an early ending that earns does not get a win bonus and is called time spent playing', () => {
    const award = play(begun(), game('spider', { ending: 'early', activeSeconds: 450 })).last;
    expect(amounts(award)).toEqual({ time: 3, first: 6, new: 4 });
  });

  test('RW6: difficulty, settings and “any deal” change nothing', () => {
    for (const settingKey of ['draw-1', 'draw-3', 'suits-4', 'hard']) {
      expect(play(begun(), game('klondike', { settingKey, ending: 'won' })).last.pieces).toBe(3 + 1 + 6 + 4);
    }
  });

  test('RW8: 6 more on the first counted game of a day, and only that one', () => {
    const { awards } = play(begun(), game('klondike', { ending: 'early', activeSeconds: 10 }), game('klondike'), game('klondike'), game('klondike', { endedAt: noon(2) }));
    expect(awards.map((a) => amounts(a).first)).toEqual([undefined, 6, undefined, 6]);
  });

  test('RW9: 4 more the first time each game is ever counted, 40 at most', () => {
    const { awards } = play(begun(), ...GAMES.map((id) => game(id)), ...GAMES.map((id) => game(id, { endedAt: noon(3) })));
    expect(awards.reduce((sum, a) => sum + (amounts(a).new ?? 0), 0)).toBe(40);
  });

  test('RW10: 2 more, once a day, when the day first holds two different games', () => {
    const { awards } = play(begun(), game('klondike'), game('klondike'), game('spider'), game('pyramid'));
    expect(awards.map((a) => amounts(a).variety)).toEqual([undefined, undefined, 2, undefined]);
  });

  const wins = (gameId: RewardGame, key: string, values: number[], settingKey = 'standard') =>
    play(begun(), ...values.map((value, i) => game(gameId, { ending: 'won', settingKey, measures: { [key]: value }, endedAt: noon(1 + i) })));

  test('RW11: 3 more for a strictly better win, from the fourth win', () => {
    // Fewest moves: the third is a best but too soon, the fifth only equals it.
    expect(wins('klondike', 'moves', [100, 99, 90, 80, 80, 81, 79]).awards.map((a) => amounts(a).best)).toEqual([undefined, undefined, undefined, 3, undefined, undefined, 3]);
  });

  test('RW11: the measure is the one each manifest marks: fewest moves for Pyramid, score for Spider, margin for Cribbage', () => {
    expect(amounts(wins('pyramid', 'moves', [30, 30, 30, 29]).last).best).toBe(3);
    expect(amounts(wins('spider', 'score', [500, 600, 700, 701]).last).best).toBe(3);
    expect(amounts(wins('spider', 'score', [500, 600, 700, 699]).last).best).toBeUndefined();
    expect(amounts(wins('cribbage', 'margin', [5, 6, 7, 8]).last).best).toBe(3);
    expect(amounts(wins('euchre', 'margin', [8, 6, 7, 3]).last).best).toBeUndefined();
  });

  test('RW11: each setting is counted apart, and only one best a day across all games', () => {
    const three = wins('klondike', 'moves', [100, 100, 100], 'draw-1').state;
    expect(amounts(play(three, game('klondike', { ending: 'won', settingKey: 'draw-3', measures: { moves: 1 } })).last).best).toBeUndefined();
    const both = play(three, ...[100, 100, 100].map((moves) => game('freecell', { ending: 'won', measures: { moves } }))).state;
    const { awards } = play(both, game('klondike', { ending: 'won', settingKey: 'draw-1', measures: { moves: 90 }, endedAt: noon(9) }), game('freecell', { ending: 'won', measures: { moves: 90 }, endedAt: noon(9) }));
    expect(awards.map((a) => amounts(a).best)).toEqual([3, undefined]);
  });

  test('RW12: 4 pieces of welcome, once', () => {
    const once = welcome(fresh());
    expect(once.owed).toBe(4);
    expect(welcome(once).owed).toBe(4);
    const placed = place(once, STOCK, '2026-12-01').state;
    expect([placed.current!.count, placed.owed]).toEqual([4, 0]);
  });

  test('RW13: one deal pays once; a replay says so and does not count', () => {
    const deal = game('klondike', { ending: 'won' });
    const { state, awards } = play(begun(), deal, { ...deal, endedAt: noon(2) });
    expect(awards[1]).toMatchObject({ pieces: 0, replay: true, lines: [] });
    expect(state.day.key).toBe('2026-12-01');
    expect(state.wins['klondike|standard']!.count).toBe(1);
    // The next game that day is still the second one.
    expect(play(state, game('klondike')).last.pieces).toBe(3);
  });

  test('RW13: a deal left too soon to earn can still pay later, and only the newest 5,000 are kept', () => {
    const deal = game('klondike', { ending: 'early', activeSeconds: 20 });
    expect(play(begun(), deal, { ...deal, ending: 'natural' }).last.pieces).toBeGreaterThan(0);
    const full = { ...begun(), paidDeals: Array.from({ length: PAID_DEALS_KEPT }, (_, i) => `old-${i}`) };
    const kept = play(full, game('klondike')).state.paidDeals;
    expect(kept).toHaveLength(5000);
    expect(kept[0]).toBe('old-1');
  });

  test('settle changes nothing it was given', () => {
    const state = play(begun(), game('klondike')).state;
    const before = JSON.stringify(state);
    play(state, game('spider', { ending: 'won', endedAt: noon(5) }));
    expect(JSON.stringify(state)).toBe(before);
  });
});

describe('days and clocks', () => {
  test('a day starts at 04:00 local time', () => {
    expect(dayKey(Date.UTC(2026, 11, 2, 3, 59), 0)).toBe('2026-12-01');
    expect(dayKey(Date.UTC(2026, 11, 2, 4, 0), 0)).toBe('2026-12-02');
    expect(dayKey(Date.UTC(2026, 11, 1, 17, 0), 660)).toBe('2026-12-02');
    expect(dayKey(Date.UTC(2027, 0, 1, 1, 0), 0)).toBe('2026-12-31');
    expect(dateText('2026-12-01')).toBe('01/12/2026');
    expect(dayNumber('2027-01-01') - dayNumber('2026-12-31')).toBe(1);
    for (let i = 0; i < 1500; i++) {
      const at = Date.UTC(2026, 0, 1, 12) + i * 86_400_000;
      expect(dayKey(at, 0)).toBe(new Date(at).toISOString().slice(0, 10));
    }
  });

  const firsts = (state: State, at: number, offset = 0) => {
    const result = play(state, game('klondike', { endedAt: at, utcOffsetMinutes: offset }));
    return { state: result.state, bonus: amounts(result.last).first ?? 0 };
  };

  test('a clock put back never pays a day’s bonus twice', () => {
    let now = firsts(begun(), noon(10)).state;
    now = firsts(now, noon(9)).state;
    expect(firsts(now, noon(10)).bonus).toBe(0);
    expect(firsts(now, noon(9)).bonus).toBe(0);
  });

  test('a clock put forward and back again never pays a day’s bonus twice', () => {
    let now = firsts(begun(), noon(10)).state;
    const ahead = firsts(now, noon(20));
    expect(ahead.bonus).toBe(6);
    now = ahead.state;
    for (const day of [10, 20]) expect(firsts(now, noon(day)).bonus).toBe(0);
    // A day not used yet still pays.
    expect(firsts(now, noon(11)).bonus).toBe(6);
    expect(earned(now)).toBeGreaterThan(0);
  });

  test('a new time zone never pays a day’s bonus twice and takes nothing away', () => {
    const london = firsts(begun(), noon(10, 9), 0);
    // To Sydney and back within the same date.
    const sydney = firsts(london.state, noon(10, 9, 30), 660);
    expect(sydney.bonus).toBe(0);
    const late = firsts(sydney.state, noon(10, 18), 660);
    expect(late.bonus).toBe(6); // 05:00 on the 11th in Sydney: a new day there
    const home = firsts(late.state, noon(10, 20), 0);
    expect(home.bonus).toBe(0);
    expect(firsts(home.state, noon(11, 12), 0).bonus).toBe(0);
    expect(earned(home.state)).toBeGreaterThan(earned(late.state));
  });

  test('RW25: nothing decays; the welcome back is noted after 14 or more days away', () => {
    const state = { ...play(begun(), game('klondike')).state, lastOpenDate: '2026-12-01' };
    expect(openApp(state, '2026-12-14').away).toBe(false);
    const back = openApp(state, '2026-12-15');
    expect(back.away).toBe(true);
    expect({ ...back.state, lastOpenDate: state.lastOpenDate }).toEqual(state);
    expect(openApp(state, '2026-11-01').away).toBe(false);
    expect(openApp(fresh(), '2026-12-15').away).toBe(false);
    expect(openApp(back.state, '2026-12-15').away).toBe(false);
  });

  test('RW26: after four games the pace slows and nothing is blocked or nagged', () => {
    const { awards } = play(begun(), ...Array.from({ length: 12 }, () => game('spider')));
    expect(awards.slice(4).every((a) => a.pieces === 3)).toBe(true);
    expect(words.statusLine(12, false)).not.toMatch(/break|rest|stop|enough/i);
  });
});

describe('the picture', () => {
  test('RW15: 24 pieces, 6 by 4 when wide or square, 4 by 6 when tall', () => {
    expect(gridFor(1200, 900)).toEqual({ cols: 6, rows: 4 });
    expect(gridFor(900, 900)).toEqual({ cols: 6, rows: 4 });
    expect(gridFor(900, 1200)).toEqual({ cols: 4, rows: 6 });
    expect(PIECES).toBe(24);
  });

  test('RW16: neighbours share the same curve, and outer edges are straight', () => {
    const grid = gridFor(600, 400);
    const paths = piecePaths(600, 400, grid, knobsFor('a', 1, grid));
    expect(paths).toHaveLength(24);
    const curves = (d: string) => d.match(/C/g)?.length ?? 0;
    expect(curves(paths[0]!)).toBe(6); // a corner: two interior edges
    expect(curves(paths[7]!)).toBe(12);
    // The right edge of piece 0 is the left edge of piece 1, run backwards.
    const points = (d: string) => new Set(d.match(/-?[\d.]+ -?[\d.]+/g));
    const shared = [...points(paths[0]!)].filter((p) => points(paths[1]!).has(p));
    expect(shared.length).toBeGreaterThanOrEqual(9);
    // The first cubic of a horizontal edge: controls (0.35, 0) and (0.42, 0.03), to (0.40, 0.09), of a 100 unit cell.
    const s = knobsFor('a', 1, grid).horizontal[0]![0]!;
    expect(paths[6]).toContain(`C35 ${100 + 0} 42 ${100 + 3 * s} 40 ${100 + 9 * s}`);
  });

  test('RW18: the seed is FNV-1a of photo#round; knobs are drawn first, row by row', () => {
    const rng = createRng(hashText('holiday#1'));
    const draws = () => (rng.next() < 0.5 ? 1 : -1);
    const knobs = knobsFor('holiday', 1, { cols: 6, rows: 4 });
    expect(knobs.vertical).toEqual(Array.from({ length: 4 }, () => Array.from({ length: 5 }, draws)));
    expect(knobs.horizontal).toEqual(Array.from({ length: 3 }, () => Array.from({ length: 6 }, draws)));
    expect(knobsFor('holiday', 2, { cols: 6, rows: 4 })).not.toEqual(knobs);
    expect(pieceOrder('holiday', 1, 1200, 900)).toEqual(pieceOrder('holiday', 1, 1200, 900));
  });

  test('RW18: the order is saved when the picture starts and kept', () => {
    const state = place(begun(), STOCK, '2026-12-01').state;
    expect(state.current!.order).toEqual(pieceOrder('p01', 1, 1200, 900));
    expect(play(state, game('klondike')).state.current!.order).toBe(state.current!.order);
  });

  const subjectOf = (share: number[]) => share.map((v, i) => [v, i] as const).filter(([v]) => v >= 0.499).map(([, i]) => i);

  test('RW19: every piece once, the subject last, with glimpses 9th and 16th', () => {
    const subject = { x: 0.36, y: 0.34, w: 0.3, h: 0.42 };
    for (let n = 0; n < 50; n++) {
      const order = pieceOrder(`s${n}`, 1, 1200, 900, subject);
      expect([...order].sort((a, b) => a - b)).toEqual(Array.from({ length: 24 }, (_, i) => i));
      const shares = overlaps(subject, { cols: 6, rows: 4 });
      const cells = subjectOf(shares);
      expect(cells.length).toBeGreaterThanOrEqual(4);
      const early = [order[8]!, order[15]!];
      expect(early.every((cell) => cells.includes(cell))).toBe(true);
      const tail = order.slice(-(cells.length - 2));
      expect(tail.every((cell) => cells.includes(cell))).toBe(true);
      // Lowest overlap first.
      expect(tail.map((c) => shares[c]!)).toEqual(tail.map((c) => shares[c]!).sort((a, b) => a - b));
      expect(shares[early[0]!]!).toBeLessThanOrEqual(shares[early[1]!]!);
    }
  });

  test('RW19: with no subject the central box is used; at most 12; at least one', () => {
    const central = subjectOf(overlaps({ x: 0.25, y: 0.15, w: 0.5, h: 0.6 }, { cols: 6, rows: 4 }));
    const order = pieceOrder('n', 1, 1200, 900);
    expect(order.slice(-(central.length - 2)).every((c) => central.includes(c))).toBe(true);
    // A subject filling the picture: only 12 are held back.
    const all = pieceOrder('n', 1, 1200, 900, { x: 0, y: 0, w: 1, h: 1 });
    expect(new Set(all).size).toBe(24);
    // A tiny one: the single best cell comes last, and there are no glimpses.
    const tiny = pieceOrder('n', 1, 1200, 900, { x: 0.01, y: 0.01, w: 0.05, h: 0.05 });
    expect(tiny.at(-1)).toBe(0);
  });
});

describe('the queue', () => {
  const filled = (state: State, list = pictures(3), today = '2026-12-01') => place({ ...state, owed: state.owed + 24 }, stockOf(list), today).state;

  test('RW20: pictures go in manifest order; one that will not load is passed over', () => {
    expect(place(begun(), STOCK, 'd').state.current!.photoId).toBe('p01');
    expect(place(begun(), stockOf(pictures(3), ['p01']), 'd').state.current!.photoId).toBe('p02');
  });

  test('RW20: an empty picture that stops loading is swapped, one with pieces is kept', () => {
    const empty = place(fresh(), STOCK, 'd').state;
    expect(place(empty, stockOf(pictures(12), ['p01']), 'd').state.current!.photoId).toBe('p02');
    const started = place(begun(), STOCK, 'd').state;
    expect(place(started, stockOf(pictures(12), ['p01']), 'd').state.current!.photoId).toBe('p01');
  });

  test('RW20: when the list changes, the current picture finishes first', () => {
    const started = place(begun(), STOCK, 'd').state;
    const family = stockOf(pictures(5, 'family'));
    const same = place(started, family, 'd').state;
    expect([same.current!.photoId, same.current!.count]).toEqual(['p01', 4]);
    expect(place({ ...same, owed: 20 }, family, 'd').state.current!.photoId).toBe('family01');
  });

  test('pictures not yet to be had: pieces wait, and nothing is lost', () => {
    const none = settle(begun(), game('klondike'), rules, { pictures: [], broken: [], listed: null });
    expect(none.award).toMatchObject({ pieces: 13, segments: [] });
    expect([none.state.current, none.state.owed]).toEqual([null, 17]);
    const later = place(none.state, STOCK, 'd');
    expect([later.state.current!.count, later.state.owed]).toEqual([17, 0]);
  });

  test('RW21: overflow goes on, across several pictures at once', () => {
    const { state, segments } = place({ ...begun(), owed: 80 }, STOCK, '2026-12-01');
    expect(segments.map((s) => [s.photoId, s.from, s.to])).toEqual([['p01', 0, 24], ['p02', 0, 24], ['p03', 0, 24], ['p04', 0, 8]]);
    expect(state.unseenCompletions.map((c) => c.photoId)).toEqual(['p01', 'p02', 'p03']);
    expect(state.album.map((e) => e.firstDoneDate)).toEqual(['2026-12-01', '2026-12-01', '2026-12-01']);
    expect(earned(state)).toBe(80);
  });

  test('RW27: when pictures run out the longest finished returns, new shapes, one album entry', () => {
    let state = fresh();
    for (let i = 0; i < 3; i++) state = filled(state);
    expect(state.album.map((e) => e.photoId)).toEqual(['p01', 'p02', 'p03']);
    expect([state.current!.photoId, state.current!.round]).toEqual(['p01', 2]);
    expect(state.current!.order).not.toEqual(pieceOrder('p01', 1, 1200, 900));
    expect(state.repeatNotice).toBe(true);
    state = filled(state, pictures(3), '2027-01-05');
    expect(state.album).toHaveLength(3);
    expect(state.album[0]).toMatchObject({ photoId: 'p01', firstDoneDate: '2026-12-01', round: 2 });
    expect(state.current!.photoId).toBe('p02');
  });

  test('RW27: the repeat line is not claimed when pictures merely fail to load', () => {
    const one = filled(fresh(), pictures(3));
    const offline = place({ ...one, current: null, owed: 1 }, stockOf(pictures(3), ['p02', 'p03']), 'd').state;
    expect(offline.current!.photoId).toBe('p01');
    expect(offline.repeatNotice).toBe(false);
  });

  test('RW27, RW31: new pictures go next, after the current one, and are announced', () => {
    let state = fresh();
    for (let i = 0; i < 3; i++) state = filled(state);
    const more = [...pictures(3), ...pictures(2, 'new')];
    expect(noteList(state, more.map((p) => p.id)).newNotice).toBe(true);
    const next = filled(state, more);
    expect(next.current!.photoId).toBe('new01');
    // The first list ever seen is not news.
    expect(noteList(fresh(), ['a']).newNotice).toBe(false);
  });

  test('RW28: the state holds what the design lists, as plain data', () => {
    const { state } = play(begun(), game('klondike', { ending: 'won' }));
    for (const key of ['version', 'current', 'album', 'paidDeals', 'seenGames', 'wins', 'day', 'welcomePaid', 'lastOpenDate', 'unseenCompletions', 'repeatNoticeShown', 'knownPhotoIds']) {
      expect(state, key).toHaveProperty(key);
    }
    expect(Object.keys(state.current!).sort()).toEqual(['count', 'height', 'order', 'photoId', 'round', 'width']);
    expect(Object.keys(state.day).sort()).toEqual(['bestPaid', 'counted', 'key', 'types', 'varietyPaid']);
    expect(upgrade(JSON.parse(JSON.stringify(state)))).toEqual(state);
    expect(upgrade(undefined)).toBeNull();
    expect(upgrade({ version: 1, welcomePaid: true })).toMatchObject({ album: [], owed: 0, welcomePaid: true });
  });
});

describe('words', () => {
  test('RW29: the home screen says what the design says', () => {
    expect(words.statusLine(0, true)).toBe('Lovely to see you. Your picture is just as you left it.');
    expect(words.statusLine(0, false)).toBe('Finish a game today for 6 extra pieces.');
    for (const n of [1, 3]) expect(words.statusLine(n, false)).toBe('Lovely playing. Come back whenever you like.');
    expect(words.statusLine(4, false)).toBe('You’ve had a good long go today. Games now bring a few pieces each.');
    expect(words.tileLines('klondike', 0, false)).toEqual(['3 pieces, 4 for a win', 'New to you: 4 more']);
    expect(words.tileLines('spider', 3, true)).toEqual(['5 pieces, 7 for a win']);
    expect(words.tileLines('spider', 4, true)).toEqual(['3 pieces']);
    expect(words.tileLines('pyramid', 9, true)).toEqual(['1 piece']);
    expect(words.countText(10)).toBe('10 of 24 pieces');
  });

  test('RW30: the lines, in the design’s order', () => {
    const state = play(begun(), ...[1, 2, 3].map((d) => game('freecell', { ending: 'won', measures: { moves: 100 }, endedAt: noon(d) }))).state;
    const award = play(state, game('klondike', { endedAt: noon(8) }), game('freecell', { ending: 'won', measures: { moves: 90 }, endedAt: noon(8) })).last;
    expect(words.awardLines(award).map((l) => l.text)).toEqual(['Finishing the game: +4', 'Winning: +1', 'A change of game: +2', 'Your best yet: +3']);
    const first = play(begun(), game('euchre', { ending: 'won' })).last;
    expect(words.awardLines(first).map((l) => l.text)).toEqual(['Finishing the game: +5', 'Winning: +2', 'First game today: +6', 'New to you: +4']);
    expect(words.awardLines(play(begun(), game('spider', { ending: 'early' })).last)[0]!.text).toBe('Time spent playing: +4');
    expect([words.totalText(1), words.totalText(12)]).toEqual(['1 new piece', '12 new pieces']);
    expect(words.WORDS.replayed).toBe('You’ve had the pieces for this deal already. Enjoy playing it again.');
  });

  test('RW31: pictures and album', () => {
    expect(words.WORDS).toMatchObject({
      complete: 'Your picture is complete. It’s in your album.',
      seeAlbum: 'See my album',
      carryOn: 'Carry on',
      waiting: 'A new picture is waiting.',
      albumTitle: 'My album',
      noneFinished: 'Your finished pictures will live here.',
      repeat: 'You’ve uncovered every picture. Here is an old favourite to enjoy again.',
      newPictures: 'There are new pictures to uncover.',
    });
    expect(words.overflowText(7)).toBe('7 pieces have made a start on your next picture.');
    expect(words.stillToFinish(3)).toBe('Still to finish: 3 of 24 pieces');
    expect(words.finishedOn('2026-12-05')).toBe('Finished 05/12/2026');
  });

  test('RW32: the text word for word, with Video Poker named where it differs', () => {
    expect(words.HOW_PIECES_WORK.join(' ').replaceAll('’', "'")).toBe(
      'Finishing a game uncovers pieces of your picture. Longer games give more, and winning adds a little extra. ' +
        'Your first game each day brings 6 extra pieces. Trying each game for the first time brings 4, playing two different games in a day brings 2, and beating your best brings 3 (not in Video Poker). ' +
        'After four games in a day, each game still adds 1 to 3 pieces. ' +
        'If you stop a solitaire, Sudoku or Video Poker early, you get 1 piece for every two and a half minutes you played. A new game of Cribbage, Euchre, Yacht or Four Rows left unfinished brings none. ' +
        'Your pieces are yours to keep. Play whenever you like.',
    );
  });
});

test('the rules engine is pure', () => {
  for (const name of readdirSync('src/rewards/engine')) {
    const source = readFileSync(`src/rewards/engine/${name}`, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    expect(source, name).not.toMatch(/Math\.random|new Date|Date\.now|document\.|window\.|localStorage|indexedDB|setTimeout|performance\.|crypto|fetch\(/);
    for (const [, target] of source.matchAll(/from\s+'([^']+)'/g)) expect(target, name).toMatch(/^(\.\/|\.\.\/\.\.\/engine\/)/);
  }
});
