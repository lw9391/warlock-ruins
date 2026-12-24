import { expect, test } from '@playwright/test';
import { game, openGame } from './open-game.ts';

test('without ?hero= nothing of the bodies being compared is downloaded', async ({ page }) => {
  const files: string[] = [];
  page.on('request', (request) => files.push(new URL(request.url()).pathname));
  await openGame(page, '?test');
  expect(files.filter((file) => /heroes|load-/.test(file))).toEqual([]);
  expect(files.filter((file) => file.endsWith('.glb'))).toHaveLength(1);
});

test('?hero= plays, casts on the run and rolls', async ({ page }) => {
  // The clips' own skeleton will do as a body, so that this does not wait for the real ones.
  await page.route('**/heroes/own.glb', (route) =>
    route.fulfill({ path: 'public/assets/characters/heroes/motion.glb' }),
  );
  const { errors } = await openGame(page, '?test&hero=own');
  const running = Array.from({ length: 20 }, () => ({ moveForward: 1 }));
  await game(page, 'play', running);
  const shown = (movement: string) =>
    page.waitForFunction((name) => window.warlockTest?.drawn().movement === name, movement);
  await page.keyboard.down('KeyW');
  await shown('run');
  await page.keyboard.press('Space');
  await shown('roll');
  await page.keyboard.up('KeyW');
  await shown('idle');
  // Both keys in the same tick: ahead, not backwards.
  // Watched from the start, because the roll can be over before a slow browser ends the script.
  const rolled = shown('roll');
  await game(page, 'play', [{ moveForward: 1, pressed: ['roll'] }, ...running]);
  await rolled;
  await shown('idle');
  await game(page, 'poseWarlock', 'run+cast', 0.4);
  await game(page, 'photograph', 'warlock');
  expect(errors).toEqual([]);
});

for (const file of ['own', 'motion']) {
  test(`a missing ${file}.glb gives the normal message`, async ({ page }) => {
    await page.route('**/heroes/*.glb', (route) =>
      route.request().url().endsWith(`${file}.glb`)
        ? route.fulfill({ status: 404 })
        : route.fulfill({ path: 'public/assets/characters/heroes/motion.glb' }),
    );
    await page.goto('./?hero=own');
    await expect(page.locator('.message p')).toHaveText(/reload the page/);
  });
}
