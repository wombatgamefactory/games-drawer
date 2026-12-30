// The whole round trip on the built site: the tool's output is unlocked and shown, shown again with the
// site switched off, and more photos published afterwards arrive without the code.
import { readFile } from 'node:fs/promises';
import { readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { formatCode } from '../../src/photos/code';
import { prepareWithPython } from '../../tools/photos/pack.mjs';
import { putGuideAway } from '../helpers/app';
import { CAPTION, everythingKept, holdsCode, makePhotos, openSettings, watch } from './browser';
import { drawPictures, hasPillow, opened, run } from './helpers';

const TYPES: Record<string, string> = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.webmanifest': 'application/manifest+json',
};

/** What reached the app's own error handlers, which is where a bug report would pick it up. */
const unhandled = (page: Page) => page.evaluate(() => (window as unknown as { unhandled: string[] }).unhandled);

/** The built site, with photos/ taken from `photos`. */
async function serve(photos: string, port = 0): Promise<{ url: string; port: number; stop(): Promise<void> }> {
  const site = path.resolve(`test-output/${process.env.GD_PORT ?? '4310'}/site`);
  const server: Server = createServer((request, response) => {
    void (async () => {
      const file = new URL(request.url!, 'http://localhost').pathname.replace(/^\/games-drawer\//, '') || 'index.html';
      try {
        const body = await readFile(file.startsWith('photos/') ? path.join(photos, path.basename(file)) : path.join(site, path.normalize(file)));
        response.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'max-age=600' });
        response.end(body);
      } catch {
        response.writeHead(404).end('Not found');
      }
    })();
  });
  await new Promise<void>((resolve) => server.listen(port, 'localhost', resolve));
  const used = (server.address() as AddressInfo).port;
  return {
    url: `http://localhost:${used}/games-drawer/`,
    port: used,
    stop: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}

/** A rewards state with one family picture part-way and the rest finished, so that all are on show. */
async function showInAlbum(page: Page, photos: { id: string; width: number; height: number }[]): Promise<void> {
  const [current, ...finished] = photos;
  const state = {
    version: 1,
    welcomePaid: true,
    lastOpenDate: new Date().toISOString().slice(0, 10),
    knownPhotoIds: photos.map((p) => p.id),
    current: { photoId: current!.id, round: 1, order: Array.from({ length: 24 }, (_, i) => i), count: 14, width: current!.width, height: current!.height },
    album: finished.map((p, i) => ({ photoId: p.id, firstDoneDate: '2026-12-20', round: 1, firstSeq: i + 1, lastSeq: i + 1 })),
    seq: finished.length,
  };
  await page.evaluate(
    (value) =>
      new Promise((resolve) => {
        const open = indexedDB.open('games-drawer');
        open.onsuccess = () => {
          const tx = open.result.transaction('rewards', 'readwrite');
          tx.objectStore('rewards').put(value, 'state');
          tx.oncomplete = () => {
            open.result.close();
            resolve(null);
          };
        };
      }),
    state,
  );
}

/** The family pictures really on screen: decrypted, decoded and of the right size. */
async function expectAlbum(page: Page, url: string, photos: { id: string; width: number; height: number }[]): Promise<void> {
  await page.goto(`${url}#/album`);
  await putGuideAway(page);
  for (const photo of photos.slice(1)) {
    const image = page.locator(`[data-photo="${photo.id}"] img`);
    await image.scrollIntoViewIfNeeded();
    await expect(image).toHaveAttribute('src', /^blob:/);
    await expect.poll(() => image.evaluate((img: HTMLImageElement) => [img.naturalWidth, img.naturalHeight])).toEqual([photo.width, photo.height]);
  }
  const jigsaw = page.locator('.rewards-album-item.is-current image');
  await expect(jigsaw).toHaveAttribute('href', /^blob:/);
}

test('unlocked and shown, shown again with the site gone, and new photos arrive by themselves', async ({ page, context }) => {
  test.skip(!hasPillow(), 'needs Python with Pillow to make real pictures');
  const work = await makePhotos(true);
  let site = await serve(work.out);
  await context.addInitScript(() => {
    const seen: string[] = [];
    Object.assign(window, { unhandled: seen });
    window.addEventListener('error', (event) => seen.push(String(event.message)));
    window.addEventListener('unhandledrejection', (event) => seen.push(String(event.reason)));
  });
  try {
    const first = watch(page);
    await page.goto(`${site.url}#${formatCode(work.code)}`);
    await expect(page.locator('.toast.is-shown')).toContainText('Family photos are on');
    expect(new URL(page.url()).hash).toBe('');
    await putGuideAway(page);
    await openSettings(page, site.url);
    const { pack } = await opened(work);
    await expect(page.locator('.photos-progress')).toContainText(`All ${pack.photos.length} are saved here`);
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
      if (!navigator.serviceWorker.controller) await new Promise((resolve) => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }));
    });
    await showInAlbum(page, pack.photos);
    await page.reload();
    await expectAlbum(page, site.url, pack.photos);
    for (const line of first.printed.filter((l) => !l.startsWith('http'))) expect(holdsCode(line, work.code)).toBe(false);
    expect(first.crashes).toEqual([]);

    // Closed, and the site switched off.
    await page.close();
    await site.stop();
    const offline = await context.newPage();
    const second = watch(offline);
    await expectAlbum(offline, site.url, pack.photos);
    expect(await offline.evaluate(() => fetch('photos/index.json', { cache: 'no-store' }).then(() => 'reached', () => 'gone'))).toBe('gone');
    await offline.locator(`[data-photo="${pack.photos[1]!.id}"]`).tap();
    if (pack.photos[1]!.caption) await expect(offline.locator('.rewards-caption')).toHaveText(pack.photos[1]!.caption);
    await expect(offline.locator('.rewards-viewer-stage img')).toHaveAttribute('src', /^blob:/);
    expect(await unhandled(offline)).toEqual([]);
    await offline.close();

    // More are published. The next visit fetches them, with no code asked for.
    drawPictures(work.input, '--extra');
    expect((await run(work, { prepare: prepareWithPython })).added).toHaveLength(2);
    const after = (await opened(work)).pack.photos;
    expect(after.slice(0, pack.photos.length)).toEqual(pack.photos);
    site = await serve(work.out, site.port);
    const later = await context.newPage();
    const third = watch(later);
    await openSettings(later, site.url);
    await expect(later.locator('.photos-progress')).toContainText(`All ${after.length} are saved here`);
    await expectAlbum(later, site.url, pack.photos);
    const kept = await everythingKept(later);
    expect(holdsCode(kept, work.code)).toBe(false);
    for (const text of [CAPTION, 'Zürich', 'Brighton']) expect(kept).not.toContain(text);
    for (const line of [...second.printed, ...third.printed]) expect(holdsCode(line, work.code)).toBe(false);
    // With the site off, WebKit notes each request that fails. The app catches them all.
    expect(second.crashes.filter((line) => !/Load failed|photos\/index\.json/.test(line))).toEqual([]);
    expect(third.crashes).toEqual([]);
    expect(await unhandled(later)).toEqual([]);
    expect(readFileSync(path.join(work.out, 'index.json'), 'utf8')).not.toContain('Brighton');
  } finally {
    await site.stop().catch(() => undefined);
    rmSync(work.root, { recursive: true, force: true });
  }
});
