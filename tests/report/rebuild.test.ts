// A report made in the middle of a game, read back with the developer tool.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { GAMES } from '../../src/games/registry';
import { readBackup } from '../../src/history/backup';
import { fullText, LINK_LIMIT, mailLink } from '../../src/report/compose';
// @ts-expect-error: a plain script, with no types of its own.
import { backupOf, readReport } from '../../tools/report/read.mjs';
import { cribbageGame, emailFor, euchreGame, randomSolitaire, sceneOf } from './helpers';
import type { Played } from './helpers';

const midGame: [string, () => Played][] = [
  ['klondike', () => randomSolitaire('klondike', { draw: '3' }, 60)],
  ['spider', () => randomSolitaire('spider', { suits: '2' }, 60)],
  ['freecell', () => randomSolitaire('freecell', {}, 60)],
  ['pyramid', () => randomSolitaire('pyramid', { redeals: 'unlimited' }, 40)],
  ['cribbage', () => cribbageGame(11, 47)],
  ['euchre', () => euchreGame(5, 63)],
];

describe('a report made mid-game rebuilds the position', () => {
  test.each(midGame)('%s', { timeout: 120_000 }, async (id, make) => {
    const game = make();
    expect(game.moves.length).toBeGreaterThanOrEqual(30);
    const { fitted } = await emailFor(sceneOf(game));
    expect(fitted.whole).toBe(true);
    expect(mailLink(fitted.email).length).toBeLessThanOrEqual(LINK_LIMIT);
    const report = await readReport(fitted.email.body);
    expect(report.game.moves).toEqual(game.moves);
    expect(report.game.rebuilt).toBe(true);
    expect(report.game.state).toEqual(game.state);
    expect(report.game.address).toContain(`#/play/${id}?seed=${game.seed}`);

    const reading = readBackup(JSON.stringify(await backupOf(report)));
    expect(reading.ok).toBe(true);
    if (reading.ok) expect(reading.backup.stores.saves![0]![1]).toMatchObject({ gameId: id, moves: game.moves, state: game.state });
  });
});

const long: [string, () => Played][] = [
  ['klondike, 500 moves', () => randomSolitaire('klondike', { draw: '1' }, 500)],
  ['spider, 500 moves', () => randomSolitaire('spider', { suits: '4' }, 500)],
  ['freecell, 500 moves', () => randomSolitaire('freecell', {}, 500)],
  ['pyramid, 500 moves', () => randomSolitaire('pyramid', { redeals: 'unlimited' }, 500)],
  ['a complete Cribbage game', () => cribbageGame(3)],
  ['a complete Euchre game', () => euchreGame(8)],
];

describe(`long games stay within ${LINK_LIMIT} characters, or ask for the file`, () => {
  test.each(long)('%s', { timeout: 120_000 }, async (name, make) => {
    const game = make();
    const { fitted, prepared } = await emailFor(sceneOf(game), 'Stuck. '.repeat(140));
    const length = mailLink(fitted.email).length;
    console.log(`${name}: ${game.moves.length} moves, link ${length} characters, ${fitted.whole ? `level ${fitted.level}` : 'file needed'}`);
    expect(length).toBeLessThanOrEqual(LINK_LIMIT);
    // Either way the file holds the whole game.
    const usual = (await emailFor(sceneOf(game))).fitted;
    console.log(`${name}, a few words typed: link ${mailLink(usual.email).length}, ${usual.whole ? `level ${usual.level}` : 'file needed'}`);
    expect(mailLink(usual.email).length).toBeLessThanOrEqual(LINK_LIMIT);
    const fromFile = await readReport(fullText(prepared, GAMES, 'x'));
    expect(fromFile.game.moves).toEqual(game.moves);
    expect(fromFile.game.exact).toBe(true);
    if (fitted.whole) expect((await readReport(fitted.email.body)).game.exact).toBe(true);
    else expect(fitted.email.body).toContain('Send as a file');
  });
});

test('the tool runs from the command line, from a mail that was quoted and wrapped', { timeout: 120_000 }, async () => {
  const game = cribbageGame(11, 30);
  const { fitted } = await emailFor(sceneOf(game));
  const quoted = fitted.email.body.replace(/\r\n/g, '\n').replace(/(.{70})/g, '$1\n').split('\n').map((line) => `> ${line}`).join('\n')
    // The markers are short enough never to be broken.
    .replace(/> --- (game code|end of code) ---/g, '> --- $1 ---');
  const folder = mkdtempSync(path.join(tmpdir(), 'gd-report-'));
  try {
    const file = path.join(folder, 'mail.txt');
    const backup = path.join(folder, 'position.json');
    writeFileSync(file, quoted);
    const out = execFileSync(process.execPath, ['tools/report/read.mjs', file, '--backup', backup], { encoding: 'utf8' });
    expect(out).toContain('Cribbage');
    expect(out).toContain('exactly as reported');
    expect(out).toContain('https://www.wombatgamefactory.com/games-drawer/#/play/cribbage?seed=11&level=medium');
    expect(readBackup(readFileSync(backup, 'utf8')).ok).toBe(true);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
