// Browser tests, on WebKit (the engine every iPad browser uses). See scripts/run.mjs for the commands.
//   GD_PORT    server port, default 4310. Each person or worker uses their own.
//   GD_TARGET  `dev` (default): the development server; `built`: a fresh production build.
//   GD_ALL=1   with GD_TARGET=built: run every test against the production build, not only the built ones.
// Files named *.built.spec.ts need the production build and are skipped for `dev`;
// files named *.dev.spec.ts use development-only pages and are skipped for `built`.
import { defineConfig } from '@playwright/test';

const port = process.env.GD_PORT ?? '4310';
const built = process.env.GD_TARGET === 'built';
const out = `test-output/${port}`;
const site = `${out}/site`;

const ipad = { browserName: 'webkit' as const, hasTouch: true, deviceScaleFactor: 2 };

export default defineConfig({
  testDir: 'tests',
  testMatch: built && !process.env.GD_ALL ? '**/*.built.spec.ts' : '**/*.spec.ts',
  testIgnore: built ? ['**/*.dev.spec.ts'] : ['**/*.built.spec.ts'],
  outputDir: `${out}/results`,
  workers: 4,
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  // Generous, because the machine is often busy with other work. A healthy run takes a fraction of this.
  timeout: 180_000,
  expect: { timeout: 20_000 },
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${port}/games-drawer/`,
    trace: 'retain-on-failure',
    locale: 'en-GB',
    timezoneId: 'Europe/London',
  },
  projects: [
    { name: 'landscape', use: { ...ipad, viewport: { width: 1180, height: 820 } } },
    { name: 'portrait', use: { ...ipad, viewport: { width: 820, height: 1180 } } },
  ],
  webServer: {
    command: built
      ? `node node_modules/vite/bin/vite.js build && node node_modules/vite/bin/vite.js preview --port ${port} --strictPort --outDir ${site}`
      : `node node_modules/vite/bin/vite.js --port ${port} --strictPort`,
    env: { GD_PORT: port, GD_UNDER_TEST: '1', ...(built ? { GD_OUT_DIR: site } : {}) },
    url: `http://localhost:${port}/games-drawer/`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
