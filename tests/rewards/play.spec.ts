// The rewards in a real WebKit, in both orientations.
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { State } from '../../src/rewards/engine/state';
import { noSidewaysScroll, openHome, stored, watchForErrors } from '../helpers/app';
import { cardReady, endLeftGame, FEW, home, homeWith, leftGame, put, secondRound, starters, stateWith } from './browser';

// Several tests break or delay picture files, which the service worker of a built app would serve itself.
test.use({ serviceWorkers: 'block' });

const rewards = (page: Page) => stored<State>(page, 'rewards', 'state');
const endPicture = (page: Page) => page.locator('.rewards-end .rewards-jigsaw');
const finished = (page: Page) => page.locator('.rewards-finished');

test('RW12, RW29: a first visit has four pieces, the buttons and the tile lines', async ({ page }) => {
  const errors = watchForErrors(page);
  await home(page);
  await expect(page.locator('.rewards-count')).toHaveText('4 of 24 pieces');
  await expect(page.locator('.rewards-card h2')).toHaveText('Your picture');
  await expect(page.locator('.home-status')).toHaveText('Finish a game today for 6 extra pieces.');
  await expect(page.locator('[data-game="klondike"]')).toContainText('3 pieces, 4 for a win');
  await expect(page.locator('[data-game="klondike"]')).toContainText('New to you: 4 more');
  await expect(page.locator('.rewards-card [data-id="album"]')).toHaveText('My album');
  await expect(page.locator('.rewards-card [data-id="how-pieces-work"]')).toHaveText('How pieces work');
  expect(errors).toEqual([]);
});

test('RW17: covered pieces are solid cream, earned ones show the picture', async ({ page }) => {
  await homeWith(page, stateWith(10));
  await cardReady(page);
  const covered = page.locator('.rewards-stage .rewards-covered path');
  await expect(covered).toHaveCount(14);
  await expect(page.locator('.rewards-stage .rewards-earned path')).toHaveCount(10);
  const style = await covered.first().evaluate((p) => {
    const s = getComputedStyle(p);
    return { fill: s.fill, opacity: s.fillOpacity, width: s.strokeWidth };
  });
  expect(style.fill).toBe('rgb(247, 240, 226)');
  expect(style).toMatchObject({ opacity: '1', width: '1.5px' });
});

test('RW22, RW30: the panel lists the pieces and settles them one at a time', async ({ page }) => {
  const errors = watchForErrors(page);
  await homeWith(page, stateWith(2));
  await leftGame(page);
  await endLeftGame(page);
  const lines = page.locator('.rewards-lines li');
  await expect(lines).toHaveText(['Time spent playing: +3', 'First game today: +6']);
  await expect(page.locator('.rewards-total')).toHaveText('9 new pieces');
  await expect(endPicture(page)).toHaveAttribute('data-reveal', 'revealing');
  // Saved before any of it is shown (RW14).
  expect((await rewards(page)).current!.count).toBe(11);
  await expect(endPicture(page)).toHaveAttribute('data-reveal', 'done');
  await expect(endPicture(page)).toHaveAttribute('data-count', '11');
  await expect(page.locator('.rewards-end .rewards-covered path')).toHaveCount(13);
  await expect(page.locator('.rewards-end-count')).toHaveText('11 of 24 pieces');
  await page.locator('[data-id="choose-game"]').tap();
  await cardReady(page);
  await expect(page.locator('.rewards-count')).toHaveText('11 of 24 pieces');
  await expect(page.locator('.home-status')).toHaveText('Lovely playing. Come back whenever you like.');
  expect(errors).toEqual([]);
});

test('RW22: a tap skips the pieces settling', async ({ page }) => {
  await homeWith(page, stateWith(2));
  await leftGame(page);
  await endLeftGame(page);
  await page.locator('.rewards-total').tap();
  // At once: well before nine pieces at 350 ms each.
  await expect(endPicture(page)).toHaveAttribute('data-count', '11', { timeout: 2000 });
});

test('RW22: with reduced motion the pieces appear at once', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await homeWith(page, stateWith(2));
  await leftGame(page);
  await endLeftGame(page);
  await expect(endPicture(page)).toHaveAttribute('data-reveal', 'done');
  expect(await page.locator('.rewards-end .rewards-falling').count()).toBe(0);
});

test('RW23, RW21, RW31: the finished picture, then the overflow on the next one', async ({ page }) => {
  const errors = watchForErrors(page);
  await homeWith(page, stateWith(20));
  await leftGame(page);
  await endLeftGame(page);
  await expect(finished(page)).toContainText('Your picture is complete. It’s in your album.');
  await expect(finished(page)).toContainText(starters[0]!.caption!);
  await expect(finished(page).locator('.rewards-jigsaw')).toHaveClass(/is-whole/);
  // It stays until a button is pressed.
  expect((await rewards(page)).unseenCompletions).toHaveLength(1);
  await noSidewaysScroll(page);
  await finished(page).locator('[data-id="carry-on"]').tap();
  const next = page.locator('.rewards-next');
  await expect(next).toContainText('5 pieces have made a start on your next picture.');
  await expect(next.locator('.rewards-jigsaw')).toHaveAttribute('data-count', '5');
  await next.locator('[data-id="carry-on"]').tap();
  await expect(next).toHaveCount(0);
  await expect(endPicture(page)).toHaveAttribute('data-count', '5');
  expect((await rewards(page)).unseenCompletions).toEqual([]);
  await page.locator('[data-id="play-again"]').tap();
  await expect(page.locator('.stage .card')).toHaveCount(52);
  await expect(page.locator('.rewards-overlay')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('killed mid-reveal: nothing is lost and the finished picture still comes', async ({ page }) => {
  await homeWith(page, stateWith(20));
  await leftGame(page);
  await endLeftGame(page);
  await expect(endPicture(page)).toHaveAttribute('data-reveal', 'revealing');
  // Opened afresh, as from the Home Screen.
  await page.goto('./');
  await expect(finished(page)).toBeVisible();
  const state = await rewards(page);
  expect([state.current!.count, state.album.length, state.unseenCompletions.length]).toEqual([5, 1, 1]);
  await finished(page).locator('[data-id="see-album"]').tap();
  await expect(page.locator('.rewards-album-item')).toHaveCount(2);
  expect((await rewards(page)).unseenCompletions).toEqual([]);
});

test('a button pressed before the last piece still shows the finished picture, and the album wins over the game', async ({ page }) => {
  // Nine pieces to come, so there is time to press a button before the last.
  await homeWith(page, stateWith(15));
  await leftGame(page);
  await endLeftGame(page);
  // Sent straight to the button: on a busy machine a tap can arrive after the finished picture.
  await page.locator('[data-id="play-again"]').dispatchEvent('click');
  await finished(page).locator('[data-id="see-album"]').tap();
  await expect(page.getByRole('heading', { name: 'My album' })).toBeVisible();
  await expect(page.locator('.rewards-album-item')).toHaveCount(2);
  await expect(page.locator('.stage .card')).toHaveCount(0);
  await expect(page.locator('.shade')).toHaveCount(0);
});

test('several pictures finished by one award are shown in turn', async ({ page }) => {
  const state = stateWith(22, 0, { unseenCompletions: [] });
  await home(page);
  await put(page, 'rewards', 'state', { ...state, owed: 30 });
  await page.reload();
  for (const picture of [starters[0]!, starters[1]!]) {
    await expect(finished(page)).toContainText(picture.caption!);
    await finished(page).locator('[data-id="carry-on"]').tap();
  }
  await expect(page.locator('.rewards-next')).toContainText('4 pieces have made a start on your next picture.');
  await page.locator('.rewards-next [data-id="carry-on"]').tap();
  await cardReady(page);
  await expect(page.locator('.rewards-count')).toHaveText('4 of 24 pieces');
});

test('RW13: a deal replayed says so and brings nothing', async ({ page }) => {
  await homeWith(page, stateWith(10, 0, { paidDeals: ['klondike|draw-1|7'] }));
  await leftGame(page);
  await endLeftGame(page);
  await expect(page.locator('.rewards-replayed')).toHaveText('You’ve had the pieces for this deal already. Enjoy playing it again.');
  await expect(page.locator('.rewards-lines')).toHaveCount(0);
  expect((await rewards(page)).current!.count).toBe(10);
});

test('a pending result is settled when the app next opens', async ({ page }) => {
  await homeWith(page, stateWith(2));
  const now = Date.now();
  await put(page, 'results', 'late', {
    schema: 1, id: 'late', gameId: 'klondike', options: { draw: '1' }, settingKey: 'draw-1', seed: 99, dealKey: 'klondike|draw-1|99', knownWinnable: false,
    ending: 'natural', startedAt: now, endedAt: now, utcOffsetMinutes: 0, activeSeconds: 300, playSeconds: 300, moves: 50, measures: {}, highlights: {}, appVersion: 'x', award: 'pending',
  });
  await page.reload();
  await cardReady(page);
  await expect(page.locator('.rewards-count')).toHaveText('11 of 24 pieces');
  expect(await stored(page, 'results', 'late')).toMatchObject({ award: 'recorded' });
  await page.reload();
  await cardReady(page);
  await expect(page.locator('.rewards-count')).toHaveText('11 of 24 pieces');
});

test('a picture that will not load is passed over', async ({ page }) => {
  await page.route(`**/starter/${starters[0]!.file}`, (route) => route.fulfill({ status: 404, body: '' }));
  await home(page);
  await expect(page.locator('.rewards-count')).toHaveText('4 of 24 pieces');
  expect((await rewards(page)).current!.photoId).toBe(starters[1]!.id);
});

test('a picture already started that will not load keeps its pieces', async ({ page }) => {
  await homeWith(page, stateWith(10));
  await page.route(`**/starter/${starters[0]!.file}`, (route) => route.fulfill({ status: 404, body: '' }));
  await page.reload();
  await cardReady(page);
  await expect(page.locator('.rewards-note')).toHaveText('This picture is still on its way.');
  await expect(page.locator('.rewards-stage .rewards-piece.is-blank')).toHaveCount(10);
  expect((await rewards(page)).current!.photoId).toBe(starters[0]!.id);
});

test('pictures that are slow to arrive do not hold up the home screen', async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/starter/list.json', async (route) => {
    await held;
    await route.continue();
  });
  await openHome(page);
  await expect(page.locator('.tile[data-game]')).toHaveCount(10);
  release();
  await cardReady(page);
  await expect(page.locator('.rewards-count')).toHaveText('4 of 24 pieces');
});

test('RW31: new pictures are announced once', async ({ page }) => {
  await homeWith(page, stateWith(10, 0, { knownPhotoIds: starters.slice(0, -1).map((s) => s.id) }));
  await cardReady(page);
  await expect(page.locator('.rewards-note')).toHaveText('There are new pictures to uncover.');
  await expect.poll(async () => (await rewards(page)).newNotice).toBe(false);
  await page.reload();
  await cardReady(page);
  await expect(page.locator('.rewards-note')).toBeHidden();
});

test('RW27: when the pictures run out an old favourite returns, said once', async ({ page }) => {
  await home(page);
  const all = stateWith(0, starters.length - 1);
  await put(page, 'rewards', 'state', {
    ...all,
    current: null,
    album: [...all.album, { photoId: starters.at(-1)!.id, firstDoneDate: '2026-12-29', round: 1, firstSeq: starters.length, lastSeq: starters.length }],
    seq: starters.length,
  });
  await page.reload();
  await cardReady(page);
  await expect(page.locator('.rewards-note')).toHaveText('You’ve uncovered every picture. Here is an old favourite to enjoy again.');
  expect((await rewards(page)).current).toMatchObject({ photoId: starters[0]!.id, round: 2, count: 0 });
});

test('RW24: the album, full screen and swiping', async ({ page }) => {
  const errors = watchForErrors(page);
  await homeWith(page, stateWith(9, FEW));
  await cardReady(page);
  await page.locator('.rewards-card [data-id="album"]').tap();
  const items = page.locator('.rewards-album-item');
  await expect(items).toHaveCount(FEW + 1);
  await expect(items.nth(0)).toContainText('Still to finish: 9 of 24 pieces');
  // Newest first: stateWith dates them three days apart from the 2nd.
  const date = (i: number) => `Finished ${String(2 + i * 3).padStart(2, '0')}/12/2026`;
  await expect(items.nth(1)).toContainText(date(FEW - 1));
  await expect(items.nth(FEW)).toContainText(date(0));
  await expect(page.getByText(new RegExp(`of ${starters.length}\\b|${FEW} of`))).toHaveCount(0);
  await items.nth(1).tap();
  const stage = page.locator('.rewards-viewer-stage');
  await expect(stage).toHaveAttribute('data-photo', starters[FEW - 1]!.id);
  await expect(page.locator('.rewards-viewer')).toContainText(starters[FEW - 1]!.caption!);
  const box = (await stage.boundingBox())!;
  const swipe = async (from: number, to: number) => {
    await page.mouse.move(box.x + box.width * from, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * to, box.y + box.height / 2, { steps: 4 });
    await page.mouse.up();
  };
  await swipe(0.8, 0.2);
  await expect(stage).toHaveAttribute('data-photo', starters[FEW - 2]!.id);
  await swipe(0.2, 0.8);
  await expect(stage).toHaveAttribute('data-photo', starters[FEW - 1]!.id);
  await page.locator('[data-id="next"]').tap();
  await expect(stage).toHaveAttribute('data-photo', starters[FEW - 2]!.id);
  await noSidewaysScroll(page);
  await page.locator('.rewards-viewer [data-id="close"]').tap();
  await expect(page.locator('.rewards-viewer')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('RW27: finishing the last new picture brings an old favourite, explained once', async ({ page }) => {
  const errors = watchForErrors(page);
  await homeWith(page, stateWith(20, starters.length - 1));
  await leftGame(page);
  await endLeftGame(page);
  await expect(finished(page)).toContainText(starters.at(-1)!.caption!);
  await finished(page).locator('[data-id="carry-on"]').tap();
  const next = page.locator('.rewards-next');
  await expect(next.locator('.rewards-repeat')).toHaveText('You’ve uncovered every picture. Here is an old favourite to enjoy again.');
  await expect(next).toContainText('5 pieces have made a start on your next picture.');
  await next.locator('[data-id="carry-on"]').tap();
  await page.locator('[data-id="choose-game"]').tap();
  await cardReady(page);
  await expect(page.locator('.rewards-count')).toHaveText('5 of 24 pieces');
  await expect(page.locator('.rewards-note')).toBeHidden();
  const state = await rewards(page);
  expect(state.current).toMatchObject({ photoId: starters[0]!.id, round: 2 });
  expect([state.repeatNotice, state.repeatNoticeShown, state.album.length]).toEqual([false, true, starters.length]);
  expect(errors).toEqual([]);
});

test('RW24, RW27: in a second round the album keeps one finished entry each and the shelf keeps the secret', async ({ page }) => {
  await homeWith(page, secondRound(7));
  await cardReady(page);
  const first = starters[0]!;
  await expect(page.locator('.rewards-thumb')).toHaveCount(Math.min(3, starters.length - 1));
  await expect(page.locator(`.rewards-thumb img[src$="${first.file}"]`)).toHaveCount(0);
  await page.locator('.rewards-card [data-id="album"]').tap();
  await expect(page.locator('.rewards-album-item')).toHaveCount(starters.length + 1);
  await expect(page.locator('.rewards-album-item').first()).toContainText('Still to finish: 7 of 24 pieces');
  await expect(page.locator(`.rewards-album-item[data-photo="${first.id}"]`)).toContainText('Finished 02/12/2026');
});

test('RW24: an album with nothing finished says where pictures will go', async ({ page }) => {
  await home(page);
  await page.goto('./#/album');
  await expect(page.locator('.empty-note')).toHaveText('Your finished pictures will live here.');
});

test('RW32: how pieces work', async ({ page }) => {
  await home(page);
  await page.locator('.rewards-card [data-id="how-pieces-work"]').tap();
  await expect(page.getByRole('heading', { name: 'How pieces work' })).toBeVisible();
  await expect(page.locator('.rewards-how p')).toHaveCount(5);
  await expect(page.locator('.rewards-how')).toContainText('Your pieces are yours to keep. Play whenever you like.');
});

for (const [width, height] of [[1180, 820], [820, 1180], [390, 844], [1440, 900]] as const) {
  test(`no sideways scrolling and targets big enough at ${width} by ${height}`, async ({ page }, info) => {
    test.skip(info.project.name !== 'landscape', 'the sizes are set here');
    await page.setViewportSize({ width, height });
    const fits = async () => {
      await noSidewaysScroll(page);
      for (const b of await page.locator('[class*="rewards"] button:visible, .dialog-end button:visible').all()) {
        const size = (await b.boundingBox())!;
        expect(Math.min(size.width, size.height)).toBeGreaterThanOrEqual(44);
      }
    };
    await homeWith(page, stateWith(20, FEW));
    await cardReady(page);
    await fits();
    for (const screen of ['album', 'how-pieces-work']) {
      await page.goto(`./#/${screen}`);
      await expect(page.locator('.rewards-album, .rewards-how').first()).toBeVisible();
      await fits();
    }
    await page.goto('./#/');
    await cardReady(page);
    await leftGame(page);
    await endLeftGame(page);
    await fits();
    await expect(finished(page)).toBeVisible();
    await fits();
    for (const b of await finished(page).locator('button').all()) await expect(b).toBeInViewport({ ratio: 1 });
    await finished(page).locator('[data-id="carry-on"]').tap();
    await expect(page.locator('.rewards-next [data-id="carry-on"]')).toBeInViewport({ ratio: 1 });
    await fits();
  });
}
