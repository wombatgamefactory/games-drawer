// Reads the game code in a bug report: prints the summary, plays the moves through the real engine and
// gives the address of the deal. Developer tool, not part of the app.
//
//   node tools/report/read.mjs report.txt            a saved email or report file
//   node tools/report/read.mjs < report.txt          or paste it in, then Ctrl+Z, Enter (Windows)
//   node tools/report/read.mjs report.txt --state    also print the whole position as JSON
//   node tools/report/read.mjs report.txt --backup position.json
//        writes a backup file holding the game at that very position: on a test browser (it replaces
//        everything there), use Settings, "Bring back a copy", then open the game.
//
// Games are found by name: src/games/<id>/engine/<id>.ts exporting <id>Engine, and its manifest.
import { writeFileSync, readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runnerImport } from 'vite';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SITE = 'https://www.wombatgamefactory.com/games-drawer/';

const load = async (file) => (await runnerImport(path.join(root, file), { configFile: false, root, logLevel: 'error' })).module;

export async function readReport(text) {
  const { decodeReport, movesOf, hashState } = await load('src/report/code.ts');
  const { summary } = await load('src/report/compose.ts');
  const payload = await decodeReport(text);
  const { game } = payload;
  if (!game) return { payload, lines: summary(payload, []), game: null };

  if (!/^[a-z0-9-]+$/.test(game.id) || !existsSync(path.join(root, `src/games/${game.id}`))) throw new Error(`There is no game called "${game.id}" here.`);
  const { manifest } = await load(`src/games/${game.id}/manifest.ts`);
  const engine = (await load(`src/games/${game.id}/engine/${game.id}.ts`))[`${game.id}Engine`];
  const { replay } = await load('src/engine/engine.ts');
  const moves = movesOf(game);
  const notes = [];
  if (engine.version !== game.ev) notes.push(`The report was made with engine version ${game.ev}; this code has version ${engine.version}.`);
  let state = null;
  try {
    state = replay(engine, game.seed, game.options, moves).at(-1);
  } catch (error) {
    notes.push(`The moves can't be replayed: ${error.message}`);
  }
  const rebuilt = state !== null && hashState(state) === game.hash;
  if (!rebuilt && game.state !== undefined) {
    state = game.state;
    notes.push('Using the position sent in the report rather than the one the moves lead to.');
  }
  const exact = state !== null && hashState(state) === game.hash;
  const query = new URLSearchParams({ seed: String(game.seed), ...game.options });
  return {
    payload,
    lines: summary(payload, [manifest]),
    game: { manifest, engine, moves, state, rebuilt, exact, notes, address: `${SITE}#/play/${game.id}?${query}` },
  };
}

/** A backup file with this one game in progress, so that the position can be opened in the app. */
export async function backupOf({ payload, game }) {
  const { checksum, FORMAT } = await load('src/history/backup.ts');
  const { id, options, seed, ev } = payload.game;
  const save = {
    schema: 1, runId: `report-${payload.at}`, gameId: id, seed, options, settingKey: game.manifest.settingKey(options), knownWinnable: false,
    engineVersion: ev, moves: game.moves, state: game.state, extra: { touched: true }, startedAt: payload.at, updatedAt: payload.at, activeMs: 0, playMs: 0,
  };
  const stores = {
    saves: [[id, save]], results: [], deals: [], rewards: [], history: [],
    settings: [['app', payload.settings ?? {}], ['flags', { 'welcome-seen': true, 'home-screen-guide-seen': true }]],
  };
  return { app: 'games-drawer', kind: 'backup', format: FORMAT, appVersion: payload.app, madeAt: payload.at, utcOffsetMinutes: payload.off, check: checksum(JSON.stringify(stores)), stores };
}

function position(game) {
  const { engine, state } = game;
  if (typeof engine.piles === 'function') {
    return engine.piles(state).filter((pile) => pile.cards.length > 0).map((pile) => `  ${pile.id.padEnd(8)} ${pile.cards.map((c) => (c.faceUp ? c.id : `(${c.id})`)).join(' ')}`);
  }
  return Object.entries(state).map(([key, value]) => `  ${key.padEnd(10)} ${JSON.stringify(value)}`.slice(0, 220));
}

async function main() {
  const args = process.argv.slice(2);
  const wantsState = args.includes('--state');
  const at = args.indexOf('--backup');
  const backupFile = at >= 0 ? args[at + 1] : null;
  const file = args.find((arg, i) => !arg.startsWith('--') && !(at >= 0 && i === at + 1));
  let text;
  if (file) text = readFileSync(file, 'utf8');
  else {
    process.stdin.setEncoding('utf8');
    text = '';
    for await (const chunk of process.stdin) text += chunk;
  }

  const report = await readReport(text);
  const { payload, game } = report;
  console.log(report.lines.join('\n'));
  for (const [ago, where, message] of payload.errors ?? []) console.log(`  error ${ago}s before, ${where}: ${message}`);
  for (const [ago, what] of payload.events ?? []) console.log(`  ${ago}s before: ${what}`);
  if (payload.settings) console.log(`Settings: ${JSON.stringify(payload.settings)}`);
  if (payload.device) console.log(`Device: ${JSON.stringify(payload.device)}`);
  if (payload.failed) console.log(`Could not be gathered: ${payload.failed.join(', ')}`);
  if (!game) return;

  console.log(`\nSeed ${payload.game.seed}, options ${JSON.stringify(payload.game.options)}`);
  console.log(`Moves (${game.moves.length}): ${game.moves.join(' ')}`);
  for (const note of game.notes) console.log(`NOTE: ${note}`);
  if (game.state !== null) {
    console.log(`\nPosition (${game.exact ? 'exactly as reported' : 'NOT the same as reported'}):`);
    console.log(position(game).join('\n'));
    if (wantsState) console.log(JSON.stringify(game.state));
  }
  console.log(`\nThe deal: ${game.address}`);
  console.log('(Opens at the start of the deal, if that game has none in progress. Use --backup for the position itself.)');
  if (backupFile && game.state !== null) {
    writeFileSync(backupFile, JSON.stringify(await backupOf(report)), { flag: 'wx' });
    console.log(`Backup of the position written to ${backupFile}`);
  }
  if (!game.exact) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    // Unpacking a damaged code can fail without a word of its own.
    console.error(error.message || 'The game code is damaged or incomplete, so it can’t be unpacked. Ask for the report again, or for the file.');
    process.exitCode = 1;
  });
}
