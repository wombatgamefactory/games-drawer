// What goes into a report and what never does.
import { describe, expect, test, vi } from 'vitest';
import { createRng } from '../../src/engine/rng';
import { GAMES } from '../../src/games/registry';
import { makeBackup } from '../../src/history/backup';
import { formatCode, makeCode } from '../../src/photos/code';
import { decodeReport } from '../../src/report/code';
import { fit, fullText, LINK_LIMIT, mailLink, prepare } from '../../src/report/compose';
import { createLog, LEAVING_PATIENCE_MS } from '../../src/report/log';
import { scrub } from '../../src/report/privacy';
import { takeSnapshot } from '../../src/report/snapshot';
import { ENGINES, emailFor, euchreGame, fakePlatform, sceneOf, settings } from './helpers';

const CODE = makeCode((n) => Math.floor(n / 3));
const CAPTION = 'Marmalade on the jetty at Ballina';
const KEY = 'q7Zk9PmX2vLw8RtY4nBc6HdJ1sFg3AeU5oIqWxCz0Kk=';

const sources = (platform = fakePlatform(), log = createLog(platform)) => ({ platform, settings, log, engineFor: async (id: string) => ENGINES[id]! });

describe('nothing private leaves the device', () => {
  test('a planted family code, caption and key are in no report and no backup, even when errors quote them', async () => {
    const platform = fakePlatform();
    await platform.storage.put('photos', 'key', { code: CODE, key: KEY });
    await platform.storage.put('photos', 'index', { photos: [{ id: 'p1', caption: CAPTION }] });
    await platform.storage.put('rewards', 'state', { version: 1, album: [{ photoId: 'p1' }], current: null });
    const log = createLog(platform);
    log.error(new Error(`could not open https://example.test/games-drawer/#${formatCode(CODE)}`), 'window');
    log.error(new Error(`bad code: ${CODE}`), 'photos');
    log.error(`family=${formatCode(CODE).toLowerCase()} rejected, ${formatCode(CODE).replaceAll('-', ' ')} too`, 'promise');
    log.error(new Error(`decrypt failed with ${KEY}`), 'photos');
    log.note(`typed ${CODE.toLowerCase()}`);
    const payload = await takeSnapshot(sources(platform, log), sceneOf(euchreGame(5, 20)));
    const prepared = await prepare(payload);
    const everything = [
      JSON.stringify(await Promise.all(prepared.codes.map((c) => decodeReport(c.code)))),
      fit(prepared, GAMES, 'help').email.body,
      fullText(prepared, GAMES, 'help'),
      JSON.stringify(await platform.storage.entries('report')),
      JSON.stringify(await makeBackup(platform.storage, { appVersion: '1', now: 0, utcOffsetMinutes: 0 })),
    ].join('\n');
    const flat = everything.toUpperCase().replace(/[^A-Z0-9]/g, '');
    expect(flat).not.toContain(CODE);
    expect(everything).not.toContain(CAPTION);
    expect(everything).not.toContain(KEY.slice(0, 20));
  });

  test('ordinary error messages survive scrubbing', () => {
    for (const message of [
      'TypeError: cannot read properties of undefined',
      'InvalidStateError: The database connection is closing.',
      'TransactionInactiveError: Attempt to get a range from a finished transaction',
      'Move 12 (c2>c5:3) was refused: that card has no home',
    ]) {
      expect(scrub(message)).toBe(message);
    }
  });
});

describe('errors', () => {
  test('captured errors appear in the report', async () => {
    const platform = fakePlatform();
    const log = createLog(platform);
    const missing = new RangeError('the pile is missing');
    log.error(missing, 'window');
    log.error(missing, 'window');
    const payload = await takeSnapshot(sources(platform, log), { screen: 'home', game: null });
    expect(payload.errors).toHaveLength(1);
    expect(payload.errors![0]![2]).toContain('RangeError: the pile is missing');
    expect(payload.errors![0]![2]).toContain('(2 times)');
  });

  test('they are kept for next time', async () => {
    const platform = fakePlatform();
    const first = createLog(platform);
    await first.load();
    first.error(new Error('before closing'), 'saving');
    const second = createLog(platform);
    await second.load();
    expect(second.errors.map((e) => e.message)).toEqual([expect.stringContaining('before closing')]);
  });

  test('errors raised while the page is being left are ignored, whichever comes first', () => {
    vi.useFakeTimers();
    try {
      const interrupted = new TypeError('Importing a module script failed.');
      const log = createLog(fakePlatform());
      log.error(interrupted, 'loading klondike');
      log.leaving();
      log.error(interrupted, 'promise');
      vi.advanceTimersByTime(LEAVING_PATIENCE_MS * 2);
      expect(log.errors).toHaveLength(0);
      log.staying();
      // The same failure with the page staying put is real.
      log.error(interrupted, 'loading klondike');
      expect(log.errors).toHaveLength(0);
      vi.advanceTimersByTime(LEAVING_PATIENCE_MS * 2);
      expect(log.errors).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  test('capturing never throws', () => {
    const log = createLog(fakePlatform({ now: () => { throw new Error('no clock'); } }));
    expect(() => log.error(Object.create(null), 'x')).not.toThrow();
    expect(() => log.note('y')).not.toThrow();
  });
});

describe('a failing part does not stop the rest', () => {
  test('the device facts, settings and engine all fail', async () => {
    const platform = fakePlatform({ describeDevice: () => { throw new Error('no'); } });
    const game = euchreGame(5, 25);
    const payload = await takeSnapshot(
      {
        platform,
        settings: { get: () => { throw new Error('no'); }, onChange: () => () => undefined },
        log: createLog(platform),
        engineFor: async () => { throw new Error('not loaded'); },
      },
      sceneOf(game),
    );
    expect(payload.failed).toEqual(['settings', 'device']);
    expect(payload.game!.seed).toBe(5);
    // With no engine to check against, the position itself goes.
    expect(payload.game).toMatchObject({ drift: true, state: game.state });
    expect(fit(await prepare(payload), GAMES, '').whole).toBe(true);
  });

  test('the game is not changed', async () => {
    const scene = sceneOf(euchreGame(5, 25));
    const before = JSON.stringify(scene);
    await emailFor(scene);
    expect(JSON.stringify(scene)).toBe(before);
  });
});

describe('fitting the email', () => {
  test('drops the oldest details first and never the game', async () => {
    const platform = fakePlatform();
    const log = createLog(platform);
    const noise = createRng(1);
    const word = () => Array.from({ length: 2 + noise.int(8) }, () => noise.pick([...'abcdefghijklmnoprstuvwy'])).join('');
    const words = (count: number) => Array.from({ length: count }, word).join(' ');
    for (let i = 0; i < 30; i++) log.note(words(12));
    for (let i = 0; i < 12; i++) log.error(new Error(`trouble ${i}: ${words(40)}`), 'window');
    const game = euchreGame(5, 120);
    const prepared = await prepare(await takeSnapshot(sources(platform, log), sceneOf(game)));
    const fitted = fit(prepared, GAMES, 'Something odd');
    expect(fitted.level).toBeGreaterThan(0);
    expect(mailLink(fitted.email).length).toBeLessThanOrEqual(LINK_LIMIT);
    const read = await decodeReport(fitted.email.body);
    expect(read.game!.moves).toEqual(prepared.codes[0]!.payload.game!.moves);
    if (read.errors) expect(read.errors.at(-1)![2]).toContain('trouble 11');
  });

  test('when the game cannot fit, it says so', async () => {
    const { prepared } = await emailFor(sceneOf(euchreGame(5)));
    const fitted = fit(prepared, GAMES, 'Long', 700);
    expect(fitted.whole).toBe(false);
    expect(fitted.email.body).toContain('too long to fit');
    expect(fitted.email.body).toContain('deal 5,');
    expect(mailLink(fitted.email).length).toBeLessThanOrEqual(700);
  });

  test('pictures, emoji and line breaks in what was typed are safe', async () => {
    const { prepared } = await emailFor(sceneOf(euchreGame(5, 25)));
    const fitted = fit(prepared, GAMES, `${'🙂'.repeat(600)}\nsecond line \ud800`);
    expect(mailLink(fitted.email).length).toBeLessThanOrEqual(LINK_LIMIT);
    expect(fitted.whole).toBe(true);
  });

  test('a report with no game', async () => {
    const platform = fakePlatform();
    const prepared = await prepare(await takeSnapshot(sources(platform), { screen: 'settings', game: null }));
    expect(fit(prepared, GAMES, '').email.body).toContain('No game open (on the settings screen)');
  });
});
