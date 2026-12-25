import { expect, test } from '@playwright/test';
import { game, openGame } from './open-game.ts';

test('without ?hero= nothing of the bodies being compared is downloaded', async ({ page }) => {
  const files: string[] = [];
  page.on('request', (request) => files.push(new URL(request.url()).pathname));
  await openGame(page, '?test');
  expect(files.filter((file) => /heroes|load-/.test(file))).toEqual([]);
  const models = files.filter((file) => file.endsWith('.glb')).map((file) => file.split('/').pop());
  expect(models.sort()).toEqual(['jaguar.glb', 'warlock.glb']);
});

for (const hero of ['own', 'makehuman', 'quaternius']) {
  test(`${hero} is drawn with its pictures, within the limits of the trial`, async ({ page }) => {
    const { errors } = await openGame(page, `?test&hero=${hero}`);
    for (const camera of ['play', 'overview', 'warlock'] as const) {
      await game(page, 'photograph', camera);
      const stats = await game(page, 'stats');
      expect(stats.drawCalls, camera).toBeLessThanOrEqual(150);
      // ART_DIRECTION, section 8: what the trial may add to the 350,000.
      expect(stats.triangles, camera).toBeLessThanOrEqual(355_000);
      expect(stats.textureMegabytes, camera).toBeLessThanOrEqual(128);
    }
    // Two pictures of 1024 by 1024, with their smaller copies.
    const { textureMegabytes } = await game(page, 'stats');
    await openGame(page, '?test&scene=stress');
    const without = (await game(page, 'stats')).textureMegabytes;
    expect(textureMegabytes - without).toBeCloseTo((2 * 4 * 4) / 3, 1);
    expect(errors).toEqual([]);
  });
}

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
  // The rules may be a few ticks behind the picture, and use no press while a roll lasts.
  await expect.poll(async () => (await game(page, 'state')).player.doing).toBeNull();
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
