// The app when things aren't as usual: storage refused or full, the day turning over at 4 am, a long time
// away, less motion, larger text, a keyboard, and a problem report from every kind of screen.
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { GameResult, SavedGame } from '../../src/contracts/result';
import { noSidewaysScroll, openHome, stored, tap, topOf, watchForErrors } from '../helpers/app';
import { put as keep, stateWith } from '../rewards/browser';
import { arrived, JOURNEYS, openAt } from './positions';

const report = (page: Page) => page.locator('.report-dialog');

/** Open the report, see that it holds the screen it came from, and close it again. */
async function canReport(page: Page, trigger = page.locator('[data-id="report"]:visible')): Promise<void> {
  await trigger.tap();
  await expect(report(page)).toBeVisible();
  await expect(report(page).locator('.report[data-ready]')).toBeAttached();
  await report(page).locator('[data-id="report-close"]').tap();
  await expect(report(page)).toHaveCount(0);
}

test('a problem can be reported from every kind of screen', async ({ page }) => {
  const errors = watchForErrors(page);
  await openHome(page);
  await canReport(page);
  for (const hash of ['album', 'history', 'how-pieces-work', 'settings']) {
    await page.goto(`./#/${hash}`);
    await expect(page.locator('html.is-ready .page-head')).toBeVisible();
    await canReport(page);
  }
  // From a game's Menu, and from the panel at its end, which stays where it was.
  await page.goto('./');
  const win = JOURNEYS.find((game) => game.id === 'yacht')!.win();
  await openAt(page, 'yacht', win);
  await page.locator('[data-id="menu"]').tap();
  await canReport(page);
  await win.finish(page);
  await expect(page.locator('.dialog-end')).toBeVisible();
  await canReport(page);
  await expect(page.locator('.dialog-end [data-id="play-again"]')).toBeVisible();
  expect(errors).toEqual([]);
});

/** As some browsers do in private: no database to be had. */
const refuseStorage = () => Object.defineProperty(window, 'indexedDB', { get: () => { throw new DOMException('no', 'SecurityError'); } });

test('with storage refused, the app says so and every game still opens and plays', async ({ page }) => {
  test.setTimeout(400_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(refuseStorage);
  await page.goto('./');
  await expect(page.locator('.banner')).toContainText('isn’t letting the app save');
  for (const game of JOURNEYS) {
    await page.locator(`[data-game="${game.id}"]`).tap();
    await page.locator('[data-id="play"]').tap();
    await arrived(page, game.id);
    await game.firstMove(page);
    await arrived(page, game.id);
    await page.locator('[data-id="home"]').tap();
    await expect(page.locator('[data-id="continue"]')).toContainText(`Carry on with ${game.name}`);
  }
  await noSidewaysScroll(page);
  expect(errors).toEqual([]);
});

/** Every write fails as it does on a full device. */
const fill = () => {
  const full = () => {
    throw new DOMException('full', 'QuotaExceededError');
  };
  IDBObjectStore.prototype.put = full;
};

test('with the device full, play goes on, the player is told once, and a finished game says so', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openHome(page);
  const win = JOURNEYS.find((game) => game.id === 'fourrows')!.win();
  await openAt(page, 'fourrows', win);
  await page.addInitScript(fill);
  await page.reload();
  await arrived(page, 'fourrows');
  await expect(page.locator('.toast')).toContainText('This device is full');
  await win.finish(page);
  await expect(page.locator('.dialog-end')).toBeVisible();
  await expect(page.locator('.toast')).toContainText('couldn’t be saved');
  await page.locator('[data-id="choose-game"]').tap();
  await expect(page.getByRole('heading', { name: 'The Games Drawer' })).toBeVisible();
  // The game is still there, as it was, for when there is room.
  expect(await stored<SavedGame>(page, 'saves', 'fourrows')).toBeDefined();
  expect(errors).toEqual([]);
});

/** Move the app's clock: it reads only Date. */
const at = (page: Page, when: string) => page.clock.setSystemTime(new Date(when));

test('the day turns over at 4 am, also for a home screen left showing overnight', async ({ page }) => {
  await page.clock.install({ time: new Date('2027-01-10T23:00:00Z') });
  await openHome(page);
  await expect(page.locator('.home-status')).toHaveText('Finish a game today for 6 extra pieces.');
  const game = JOURNEYS.find((g) => g.id === 'yacht')!;
  const win = game.win();
  await openAt(page, 'yacht', win);
  await at(page, '2027-01-11T03:50:00Z');
  await win.finish(page);
  await page.locator('[data-id="choose-game"]').tap();
  // Still the 10th for the pieces.
  await expect(page.locator('.home-status')).toHaveText('Lovely playing. Come back whenever you like.');
  const [first] = await stored<GameResult[]>(page, 'results');
  expect(first!.ending).toBe('won');
  expect((await stored<{ day: { key: string } }>(page, 'rewards', 'state')).day.key).toBe('2027-01-10');

  // The iPad sleeps and is woken after four.
  const seen = (visible: boolean) =>
    page.evaluate((state) => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
      document.dispatchEvent(new Event('visibilitychange'));
    }, visible ? 'visible' : 'hidden');
  await seen(false);
  await at(page, '2027-01-11T08:00:00Z');
  await seen(true);
  await expect(page.locator('.home-status')).toHaveText('Finish a game today for 6 extra pieces.');
});

test('after a very long time away the game in progress and the picture are as they were', async ({ page }) => {
  const errors = watchForErrors(page);
  await page.clock.install({ time: new Date('2027-01-10T12:00:00Z') });
  await openHome(page);
  await page.locator('[data-game="klondike"]').tap();
  await page.locator('[data-id="play"]').tap();
  await arrived(page, 'klondike');
  await tap(page, await topOf(page, 'stock'));
  await expect(page.locator('.game-status')).toContainText('move');
  // More than the one, if a safe card went up after it.
  const status = (await page.locator('.game-status').textContent())!;
  await page.locator('[data-id="home"]').tap();
  await expect(page.locator('.rewards-count')).toHaveText(/ of 24 pieces/);
  const pieces = await page.locator('.rewards-count').textContent();
  await at(page, '2029-06-01T12:00:00Z');
  await page.reload();
  await expect(page.locator('.home-status')).toHaveText('Lovely to see you. Your picture is just as you left it.');
  await expect(page.locator('.rewards-count')).toHaveText(pieces!);
  await page.locator('[data-id="continue"]').tap();
  await expect(page.locator('.game-status')).toHaveText(status);
  expect(errors).toEqual([]);
});

test('with less motion asked for, cards and dice arrive at once and the pieces too', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openHome(page);
  for (const id of ['klondike', 'yacht', 'videopoker'] as const) {
    const win = JOURNEYS.find((game) => game.id === id)!.win();
    await openAt(page, id, win);
    await win.finish(page);
    await expect(page.locator('.dialog-end')).toBeVisible();
    await expect(page.locator('.rewards-end-stage .rewards-jigsaw[data-reveal="done"]')).toBeAttached({ timeout: 3000 });
    const moving = await page.evaluate(() =>
      document.getAnimations().filter((a) => a.playState === 'running' && Number(a.effect?.getComputedTiming().duration) > 100).length,
    );
    expect(moving, id).toBe(0);
    await page.goto('./');
  }
});

/** The nearest a browser test can come to the iPad's larger text: the size everything in rem follows. */
const larger = (page: Page) => page.addStyleTag({ content: 'html { font-size: 130%; }' });

// The two tests of exact fit depend on how wide the letters are. They are run by hand, on fonts like an
// iPad's: the build machine's are different.
const BY_HAND = 'measured on the developer’s machine: the build machine has other fonts';

test('with larger text nothing runs off the side, and the buttons under a game stay on the screen', async ({ page }) => {
  test.skip(!!process.env.CI, BY_HAND);
  test.setTimeout(400_000);
  await openHome(page);
  const fits = async (what: string) => {
    await noSidewaysScroll(page);
    const out = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('button, h1, h2, .tile-line, .prompt')]
        .filter((e) => e.checkVisibility() && !e.closest('.dialog-body, .screen:not(.screen-game), .start-panel, .rewards-box') && !e.matches('.card, .slot'))
        .filter((e) => {
          const box = e.getBoundingClientRect();
          return box.width > 0 && (box.left < -1 || box.right > innerWidth + 1 || box.top < -1 || box.bottom > innerHeight + 1);
        })
        .map((e) => `${e.className} ${e.textContent?.slice(0, 30)}`),
    );
    expect(out, what).toEqual([]);
  };
  await larger(page);
  await fits('home');
  for (const hash of ['album', 'history', 'how-pieces-work', 'settings']) {
    await page.goto(`./#/${hash}`);
    await larger(page);
    await fits(hash);
  }
  for (const game of JOURNEYS) {
    await page.goto('./');
    await openAt(page, game.id, game.win());
    await larger(page);
    await fits(game.id);
  }
});

test('every button, card and picture has a name for VoiceOver', async ({ page }) => {
  test.setTimeout(400_000);
  const nameless = () =>
    page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('button, [role="button"], [tabindex="0"], input, textarea, img, [role="img"]')]
        .filter((e) => e.checkVisibility() && !e.closest('[aria-hidden="true"]'))
        .filter((e) => {
          if (e instanceof HTMLImageElement) return !e.hasAttribute('alt');
          const labelled = e.getAttribute('aria-label') ?? (e.id ? document.querySelector(`label[for="${e.id}"]`)?.textContent : null);
          return !(labelled ?? e.textContent ?? '').trim();
        })
        .map((e) => e.outerHTML.slice(0, 120)),
    );
  await openHome(page);
  expect(await nameless()).toEqual([]);
  for (const hash of ['album', 'history', 'how-pieces-work', 'settings']) {
    await page.goto(`./#/${hash}`);
    await expect(page.locator('html.is-ready .page-head')).toBeVisible();
    expect(await nameless(), hash).toEqual([]);
  }
  for (const game of JOURNEYS) {
    await page.goto('./');
    await openAt(page, game.id, game.win());
    expect(await nameless(), game.id).toEqual([]);
  }
});

test('a keyboard can turn the stock in Klondike and Spider and take a card in Pyramid', async ({ page }) => {
  await openHome(page);
  for (const [game, name] of [['klondike', 'Stock: turn over cards'], ['spider', 'Stock: deal a card onto every column']] as const) {
    await page.goto('./');
    await page.locator(`[data-game="${game}"]`).focus();
    await page.keyboard.press('Enter');
    await page.locator('[data-id="play"]').focus();
    await page.keyboard.press('Enter');
    await arrived(page, game);
    const stock = page.getByRole('button', { name });
    await expect(stock).toHaveCount(1);
    await stock.focus();
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await stored<SavedGame>(page, 'saves', game)).moves[0]).toBe(game === 'spider' ? 'deal' : 'stock');
  }
  await page.goto('./');
  await page.locator('[data-game="pyramid"]').tap();
  await page.locator('[data-id="play"]').tap();
  await arrived(page, 'pyramid');
  await page.getByRole('button', { name: 'Turn a card' }).focus();
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await stored<SavedGame>(page, 'saves', 'pyramid')).moves).toContain('turn');
});

test('after bringing back a copy without the family code, a family picture says what to do and play goes on', async ({ page }) => {
  const errors = watchForErrors(page);
  await openHome(page);
  const state = stateWith(20, 1);
  state.current = { ...state.current!, photoId: 'f-0123456789abcdef' };
  await keep(page, 'rewards', 'state', state);
  await page.reload();
  await expect(page.locator('.rewards-note')).toHaveText('This is a family photo. Type your family code in Settings to see it.');
  await expect(page.locator('.rewards-count')).toHaveText('20 of 24 pieces');
  // The pieces still arrive, and finishing the picture moves on to the next.
  const win = JOURNEYS.find((game) => game.id === 'yacht')!.win();
  await openAt(page, 'yacht', win);
  await win.finish(page);
  await expect(page.locator('.dialog-end')).toBeVisible();
  await page.locator('[data-id="choose-game"]').tap();
  await expect(page.getByRole('heading', { name: 'The Games Drawer' })).toBeVisible();
  await expect(page.locator('.shade')).toHaveCount(0);
  await expect(page.locator('.rewards-note')).toBeHidden();
  expect((await stored<{ current: { photoId: string } }>(page, 'rewards', 'state')).current.photoId).not.toContain('f-');
  expect(errors).toEqual([]);
});

// Less than the whole screen is left for the page: Safari keeps its bar, the Home Screen app its status
// line. An iPad mini is smaller still.
const LEFT_FOR_THE_PAGE = { landscape: [[1180, 746], [1180, 796], [1133, 672], [1133, 720]], portrait: [[820, 1106], [820, 1156], [744, 1059]] } as const;

test('at the sizes an iPad really leaves for the page, every game is all on the screen', async ({ page }, info) => {
  test.skip(!!process.env.CI, BY_HAND);
  test.setTimeout(600_000);
  await openHome(page);
  for (const game of JOURNEYS) {
    await page.goto('./');
    await openAt(page, game.id, game.win());
    for (const [width, height] of LEFT_FOR_THE_PAGE[info.project.name as 'landscape']) {
      // Four Rows is allowed to scroll a little on a mini in a Safari tab: its buttons stay at the foot.
      if (game.id === 'fourrows' && height < 700) continue;
      await page.setViewportSize({ width, height });
      const out = () =>
        page.evaluate(() => {
          const table = document.querySelector('.game-root')!;
          const hidden = [...document.querySelectorAll<HTMLElement>('.screen-game button, .screen-game .card:not(.is-gone):not(.is-buried), .screen-game .prompt:not(.is-empty)')]
            .filter((e) => e.checkVisibility({ visibilityProperty: true, opacityProperty: true }))
            .filter((e) => {
              const box = e.getBoundingClientRect();
              return box.width > 0 && (box.left < -1 || box.right > innerWidth + 1 || box.top < -1 || box.bottom > innerHeight + 1);
            })
            .map((e) => `${e.className} ${e.getAttribute('data-card') ?? e.textContent?.slice(0, 20)}`);
          const scrolls = [table, ...table.querySelectorAll('*')].filter((e) => /auto|scroll/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 1);
          return [...hidden, ...scrolls.map((e) => `scrolls: ${e.className} by ${e.scrollHeight - e.clientHeight}px`)];
        });
      await expect.poll(out, { message: `${game.id} at ${width} x ${height}` }).toEqual([]);
      await noSidewaysScroll(page);
    }
    await page.setViewportSize(info.project.use.viewport!);
  }
});
