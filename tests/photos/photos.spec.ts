// Family photos on screen, in WebKit: typing the code, getting it wrong, the address, turning them
// off, and no word of a code before there are photos. The round trip on the built site is in offline.built.spec.ts.
import { randomInt } from 'node:crypto';
import { readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { ALPHABET, formatCode, makeCode } from '../../src/photos/code';
import { openHome, noSidewaysScroll } from '../helpers/app';
import { enterCode, everythingKept, field, holdsCode, makePhotos, messageLine, openSettings, photoKeys, servePack, watch } from './browser';

// Requests made by a service worker can't be answered by the test.
test.use({ serviceWorkers: 'block' });

let work: Awaited<ReturnType<typeof makePhotos>>;
test.beforeAll(async () => {
  work = await makePhotos();
});
test.afterAll(() => {
  if (work) rmSync(work.root, { recursive: true, force: true });
});

const total = () => (JSON.parse(readFileSync(path.join(work.input, 'photo-pack.json'), 'utf8')) as { photos: unknown[] }).photos.length;

/** As a person types: small letters, spaces between, digits for the letters they look like. */
const sloppy = (code: string) => formatCode(code).toLowerCase().replaceAll('-', ' ').replaceAll('o', '0').replaceAll('l', '1');

test('the code typed in Settings turns the photos on, and is kept nowhere', async ({ page, context }) => {
  await servePack(context, work);
  const { printed, crashes } = watch(page);
  await openSettings(page);
  await enterCode(page, sloppy(work.code));
  await expect(page.locator('.photos-on')).toContainText('Family photos are on');
  await expect(page.locator('.photos-progress')).toHaveText(`All ${total()} are saved here, so they work without the internet.`);
  await noSidewaysScroll(page);

  await page.reload();
  await expect(page.locator('.photos-on')).toHaveText('Family photos are on.');
  await expect(field(page)).toHaveCount(0);

  expect(holdsCode(await everythingKept(page), work.code)).toBe(false);
  for (const line of printed) expect(holdsCode(line, work.code), 'printed or requested').toBe(false);
  expect(crashes).toEqual([]);
});

test('the field tidies what is typed', async ({ page, context }) => {
  await servePack(context, work);
  await openSettings(page);
  await field(page).tap();
  await field(page).pressSequentially('abcd efgh-j0');
  await expect(field(page)).toHaveValue('ABCD-EFGH-JO');
  await expect(page.locator('.photos-count')).toHaveText('10 of 20 letters');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Backspace');
  await expect(field(page)).toHaveValue('ABCD-EFG');
});

test('mistakes are explained kindly, and nothing crashes', async ({ page, context }) => {
  let fault: 'none' | 'truncated' | 'tampered' | 'unpublished' | 'offline' = 'none';
  await servePack(context, work, (name, body) => {
    if (name !== 'index.json' || fault === 'none') return body;
    if (fault === 'offline') return null;
    if (fault === 'unpublished') return Buffer.from('{"format":"games-drawer-photos","version":1}\n');
    if (fault === 'truncated') return body.subarray(0, body.length / 2);
    const index = JSON.parse(body.toString()) as { data: string };
    index.data = (index.data.startsWith('A') ? 'B' : 'A') + index.data.slice(1);
    return Buffer.from(JSON.stringify(index));
  });
  const { printed, crashes } = watch(page);
  await openSettings(page);
  const message = messageLine(page);

  // One wrong letter in the third group: said at once, and picked out.
  const wrongAt = 9;
  const other = ALPHABET[(ALPHABET.indexOf(work.code[wrongAt]!) + 1) % ALPHABET.length]!;
  await enterCode(page, work.code.slice(0, wrongAt) + other + work.code.slice(wrongAt + 1));
  await expect(message).toContainText('check the third group');
  await expect(field(page)).toHaveAttribute('aria-invalid', 'true');
  expect(await field(page).evaluate((input: HTMLInputElement) => [input.selectionStart, input.selectionEnd])).toEqual([10, 14]);

  await enterCode(page, work.code.slice(0, 19));
  await expect(message).toContainText('That’s 19 letters, and the code has 20');

  let another = makeCode((n) => randomInt(n));
  if (another === work.code) another = makeCode((n) => randomInt(n));
  await enterCode(page, another);
  await expect(message).toContainText('didn’t open the family photos');

  for (const [wanted, words] of [
    ['truncated', 'couldn’t be read just now'],
    ['tampered', 'didn’t open the family photos'],
    ['unpublished', 'no family photos to open yet'],
    ['offline', 'can’t be reached just now'],
  ] as const) {
    fault = wanted;
    await enterCode(page, work.code);
    await expect(message, wanted).toContainText(words);
    await expect(field(page), wanted).not.toHaveValue('');
  }
  expect(await photoKeys(page)).toEqual([]);

  fault = 'none';
  await page.locator('[data-id="family-code-go"]').tap();
  await expect(page.locator('.photos-on')).toContainText('Family photos are on');
  for (const line of printed) expect(holdsCode(line, work.code)).toBe(false);
  expect(crashes).toEqual([]);
});

test('tampered and swapped photos are not kept, and the app carries on', async ({ page, context }) => {
  const names = (JSON.parse(readFileSync(path.join(work.input, 'photo-pack.json'), 'utf8')) as { photos: { file: string }[] }).photos.map((p) => p.file);
  await servePack(context, work, (name, body) => {
    if (name === names[0]) {
      const changed = Buffer.from(body);
      changed[changed.length - 3]! ^= 4;
      return changed;
    }
    // The second and third change places.
    if (name === names[1]) return readFileSync(path.join(work.out, names[2]!));
    if (name === names[2]) return readFileSync(path.join(work.out, names[1]!));
    return body;
  });
  const { crashes } = watch(page);
  await openSettings(page);
  await enterCode(page, work.code);
  await expect(page.locator('.photos-progress')).toContainText(`${total() > 3 ? total() - 3 : 0} of ${total()} are saved here`);
  const kept = (await photoKeys(page)).filter((key) => key.startsWith('file:'));
  for (const name of names.slice(0, 3)) expect(kept).not.toContain(`file:${name}`);
  await openHome(page);
  await expect(page.locator('.tile[data-game]')).toHaveCount(10);
  expect(crashes).toEqual([]);
});

test('a code in the address is taken and removed at once, whether the app is opening or already open', async ({ page, context }) => {
  await servePack(context, work);
  const { printed, crashes } = watch(page);
  await page.goto(`./#${formatCode(work.code)}`);
  await expect(page.locator('.toast.is-shown')).toContainText('Family photos are on');
  expect(holdsCode(page.url(), work.code)).toBe(false);
  expect(new URL(page.url()).hash).toBe('');
  await openSettings(page);
  await expect(page.locator('.photos-on')).toBeVisible();

  await page.evaluate((hash) => (location.hash = hash), `code=${formatCode(work.code)}`);
  await expect.poll(() => holdsCode(page.url(), work.code)).toBe(false);
  expect(holdsCode(await everythingKept(page), work.code)).toBe(false);
  // Console lines only: the first address asked for is the link itself.
  for (const line of printed.filter((l) => !l.startsWith('http'))) expect(holdsCode(line, work.code)).toBe(false);
  expect(crashes).toEqual([]);
});

test('a mistyped code in the address is removed too, and said so', async ({ page }) => {
  const { crashes } = watch(page);
  await page.goto(`./#${formatCode(work.code).slice(0, -1)}`);
  await expect(page.locator('.toast.is-shown')).toContainText('isn’t complete');
  expect(new URL(page.url()).hash).toBe('');
  expect(crashes).toEqual([]);
});

test('turning them off removes them from this device', async ({ page, context }) => {
  await servePack(context, work);
  await openSettings(page);
  await enterCode(page, work.code);
  await expect(page.locator('.photos-progress')).toContainText('All');
  await page.locator('[data-id="family-photos-off"]').tap();
  await page.getByRole('dialog').locator('[data-id="keep"]').tap();
  await expect(page.locator('.photos-on')).toBeVisible();
  await page.locator('[data-id="family-photos-off"]').tap();
  await page.getByRole('dialog').locator('[data-id="off"]').tap();
  await expect(field(page)).toBeVisible();
  expect(await photoKeys(page)).toEqual(['known']);
  await page.reload();
  await expect(field(page)).toBeVisible();
});

for (const [where, installed] of [['the Home Screen app', true], ['a browser tab', false]] as const) {
  test(`in ${where} nobody is asked for a code, even once there are photos`, async ({ page, context }) => {
    await page.addInitScript((value) => Object.defineProperty(Navigator.prototype, 'standalone', { get: () => value }), installed);
    await servePack(context, work);
    await openHome(page);
    // Time for anything that might still open.
    await page.waitForTimeout(500);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByText(/family/i)).toHaveCount(0);
    await page.locator('[data-game="klondike"]').tap();
    await expect(page.locator('.start-panel')).toBeVisible();
  });
}

test('until family photos are published, Settings says nothing of them or of a code', async ({ page }) => {
  const asked = page.waitForResponse((response) => response.url().endsWith('/games-drawer/photos/index.json'));
  await page.goto('./#/settings');
  await expect(page.getByRole('heading', { name: 'Keep a copy' })).toBeVisible();
  expect(await (await asked).json()).toEqual({ format: 'games-drawer-photos', version: 1 });
  await page.waitForTimeout(300);
  await expect(page.locator('.photos-section')).toHaveCount(0);
  await expect(page.getByText(/family/i)).toHaveCount(0);
});

test('with no connection Settings leaves the code out, and offers it when the connection returns', async ({ page, context }) => {
  let cut = true;
  await servePack(context, work, (_name, body) => (cut ? null : body));
  await page.goto('./#/settings');
  await expect(page.getByRole('heading', { name: 'Keep a copy' })).toBeVisible();
  await page.waitForTimeout(300);
  await expect(field(page)).toHaveCount(0);
  cut = false;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(field(page)).toBeVisible();
});

test('with no code the starter pictures are used and nothing is asked of the family pack', async ({ page }) => {
  const { printed } = watch(page);
  await openHome(page);
  await expect(page.locator('.tile').first()).toBeVisible();
  expect(printed.filter((line) => line.includes('/games-drawer/photos/'))).toEqual([]);
});
