import { expect, test, type Page } from '@playwright/test';
import { collectErrors, game, openGame } from './open-game.ts';

declare global {
  interface Window {
    /** What exists on the graphics card, by kind, and how much was drawn so far. */
    warlockCard?: { readonly alive: Record<string, number>; draws: number };
  }
}

/**
 * Not shaders: Three.js forgets those of a program that was compiled but never drawn with, here that
 * of the hidden soft shadows. The browser's garbage collector frees them.
 */
const KINDS = [
  'Buffer',
  'Framebuffer',
  'Program',
  'Renderbuffer',
  'Texture',
  'VertexArray',
] as const;

/** Counts everything that is created and freed on the graphics card, whatever Three.js says. */
async function watchCard(page: Page): Promise<void> {
  await page.addInitScript((kinds) => {
    const card = { alive: {} as Record<string, number>, draws: 0 };
    window.warlockCard = card;
    const gl = WebGL2RenderingContext.prototype as unknown as Record<
      string,
      (...args: unknown[]) => unknown
    >;
    const wrap = (name: string, before: (first: unknown) => void): void => {
      const original = gl[name];
      if (!original) throw new Error(`WebGL has no ${name}`);
      gl[name] = function (this: unknown, ...args: unknown[]) {
        before(args[0]);
        return original.apply(this, args);
      };
    };
    for (const kind of kinds) {
      card.alive[kind] = 0;
      const add = (by: number): void => {
        card.alive[kind] = (card.alive[kind] ?? 0) + by;
      };
      wrap(`create${kind}`, () => {
        add(1);
      });
      wrap(`delete${kind}`, (thing) => {
        if (thing) add(-1);
      });
    }
    for (const name of ['drawArrays', 'drawElements', 'drawElementsInstanced']) {
      wrap(name, () => {
        card.draws++;
      });
    }
  }, KINDS);
}

/** The test browser has no GPU timer. This one says that every picture took 12.5 ms. */
async function addGpuTimer(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const [available, elapsed, disjoint] = [0x8867, 0x88bf, 0x8fbb];
    const gl = WebGL2RenderingContext.prototype as unknown as Record<
      string,
      (...args: unknown[]) => unknown
    >;
    /** Answers some calls in place of the browser. */
    const answer = (name: string, fake: (...args: unknown[]) => unknown): void => {
      const original = gl[name];
      gl[name] = function (this: unknown, ...args: unknown[]) {
        const answered = fake(...args);
        return answered === undefined ? original?.apply(this, args) : answered;
      };
    };
    answer('getExtension', (name) =>
      name === 'EXT_disjoint_timer_query_webgl2'
        ? { TIME_ELAPSED_EXT: elapsed, GPU_DISJOINT_EXT: disjoint }
        : undefined,
    );
    answer('getParameter', (name) => (name === disjoint ? false : undefined));
    answer('beginQuery', () => null);
    answer('endQuery', () => null);
    answer('getQueryParameter', (_, name) => (name === available ? true : 12.5e6));
  });
}

const alive = (page: Page) => page.evaluate(() => window.warlockCard?.alive);
const draws = (page: Page) => page.evaluate(() => window.warlockCard?.draws ?? 0);
const cell = (page: Page, row: number, column: number) =>
  page.locator('.comparison tbody tr').nth(row).locator('td').nth(column);

test('the speed test ends with a table, stops drawing and leaves nothing behind', async ({
  page,
}) => {
  await watchCard(page);
  await openGame(page, '?test');
  const before = await alive(page);
  expect(before?.['Texture']).toBeGreaterThan(10);

  await addGpuTimer(page);
  const errors = collectErrors(page);
  await page.setViewportSize({ width: 1366, height: 600 });
  await page.goto('./?test&perf=compare');
  await expect(page.locator('.progress')).toContainText('leave this page alone');
  await expect(page.locator('.comparison')).toBeVisible({ timeout: 45_000 });
  await expect(page.locator('.progress')).toHaveCount(0);
  await expect(page.locator('.comparison tbody tr')).toHaveCount(22);
  await expect(cell(page, 0, 0)).toHaveText('As it is now');
  await expect(cell(page, 0, 1)).toHaveText(/^12\.5 ms/);
  await expect(cell(page, 0, 3)).toBeEmpty();
  await expect(cell(page, 1, 3)).toHaveText('within noise');

  // Everything fits into the window without scrolling, so that one screenshot shows it.
  const table = page.locator('.comparison');
  expect(await table.evaluate((box) => box.scrollHeight <= box.clientHeight)).toBe(true);
  expect(await table.evaluate((box) => box.scrollWidth <= box.clientWidth)).toBe(true);

  const drawn = await draws(page);
  await page.waitForTimeout(500);
  expect(await draws(page)).toBe(drawn);
  expect(await alive(page)).toEqual(before);
  expect(errors).toEqual([]);
});

test('without a GPU timer the table says what frame times cannot show', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const errors = collectErrors(page);
  await page.goto('./?test&perf=compare&zone=pyramid');
  await expect(page.locator('.progress')).toContainText('Without');
  // Another window comes to the front, such as the one for screenshots.
  await page.evaluate(() => {
    document.hasFocus = () => false;
    dispatchEvent(new Event('blur'));
  });
  await expect(page.locator('.progress')).toContainText('The test is waiting');
  await page.evaluate(() => {
    document.hasFocus = () => true;
    dispatchEvent(new Event('focus'));
  });
  await expect(page.locator('.comparison')).toContainText('one refresh of the screen', {
    timeout: 45_000,
  });
  await expect(cell(page, 0, 1)).toHaveText('no timer');
  await expect(page.locator('.comparison')).toContainText('1 started again');
  await expect(page.locator('.comparison tbody')).not.toContainText('hadow');

  await page.getByRole('button', { name: 'Copy as text' }).click();
  await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible();
  const text = await page.evaluate(() => navigator.clipboard.readText());
  expect(text).toContain('As it is now | no timer');
  expect(errors).toEqual([]);
});

test('every case of the speed test does what its name says', async ({ page }) => {
  const { errors } = await openGame(page, '?test');
  const names = await game(page, 'cases');
  const show = async (part: string) => {
    const name = names.find((one) => one.includes(part));
    if (name === undefined) throw new Error(`No case has "${part}" in its name`);
    await game(page, 'showCase', name);
    return game(page, 'stats');
  };
  const now = await show('As it is now');

  const noShadows = await show('Without sun shadows');
  expect(noShadows.triangles).toBeLessThan(now.triangles * 0.6);
  expect(noShadows.textureMegabytes).toBeCloseTo(now.textureMegabytes - 32);
  // One pass for the bright spots, five blurs both ways, one to join them and one to add them.
  expect((await show('Without bloom')).drawCalls).toBe(now.drawCalls - 13);
  expect((await show('Without the finish')).drawCalls).toBe(now.drawCalls - 1);
  expect((await show('after-effects only')).drawCalls).toBe(15);

  expect((await show('1 colour channel')).textureMegabytes).toBeCloseTo(
    32 + (now.textureMegabytes - 32) / 4,
  );
  expect((await show('quarter of the size')).drawCalls).toBe(now.drawCalls - 2);
  expect((await show('in one pass')).drawCalls).toBe(now.drawCalls - 2);
  expect((await show('without depth buffers')).bufferMegabytes).toBeLessThan(now.bufferMegabytes);
  expect((await show('Colours in 4 bytes')).bufferMegabytes).toBeLessThan(
    now.bufferMegabytes * 0.7,
  );
  expect((await show('Depth drawn first')).drawCalls).toBeGreaterThan(now.drawCalls * 1.3);
  expect(await show('0.7 of the size')).toMatchObject({ width: 448, height: 252 });

  // The game as it is now can be put back completely.
  expect(await show('As it is now')).toEqual(now);
  expect(errors).toEqual([]);
});
