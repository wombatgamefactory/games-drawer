// Screenshots of every screen, for looking at side by side. Skipped unless GD_SHOTS names a folder:
//
//   GD_SHOTS=<folder> node scripts/run.mjs browser tests/qa/shots
//
// The two projects give the iPad both ways up; the last tests add a phone and a desktop.
import { appendFileSync } from 'node:fs';
import { test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { GameResult } from '../../src/contracts/result';
import { openHome, putGuideAway } from '../helpers/app';
import { put as keep, stateWith } from '../rewards/browser';
import { arrived, JOURNEYS, openAt, put } from './positions';

const folder = process.env.GD_SHOTS;
test.skip(!folder, 'set GD_SHOTS to take screenshots');

const IPAD = 'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

async function still(page: Page): Promise<void> {
  await page.waitForFunction(() =>
    document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getComputedTiming().iterations === Infinity),
  );
}

/**
 * What a picture can't be trusted to show by eye: text under 16 px, targets under 44 px, text on a plain
 * ground with too little contrast, and anything wider than the screen. Written beside the screenshots.
 */
const measure = (page: Page) =>
  page.evaluate(() => {
    const found: string[] = [];
    const shown = (e: Element) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true });
    const name = (e: Element) => `${e.tagName.toLowerCase()}.${[...e.classList].join('.')} "${(e.textContent ?? '').trim().slice(0, 24)}"`;
    // Only what is on top: a screen under a dialog has been measured by itself.
    const top = [...document.querySelectorAll('.shade')].pop() ?? document.body;
    const rgb = (colour: string) => (colour.match(/[\d.]+/g) ?? []).map(Number);
    const light = ([r = 0, g = 0, b = 0]: number[]) => {
      const part = (v: number) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
      return 0.2126 * part(r) + 0.7152 * part(g) + 0.0722 * part(b);
    };
    /** The plain colour behind, or null over a picture or a gradient. */
    const ground = (e: Element): number[] | null => {
      for (let at: Element | null = e; at; at = at.parentElement) {
        const style = getComputedStyle(at);
        if (style.backgroundImage !== 'none') return null;
        const colour = rgb(style.backgroundColor);
        if (colour.length === 3 || (colour[3] ?? 0) > 0.95) return colour;
        if ((colour[3] ?? 0) > 0) return null;
      }
      return null;
    };
    const walker = document.createTreeWalker(top, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const e = node.parentElement!;
      if (!node.textContent?.trim() || !shown(e) || e.closest('svg, .card, [aria-hidden="true"], :disabled')) continue;
      const style = getComputedStyle(e);
      const size = parseFloat(style.fontSize);
      if (size < 15.9) found.push(`small text ${size.toFixed(1)}px: ${name(e)}`);
      const back = ground(e);
      if (!back) continue;
      const [a, b] = [light(rgb(style.color)), light(back)];
      const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      const large = size >= 24 || (size >= 18.6 && Number(style.fontWeight) >= 700);
      if (ratio < (large ? 3 : 4.5)) found.push(`contrast ${ratio.toFixed(1)}: ${name(e)}`);
    }
    for (const e of top.querySelectorAll('button, [role="button"], [role="radio"], input, textarea')) {
      if (!shown(e) || e.matches('.card, .slot, :disabled')) continue;
      const box = e.getBoundingClientRect();
      if (box.width > 0 && (box.width < 43.5 || box.height < 43.5)) found.push(`small target ${Math.round(box.width)}x${Math.round(box.height)}: ${name(e)}`);
    }
    const over = document.documentElement.scrollWidth - document.documentElement.clientWidth;
    if (over > 0) found.push(`scrolls sideways by ${over}px`);
    return [...new Set(found)];
  });

async function shot(page: Page, name: string, size: string, fullPage = false): Promise<void> {
  await still(page);
  await page.screenshot({ path: `${folder}/${size}/${name}.png`, fullPage });
  const found = await measure(page);
  if (found.length > 0) appendFileSync(`${folder}/measured-${size}.txt`, found.map((line) => `${name}: ${line}\n`).join(''));
}

const home = async (page: Page) => {
  await openHome(page);
  await page.locator('.rewards-card[data-ready]').waitFor();
};

/** A screen of the shell, by its address. */
async function visit(page: Page, hash: string): Promise<void> {
  await page.goto(`./#/${hash}`);
  await page.locator('html.is-ready').waitFor({ state: 'attached' });
  await putGuideAway(page);
}

async function results(page: Page): Promise<void> {
  const now = Date.now();
  const entries: [string, GameResult][] = [];
  for (const [i, game] of JOURNEYS.entries()) {
    const at = game.win();
    for (const [n, ending] of (['won', 'natural'] as const).entries()) {
      const id = `shot-${game.id}-${n}`;
      entries.push([id, {
        schema: 1, id, gameId: game.id, options: at.options, settingKey: at.settingKey, seed: at.seed, dealKey: `${game.id}|${n}`, knownWinnable: false,
        ending, startedAt: now - 900_000, endedAt: now - (i * 2 + n) * 3_600_000, utcOffsetMinutes: 0, activeSeconds: 300, playSeconds: 312, moves: 112,
        measures: { moves: 112, seconds: 312, margin: 14, bestHand: 16, coins: 55, score: 243, top: 243, cardsLeft: n * 7 },
        highlights: { you: 121, computer: 98, us: 10, them: 7, hands: 23 }, appVersion: '0.1.0', award: 'recorded',
      }]);
    }
  }
  for (const [key, value] of entries) await keep(page, 'results', key, value);
}

test.describe.configure({ mode: 'default' });

test('the home screen and the screens round it', async ({ page }, info) => {
  test.setTimeout(600_000);
  const size = info.project.name;
  await home(page);
  await shot(page, '01-home-first', size, true);
  await keep(page, 'rewards', 'state', stateWith(11, 3));
  await keep(page, 'settings', 'flags', { 'welcome-seen': true, 'home-screen-guide-seen': true });
  await put(page, 'klondike', JOURNEYS[0]!.win());
  await page.reload();
  await home(page);
  await shot(page, '02-home-with-carry-on', size, true);
  await visit(page, 'history');
  await shot(page, '03-history-empty', size, true);
  await results(page);
  await page.reload();
  await page.locator('.history[data-ready]').waitFor();
  await shot(page, '04-history', size, true);
  await visit(page, 'album');
  await page.locator('.rewards-album-item img').first().waitFor();
  await shot(page, '05-album', size, true);
  await page.locator('.rewards-album-item[data-photo]').first().tap();
  await page.locator('.rewards-viewer img').waitFor();
  await shot(page, '06-album-picture', size);
  await visit(page, 'how-pieces-work');
  await shot(page, '07-how-pieces-work', size, true);
  await visit(page, 'settings');
  await shot(page, '08-settings', size, true);
  await page.locator('[data-id="report"]').tap();
  await page.locator('.report[data-ready]').waitFor();
  await shot(page, '09-report', size);
  await page.locator('[data-id="report-close"]').tap();
  await page.locator('[data-id="save-copy"]').tap();
  await page.locator('[data-id="keep-copy"]').waitFor();
  await shot(page, '10-backup', size);
});

for (const [n, game] of JOURNEYS.entries()) {
  test(`${game.name}: every screen`, async ({ page }, info) => {
    test.setTimeout(600_000);
    const size = info.project.name;
    const name = `${String(n + 11).padStart(2, '0')}-${game.id}`;
    await home(page);
    await page.locator(`[data-game="${game.id}"]`).tap();
    await page.locator('[data-id="play"]').waitFor();
    await shot(page, `${name}-a-start`, size);
    await page.locator('[data-id="how-to-play"]').tap();
    await shot(page, `${name}-b-how-to-play`, size);
    await page.locator('[data-id="close"]').tap();
    await page.locator('[data-id="play"]').tap();
    await arrived(page, game.id);
    await shot(page, `${name}-c-dealt`, size);
    await game.firstMove(page);
    await arrived(page, game.id);
    await shot(page, `${name}-d-after-a-move`, size);
    const hint = page.locator('.actions [data-id="hint"]');
    if (await hint.isEnabled({ timeout: 2000 }).catch(() => false)) {
      await hint.tap();
      await page.waitForTimeout(400);
      await shot(page, `${name}-e-hint`, size);
    }
    await page.locator('[data-id="menu"]').tap();
    await shot(page, `${name}-f-menu`, size);
    await page.locator('[data-id="back"]').tap();
    await page.locator('[data-id="new-game"]').tap();
    await shot(page, `${name}-g-new-game`, size);
    await page.locator('.dialog [data-id="keep"]').tap();

    const win = game.win();
    await openAt(page, game.id, win);
    await shot(page, `${name}-h-nearly-won`, size);
    await win.finish(page);
    await page.locator('.dialog-end').waitFor({ timeout: 60_000 });
    await page.locator('.rewards-end-stage .rewards-jigsaw[data-reveal="done"]').waitFor({ timeout: 30_000 }).catch(() => undefined);
    await shot(page, `${name}-i-won`, size);

    const loss = game.loss?.();
    if (loss) {
      await page.goto('./');
      await openAt(page, game.id, loss, `shot-${game.id}-lost`);
      await shot(page, `${name}-j-nearly-lost`, size);
      await loss.finish(page);
      await page.locator('.dialog-end').waitFor({ timeout: 60_000 });
      await page.locator('.rewards-end-stage .rewards-jigsaw[data-reveal="done"]').waitFor({ timeout: 30_000 }).catch(() => undefined);
      await shot(page, `${name}-k-lost`, size);
    }
  });
}

test('a finished picture and the next one', async ({ page }, info) => {
  const size = info.project.name;
  await home(page);
  await keep(page, 'rewards', 'state', stateWith(23, 1));
  await keep(page, 'settings', 'flags', { 'welcome-seen': true, 'home-screen-guide-seen': true });
  const win = JOURNEYS[0]!.win();
  await openAt(page, 'klondike', win);
  await win.finish(page);
  await page.locator('.rewards-finished .is-whole').waitFor({ timeout: 60_000 });
  await page.waitForTimeout(1400);
  await shot(page, '30-picture-finished', size);
  await page.locator('.rewards-finished [data-id="carry-on"]').tap();
  await page.locator('.rewards-next-card').waitFor();
  await page.waitForTimeout(1500);
  await shot(page, '31-next-picture', size);
});

test.describe('in a Safari tab on an iPad', () => {
  test.use({ userAgent: IPAD });
  test('the Home Screen guide', async ({ page }, info) => {
    await page.goto('./');
    await page.locator('[data-id="not-now"]').waitFor();
    await shot(page, '00-safari-guide', info.project.name);
  });
});

test.describe('from the Home Screen', () => {
  test.use({ userAgent: IPAD });
  test('the welcome', async ({ page }, info) => {
    await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { get: () => true }));
    await page.goto('./');
    await page.locator('[data-id="start-playing"]').waitFor();
    await shot(page, '00-home-screen-welcome', info.project.name);
  });
});

for (const [size, width, height] of [['phone', 390, 844], ['desktop', 1440, 900]] as const) {
  test.describe(size, () => {
    test.use({ viewport: { width, height } });

    test(`home, pages and end panel on a ${size}`, async ({ page }, info) => {
      test.skip(info.project.name !== 'landscape', 'the size is set here');
      test.setTimeout(600_000);
      await home(page);
      await keep(page, 'rewards', 'state', stateWith(11, 3));
      await keep(page, 'settings', 'flags', { 'welcome-seen': true, 'home-screen-guide-seen': true });
      await results(page);
      await put(page, 'cribbage', JOURNEYS[4]!.win());
      await page.reload();
      await home(page);
      await shot(page, '01-home', size, true);
      for (const [n, hash] of ['history', 'album', 'how-pieces-work', 'settings'].entries()) {
        await visit(page, hash);
        if (hash === 'history') await page.locator('.history[data-ready]').waitFor();
        if (hash === 'album') await page.locator('.rewards-album-item img').first().waitFor();
        await shot(page, `0${n + 2}-${hash}`, size, true);
      }
    });

    for (const [n, game] of JOURNEYS.entries()) {
      test(`${game.name} on a ${size}`, async ({ page }, info) => {
        test.skip(info.project.name !== 'landscape', 'the size is set here');
        test.setTimeout(600_000);
        const name = `${String(n + 11).padStart(2, '0')}-${game.id}`;
        await home(page);
        await page.locator(`[data-game="${game.id}"]`).tap();
        await page.locator('[data-id="play"]').tap();
        await arrived(page, game.id);
        await game.firstMove(page);
        await arrived(page, game.id);
        await shot(page, `${name}-playing`, size);
        const win = game.win();
        await page.goto('./');
        await openAt(page, game.id, win);
        await win.finish(page);
        await page.locator('.dialog-end').waitFor({ timeout: 60_000 });
        await page.locator('.rewards-end-stage .rewards-jigsaw[data-reveal="done"]').waitFor({ timeout: 30_000 }).catch(() => undefined);
        await shot(page, `${name}-won`, size);
      });
    }
  });
}
