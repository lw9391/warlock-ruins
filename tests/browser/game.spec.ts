import { expect, test } from '@playwright/test';
import { game, openGame, waitTicks } from './open-game.ts';

test('the built game starts without errors and keeps running', async ({ page }) => {
  const { errors } = await openGame(page, '?test');
  await waitTicks(page, 20);
  await expect(page).toHaveTitle('Warlock Ruins');
  await expect(page.locator('.message')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a script moves the player by whole ticks', async ({ page }) => {
  await openGame(page, '?test');
  const script = Array.from({ length: 30 }, () => ({ moveForward: 1 }));
  const { player } = await game(page, 'play', script);
  // Half a second at 5 m/s, forwards.
  expect(player.z).toBeCloseTo(-2.5);
  expect(player.x).toBeCloseTo(0);
});

test('the keyboard moves the player, and letting go stops them', async ({ page }) => {
  await openGame(page, '?test');
  await page.keyboard.down('KeyD');
  await expect.poll(async () => (await game(page, 'state')).player.x).toBeGreaterThan(0.5);
  await page.keyboard.up('KeyD');
  await waitTicks(page, 2);
  const stopped = await game(page, 'state');
  await waitTicks(page, 10);
  expect((await game(page, 'state')).player).toEqual(stopped.player);
});

test('?perf measures at 1920 by 1080, whatever the size of the window', async ({ page }) => {
  await openGame(page, '?test&perf');
  const row = (name: string) => page.locator('.perf div', { hasText: name }).locator('dd');
  await expect(row('Picture')).toHaveText('1920 × 1080', { timeout: 45_000 });
  await expect(row('Frame time')).toHaveText(/^[\d,.]+ ms$/);
  await expect(row('Draw calls')).toHaveText(/^\d+$/);
  await expect(row('Triangles')).toHaveText(/^\d+,\d+$/);
});
