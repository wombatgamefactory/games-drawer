// The development page that shows the parts for games against computer players.
import { expect, test } from '@playwright/test';
import { settled, watchForErrors } from '../helpers/app';

test('a toy game against three computer players runs to its end', async ({ page }) => {
  const errors = watchForErrors(page);
  await page.goto('./dev/table.html');
  for (let trick = 0; trick < 5; trick++) {
    await expect(page.locator('.prompt')).toHaveText('Your turn: play a card');
    await settled(page);
    await page.locator('.card[data-pile="south"]').first().tap();
  }
  await expect(page.locator('#demo-status')).toHaveText(/finished: (won|natural)/);
  expect(errors).toEqual([]);
});
