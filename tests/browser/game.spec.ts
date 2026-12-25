import { expect, test } from '@playwright/test';
import { game, openGame, waitTicks } from './open-game.ts';

test('the built game starts without errors and keeps running', async ({ page }) => {
  const { errors } = await openGame(page, '?test');
  await waitTicks(page, 20);
  await expect(page).toHaveTitle(/\S/);
  await expect(page.locator('.message')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a script moves the player by whole ticks', async ({ page }) => {
  await openGame(page, '?test');
  const script = Array.from({ length: 30 }, () => ({ moveForward: 1 }));
  const start = await game(page, 'state');
  const { player } = await game(page, 'play', script);
  // Half a second at 5 m/s, forwards, seen right after the last tick.
  expect(player.z).toBeCloseTo(start.player.z - 2.5);
  expect(player.x).toBeCloseTo(start.player.x);
  expect(player.speed).toBeCloseTo(5);
});

test('stairs are climbed in the built game', async ({ page }) => {
  await openGame(page, '?test');
  const east = (ticks: number) => Array.from({ length: ticks }, () => ({ moveRight: 1 }));
  // The stairs of 0.2 m lie to the right of where the player starts.
  const { player } = await game(page, 'play', east(140));
  expect(player.x).toBeGreaterThan(11);
  expect(player.y).toBeCloseTo(1.2);
});

test('only measuring and comparing open the stress scene', async ({ page }) => {
  await openGame(page, '?test');
  expect((await game(page, 'state')).monsters).toHaveLength(1);
  for (const query of ['?test&zone=pyramid', '?test&perf', '?test&scene=stress']) {
    await openGame(page, query);
    const { monsters, player } = await game(page, 'state');
    expect(monsters, query).toHaveLength(0);
    expect(player, query).toMatchObject({ x: 0, y: 0, z: 0 });
  }
});

test('a made-up state can be looked at', async ({ page }) => {
  await openGame(page, '?test');
  const state = await game(page, 'state');
  const doing = { kind: 'roll', tick: 4, length: 36, yaw: 0, spell: null } as const;
  const player = { ...state.player, x: 5, z: -3, doing };
  await game(
    page,
    'show',
    { ...state, player },
    [{ type: 'rolled', tick: 1, yaw: 0, backwards: false }],
    0.1,
  );
  expect(await game(page, 'drawn')).toMatchObject({
    shown: { x: 5, z: -3 },
    movement: expect.stringMatching(/^roll/),
  });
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

test('the picture lies between two ticks', async ({ page }) => {
  await openGame(page, '?test');
  await page.keyboard.down('KeyD');
  await page.waitForFunction(() => {
    const drawn = window.warlockTest?.drawn();
    return drawn && drawn.previous.x < drawn.shown.x && drawn.shown.x < drawn.current.x;
  });
});

for (const [how, key, movement] of [
  ['backwards when standing', null, 'roll-back'],
  ['forwards when walking', 'KeyW', 'roll'],
] as const) {
  test(`pressing Space shows a roll ${how}`, async ({ page }) => {
    await openGame(page, '?test');
    if (key) {
      await page.keyboard.down(key);
      await waitTicks(page, 20);
    }
    await page.keyboard.press('Space');
    await page.waitForFunction((name) => window.warlockTest?.drawn().movement === name, movement);
  });
}

test('the picture follows the size of the window, also while the game is held', async ({
  page,
}) => {
  await openGame(page, '?test&scene=stress');
  await game(page, 'photograph', 'start');
  await page.setViewportSize({ width: 800, height: 400 });
  await expect.poll(() => game(page, 'stats')).toMatchObject({ width: 800, height: 400 });
  // An empty picture takes about 2 KB.
  expect((await page.screenshot()).length).toBeGreaterThan(50_000);
});

test.describe('on a page that is zoomed out', () => {
  test.use({ deviceScaleFactor: 0.5 });

  test('no more pixels are drawn than the screen shows', async ({ page }) => {
    await openGame(page, '?test');
    expect(await game(page, 'stats')).toMatchObject({ width: 320, height: 180 });
  });
});

test('a file that does not load is not blamed on the browser', async ({ page }) => {
  await page.route('**/*.glb', (route) => route.abort());
  await page.goto('./');
  await expect(page.locator('.message p')).toHaveText(/reload the page/);
});

test('a browser without WebGL 2 is told so', async ({ page }) => {
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null;
  });
  await page.goto('./');
  await expect(page.locator('.message p')).toHaveText(/WebGL 2/);
});

test('?perf measures at 1920 by 1080, whatever the size of the window', async ({ page }) => {
  await openGame(page, '?test&perf');
  const row = (name: string) => page.locator('.perf div', { hasText: name }).locator('dd');
  await expect(row('Picture')).toHaveText('1920 × 1080', { timeout: 45_000 });
  await expect(row('Frame time')).toHaveText(/^[\d,.]+ ms$/);
  await expect(row('Draw calls')).toHaveText(/^\d+$/);
  await expect(row('Triangles')).toHaveText(/^\d+,\d+$/);
});
