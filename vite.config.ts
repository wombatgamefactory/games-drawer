import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build as bundle, defineConfig, type Plugin } from 'vite';

const root = path.dirname(fileURLToPath(import.meta.url));
const { version } = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')) as { version: string };
const port = process.env.GD_PORT ?? '4310';
/** Set by playwright.config.ts: no reloads when someone else edits a file half-way through a test. */
const underTest = process.env.GD_UNDER_TEST === '1';

const stamp = new Date().toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-');

/** Files in public/ that aren't stored for offline use at the first visit. */
const NOT_PRECACHED = [/^photos\//, /^\.nojekyll$/, /\.map$/, /^sw\.js$/];

function walk(folder: string, base = folder): string[] {
  return readdirSync(folder).flatMap((name) => {
    const full = path.join(folder, name);
    return statSync(full).isDirectory() ? walk(full, base) : [path.relative(base, full).replaceAll('\\', '/')];
  });
}

/** Builds src/sw/service-worker.ts into sw.js once every other file is written. */
function serviceWorker(): Plugin {
  let outDir = '';
  return {
    name: 'games-drawer-service-worker',
    apply: 'build',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    closeBundle: {
      sequential: true,
      async handler() {
        if (!existsSync(path.join(outDir, 'index.html'))) return;
        const files = walk(outDir)
          .filter((file) => !NOT_PRECACHED.some((pattern) => pattern.test(file)))
          .sort();
        const hash = createHash('sha256');
        for (const file of files) hash.update(file).update(readFileSync(path.join(outDir, file)));
        await bundle({
          configFile: false,
          root,
          logLevel: 'warn',
          publicDir: false,
          define: {
            __PRECACHE__: JSON.stringify(files),
            __CACHE_VERSION__: JSON.stringify(`${version}-${hash.digest('hex').slice(0, 10)}`),
          },
          build: {
            outDir,
            emptyOutDir: false,
            target: 'safari17',
            lib: { entry: path.join(root, 'src/sw/service-worker.ts'), formats: ['iife'], name: 'sw', fileName: () => 'sw.js' },
          },
        });
      },
    },
  };
}

/** The built page may load nothing from any other site. Left out in development, where Vite needs more. */
function contentPolicy(): Plugin {
  const policy = [
    "default-src 'self'",
    "img-src 'self' data: blob:",
    "style-src 'self' 'unsafe-inline'",
    "connect-src 'self' blob:",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'none'",
  ].join('; ');
  return {
    name: 'games-drawer-content-policy',
    apply: 'build',
    transformIndexHtml: () => [
      { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: policy }, injectTo: 'head-prepend' },
    ],
  };
}

export default defineConfig({
  base: '/games-drawer/',
  root,
  cacheDir: path.join(root, 'node_modules', `.vite-${port}`),
  define: {
    __APP_VERSION__: JSON.stringify(version),
    __APP_BUILD__: JSON.stringify(stamp),
  },
  build: {
    target: 'safari17',
    outDir: process.env.GD_OUT_DIR ?? 'dist',
    emptyOutDir: true,
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 700,
  },
  server: underTest ? { hmr: false, watch: null } : {},
  plugins: [contentPolicy(), serviceWorker()],
});
