// Browser help for the photo tests: a pack made by the real tool, served in place of public/photos.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect } from '@playwright/test';
import type { BrowserContext, Page } from '@playwright/test';
import { formatCode, normaliseCode } from '../../src/photos/code';
import { prepareWithPython } from '../../tools/photos/pack.mjs';
import { addFile, drawPictures, familyCode, hasPillow, run, shapeOnly, workspace } from './helpers';
import type { Workspace } from './helpers';

export const CAPTION = 'Kites over the pier at Brighton — what a day!';

/** Three or four photos, published. Real pictures where Python can make them. */
export async function makePhotos(real = hasPillow()): Promise<Workspace & { code: string }> {
  const work = workspace();
  if (real) {
    drawPictures(work.input);
    await run(work, { prepare: prepareWithPython });
  } else {
    for (const name of ['a.jpg', 'b.jpg', 'c.jpg']) addFile(work, name);
    writeFileSync(path.join(work.input, 'captions.txt'), `a.jpg | ${CAPTION}\n`);
    await run(work, { prepare: shapeOnly });
  }
  return { ...work, code: familyCode(work) };
}

/** Serve `work`'s pack. `alter` may change what is sent; return null to cut the connection. */
export async function servePack(context: BrowserContext, work: Workspace, alter?: (name: string, body: Buffer) => Buffer | null): Promise<void> {
  await context.route('**/games-drawer/photos/**', (route) => {
    const name = new URL(route.request().url()).pathname.split('/').pop()!;
    let body: Buffer;
    try {
      body = readFileSync(path.join(work.out, name));
    } catch {
      return route.fulfill({ status: 404, body: 'Not found' });
    }
    const sent = alter ? alter(name, body) : body;
    return sent ? route.fulfill({ body: sent, contentType: name.endsWith('.json') ? 'application/json' : 'application/octet-stream' }) : route.abort();
  });
}

/** Everything printed by the page and every address it asked for. */
export function watch(page: Page) {
  const printed: string[] = [];
  const crashes: string[] = [];
  page.on('console', (message) => printed.push(message.text()));
  page.on('pageerror', (error) => crashes.push(`${error.message}\n${error.stack}`));
  page.on('request', (request) => printed.push(request.url()));
  return { printed, crashes };
}

/** True if the code appears in `text`, however it is spaced or cased. */
export const holdsCode = (text: string, code: string): boolean =>
  normaliseCode(text).includes(normaliseCode(code)) || text.toUpperCase().includes(formatCode(code));

/** Everything the app has stored, bytes included, and the address. */
export function everythingKept(page: Page): Promise<string> {
  return page.evaluate(async () => {
    const parts: string[] = [location.href, JSON.stringify({ ...localStorage }), JSON.stringify({ ...sessionStorage }), document.cookie, JSON.stringify(history.state)];
    const db = await new Promise<IDBDatabase>((resolve) => {
      const open = indexedDB.open('games-drawer');
      open.onsuccess = () => resolve(open.result);
    });
    const done = <T>(request: IDBRequest<T>) => new Promise<T>((resolve) => (request.onsuccess = () => resolve(request.result)));
    for (const name of db.objectStoreNames) {
      const table = db.transaction(name).objectStore(name);
      const [keys, values] = await Promise.all([done(table.getAllKeys()), done(table.getAll())]);
      values.forEach((value, i) => {
        parts.push(String(keys[i]), value instanceof ArrayBuffer ? new TextDecoder('latin1').decode(value) : JSON.stringify(value));
      });
    }
    db.close();
    return parts.join('\n');
  });
}

export function photoKeys(page: Page): Promise<string[]> {
  return page.evaluate(
    () =>
      new Promise<string[]>((resolve) => {
        const open = indexedDB.open('games-drawer');
        open.onsuccess = () => {
          const request = open.result.transaction('photos').objectStore('photos').getAllKeys();
          request.onsuccess = () => {
            open.result.close();
            resolve(request.result.map(String));
          };
        };
      }),
  );
}

export const field = (page: Page) => page.locator('[data-id="family-code"]');

/** Type the code the way a person might, and press the button. */
export async function enterCode(page: Page, typed: string): Promise<void> {
  await field(page).tap();
  await field(page).fill('');
  await field(page).pressSequentially(typed);
  await page.locator('[data-id="family-code-go"]').tap();
}

export async function openSettings(page: Page, base = './'): Promise<void> {
  await page.goto(`${base}#/settings`);
  await expect(page.getByRole('heading', { name: 'Family photos' })).toBeVisible();
}

export const messageLine = (page: Page) => page.locator('.photos-message');
