import { expect, test, type Page } from '@playwright/test';
import { game, openGame, waitTicks } from './open-game.ts';

/** The game as players open it, with the hook to look inside. */
const OPEN = '?test=start';

const screen = (page: Page) => page.locator('.screen');
const tick = async (page: Page): Promise<number> => (await game(page, 'state')).tick;

/** The name of the screen in front of the game, or null while it runs. */
const shows = (page: Page, name: string | null) =>
  name === null
    ? expect(screen(page)).toHaveCount(0)
    : expect(screen(page)).toHaveAttribute('data-name', name);

test('nothing happens before the first click, which holds the mouse', async ({ page }) => {
  const { errors } = await openGame(page, OPEN);
  await shows(page, 'start');
  await page.keyboard.press('Space');
  await page.waitForTimeout(300);
  expect(await tick(page)).toBe(0);

  await screen(page).click({ position: { x: 20, y: 20 } });
  await shows(page, null);
  expect(await page.evaluate(() => document.pointerLockElement?.id)).toBe('view');
  await waitTicks(page, 5);
  // Neither the click nor the key before it did anything.
  const { player } = await game(page, 'state');
  expect(player.doing).toBeNull();
  expect(errors).toEqual([]);
});

test('losing the mouse pauses, and a click goes on without casting', async ({ page }) => {
  await openGame(page, OPEN);
  await screen(page).click();
  await shows(page, null);
  await page.keyboard.down('KeyD');
  await waitTicks(page, 3);

  // What Esc does. Playwright's own key press does not reach the browser itself.
  await page.evaluate(() => {
    document.exitPointerLock();
  });
  await shows(page, 'paused');
  const stopped = await game(page, 'state');
  await page.keyboard.press('Space');
  await page.waitForTimeout(300);
  expect(await game(page, 'state')).toEqual(stopped);

  await screen(page).click();
  await shows(page, null);
  await waitTicks(page, 5);
  const { player } = await game(page, 'state');
  expect(player.doing).toBeNull();
  // The key was never let go.
  expect(player.x).toBeGreaterThan(stopped.player.x);
});

test('losing the focus pauses', async ({ page }) => {
  await openGame(page, OPEN);
  await screen(page).click();
  await shows(page, null);
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await shows(page, 'paused');
  await expect.poll(() => page.evaluate(() => document.pointerLockElement === null)).toBe(true);
});

test('a browser that refuses at first is asked again', async ({ page }) => {
  await openGame(page, OPEN);
  await page.evaluate(() => {
    const canvas = document.querySelector('canvas');
    if (!canvas) throw new Error('No canvas');
    const ask = canvas.requestPointerLock.bind(canvas);
    let refusals = 3;
    canvas.requestPointerLock = (options) =>
      refusals-- > 0
        ? Promise.reject(new DOMException('Too early', 'SecurityError'))
        : ask(options);
  });
  await screen(page).click();
  await shows(page, 'asking');
  await shows(page, null);
});

test('the mouse turns the view at once, and the rules follow', async ({ page }) => {
  await openGame(page, OPEN);
  await screen(page).click();
  await shows(page, null);
  await waitTicks(page, 2);
  const before = (await game(page, 'state')).camera;
  // Playwright's own mouse does not say how far it moved while it is held.
  await page.evaluate(() => {
    dispatchEvent(new MouseEvent('mousemove', { movementX: 100 }));
  });
  await waitTicks(page, 3);
  const { camera } = await game(page, 'state');
  expect(camera.yaw).toBeCloseTo(before.yaw - 0.2);
  expect(camera.pitch).toBeCloseTo(before.pitch);
});

test('settings are kept, and changing them does not start the game', async ({ page }) => {
  await openGame(page, OPEN);
  await page.getByLabel('Invert up and down').check();
  await page.getByLabel('Mouse sensitivity').fill('2');
  await page.getByLabel('Volume').fill('0.3');
  await shows(page, 'start');
  await openGame(page, OPEN);
  await expect(page.getByLabel('Invert up and down')).toBeChecked();
  await expect(page.getByLabel('Mouse sensitivity')).toHaveValue('2');
  await expect(page.getByLabel('Volume')).toHaveValue('0.3');
  const keys = await page.evaluate(() => Object.keys(localStorage));
  expect(keys).toEqual(['warlock-ruins:settings']);
});

test('letting a slider go beside it does not start the game', async ({ page }) => {
  await openGame(page, OPEN);
  const text = page.getByText('Mouse sensitivity');
  await text.scrollIntoViewIfNeeded();
  const label = await text.boundingBox();
  if (!label) throw new Error('There is no slider');
  await page.mouse.move(label.x + 5, label.y + 5);
  await page.mouse.down();
  await page.mouse.move(5, 5);
  await page.mouse.up();
  await page.waitForTimeout(200);
  await shows(page, 'start');
  // A key has no place, so it is not beside anything.
  await page.getByRole('button').press('Enter');
  await shows(page, null);
});

test('the stress scene starts by itself and has no display', async ({ page }) => {
  await page.goto('./?zone=plaza');
  await expect(page.locator('.message')).toHaveCount(0);
  await expect(screen(page)).toHaveCount(0);
  await expect(page.locator('#hud')).toBeEmpty();
});

test('the display shows health, mana, drinks, the chosen spell and its wait', async ({ page }) => {
  await openGame(page, '?test');
  const state = await game(page, 'state');
  const player = {
    ...state.player,
    ...({ health: 2, mana: state.player.maxMana / 2, healCharges: 1, spell: 'frost' } as const),
    waits: { ...state.player.waits, cast: 20 },
    waitLengths: { ...state.player.waitLengths, cast: 40 },
  };
  await game(page, 'show', { ...state, player }, [], 0.1);
  const hud = page.locator('#hud');
  await expect(hud.getByLabel(`Health 2 of ${player.maxHealth}`)).toBeVisible();
  await expect(hud.locator('.health .full')).toHaveCount(2);
  await expect(hud.getByLabel('Mana 50%')).toBeVisible();
  await expect(hud.locator('.charges .full')).toHaveCount(1);
  await expect(hud.locator('.slot.chosen')).toHaveAttribute('aria-label', 'Frost, chosen');
  await expect(hud.locator('.slot.chosen')).toHaveAttribute('style', /--wait: ?180deg/);
});
