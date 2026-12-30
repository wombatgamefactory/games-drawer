// One entry point for every job, so each has one short command:
//   node scripts/run.mjs <dev|typecheck|unit|build|preview|browser|built|check> [more arguments]
//
// GD_PORT (default 4310) picks the server port. Everything a run writes goes to
// test-output/<port>/, so two people using different ports never disturb each other.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { keepOutOfSync } from './keep-out-of-sync.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [job = 'help', ...rest] = process.argv.slice(2);
const port = process.env.GD_PORT ?? '4310';

const tool = (relative) => path.join(root, 'node_modules', relative);
const vite = tool('vite/bin/vite.js');
const vitest = tool('vitest/vitest.mjs');
const tsc = tool('typescript/bin/tsc');
const playwright = tool('@playwright/test/cli.js');

function run(script, args, env = {}) {
  const result = spawnSync(process.execPath, [script, ...args], {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, GD_PORT: port, ...env },
  });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

const jobs = {
  dev: () => run(vite, ['--port', port, '--strictPort', ...rest]),
  preview: () => run(vite, ['preview', '--port', port, '--strictPort', ...rest]),
  build: () => run(vite, ['build', ...rest]),
  unit: () => run(vitest, ['run', ...rest]),
  browser: () => run(playwright, ['test', ...rest], { GD_TARGET: 'dev' }),
  built: () => run(playwright, ['test', ...rest], { GD_TARGET: 'built' }),
  typecheck: () => {
    for (const config of ['tsconfig.json', 'tsconfig.engine.json', 'tsconfig.sw.json', 'tsconfig.tests.json']) {
      run(tsc, ['-p', config]);
    }
  },
  check: () => {
    jobs.typecheck();
    jobs.unit();
    jobs.browser();
    jobs.built();
    jobs.build();
  },
};

keepOutOfSync();
if (!jobs[job]) {
  console.log(`Usage: node scripts/run.mjs <${Object.keys(jobs).join('|')}> [arguments]`);
  process.exit(1);
}
jobs[job]();
