import { expect, test, type Page } from '@playwright/test';
import { collectErrors, game, openGame } from './open-game.ts';

declare global {
  interface Window {
    /** What the page asked of the graphics card. */
    warlockCard?: {
      /** What exists there, by kind. */
      readonly alive: Record<string, number>;
      /** Every draw call: what is drawn, and how many corners and copies. */
      draws: string[];
      /** Where the thing of each draw call stands, seen from the camera. Slow, so only on demand. */
      places: string[];
      watchesPlaces: boolean;
      /** How often drawing colours was switched off. */
      colourless: number;
      /** The text of every shader. */
      shaders: string[];
    };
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

/** Watches everything that goes to the graphics card, whatever Three.js says about it. */
async function watchCard(page: Page): Promise<void> {
  await page.addInitScript((kinds) => {
    const card: NonNullable<typeof window.warlockCard> = {
      alive: {},
      draws: [],
      places: [],
      watchesPlaces: false,
      colourless: 0,
      shaders: [],
    };
    window.warlockCard = card;
    const gl = WebGL2RenderingContext.prototype as unknown as Record<
      string,
      (...args: unknown[]) => unknown
    >;
    const wrap = (
      name: string,
      before: (this: WebGL2RenderingContext, ...args: unknown[]) => void,
    ): void => {
      const original = gl[name];
      if (!original) throw new Error(`WebGL has no ${name}`);
      gl[name] = function (this: WebGL2RenderingContext, ...args: unknown[]) {
        before.apply(this, args);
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
    for (const name of [
      'drawArrays',
      'drawElements',
      'drawArraysInstanced',
      'drawElementsInstanced',
    ]) {
      wrap(name, function (...args) {
        card.draws.push([name, ...args].join());
        if (!card.watchesPlaces) return;
        // Asks the card, since Three.js does not send again what a shader already has.
        const program = this.getParameter(this.CURRENT_PROGRAM) as WebGLProgram;
        const matrix = this.getUniformLocation(program, 'modelViewMatrix');
        card.places.push(matrix ? String(this.getUniform(program, matrix)) : '');
      });
    }
    wrap('colorMask', (red) => {
      if (red === false) card.colourless++;
    });
    wrap('shaderSource', (_, text) => {
      card.shaders.push(String(text));
    });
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

/** A short run usually takes 20 to 30 s. */
const LONG = 120_000;

/** How the dome of the sky is drawn. Nothing else has this number of corners. */
const SKY = 'drawElements,4,1056,';

const alive = (page: Page) => page.evaluate(() => window.warlockCard?.alive);
const draws = (page: Page) => page.evaluate(() => window.warlockCard?.draws.length ?? 0);
const cell = (page: Page, row: number, column: number) =>
  page.locator('.comparison tbody tr').nth(row).locator('td').nth(column);

test('the speed test ends with a table, stops drawing and leaves nothing behind', async ({
  page,
}) => {
  // The test browser compiles the shaders of 12 cases in software, which takes its time.
  test.slow();
  await watchCard(page);
  await openGame(page, '?test&scene=stress');
  const before = await alive(page);
  expect(before?.['Texture']).toBeGreaterThan(10);

  await addGpuTimer(page);
  const errors = collectErrors(page);
  await page.setViewportSize({ width: 1366, height: 600 });
  await page.goto('./?test&perf=compare');
  // Slow to appear while another test keeps the processor busy.
  await expect(page.locator('.progress')).toContainText('leave this page alone', {
    timeout: LONG,
  });
  await expect(page.locator('.comparison')).toBeVisible({ timeout: LONG });
  await expect(page.locator('.progress')).toHaveCount(0);
  await expect(page.locator('.comparison tbody tr')).toHaveCount(12);
  await expect(cell(page, 0, 0)).toHaveText('As it is now');
  await expect(cell(page, 0, 1)).toHaveText(/^12\.5 ms/);
  await expect(cell(page, 0, 3)).toBeEmpty();
  await expect(cell(page, 1, 3)).toHaveText(/^noise ±/);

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
  test.slow();
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const errors = collectErrors(page);
  await page.goto('./?test&perf=compare&zone=pyramid');
  // Loading the page comes first, which is slow while another test keeps the processor busy.
  await expect(page.locator('.progress')).toContainText('Without', { timeout: LONG });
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
    timeout: LONG,
  });
  await expect(cell(page, 0, 1)).toHaveText('not measured');
  await expect(page.locator('.comparison')).toContainText('1 started again');
  await expect(page.locator('.comparison tbody')).not.toContainText('hadow');

  await page.getByRole('button', { name: 'Copy as text' }).click();
  await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible();
  const text = await page.evaluate(() => navigator.clipboard.readText());
  expect(text).toContain('As it is now | not measured');
  expect(errors).toEqual([]);
});

test('every case of the speed test does what its name says', async ({ page }) => {
  const { errors } = await openGame(page, '?test&scene=stress');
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
  // One pass for the bright spots, four blurs both ways and one to join them.
  expect((await show('Without bloom')).drawCalls).toBe(now.drawCalls - 10);
  // The last pass stays, since it also maps the tones, but does nothing else.
  expect((await show('Without the finish')).drawCalls).toBe(now.drawCalls);
  expect((await show('after-effects only')).drawCalls).toBe(11);

  // The shadow map, and the warlock's two pictures of 1024 by 1024 with their smaller copies.
  const others = 32 + (2 * 4 * 4) / 3;
  expect((await show('Former grainChannels')).textureMegabytes).toBeCloseTo(
    others + (now.textureMegabytes - others) * 4,
  );
  expect((await show('Former bloomDivisor')).drawCalls).toBe(now.drawCalls + 2);
  expect((await show('Former singleLastPass')).drawCalls).toBe(now.drawCalls + 2);
  expect((await show('Former colourBytes')).bufferMegabytes).toBeGreaterThan(
    now.bufferMegabytes * 1.4,
  );
  expect((await show('Depth drawn first')).drawCalls).toBeGreaterThan(now.drawCalls * 1.3);
  expect(await show('0.7 of the size')).toMatchObject({ width: 448, height: 252 });

  // The game as it is now can be put back completely.
  expect(await show('As it is now')).toEqual(now);
  expect(errors).toEqual([]);
});

test('every setting of the speed test reaches the picture or the graphics card', async ({
  page,
}) => {
  test.slow();
  await watchCard(page);
  const { errors } = await openGame(page, '?test&scene=stress');
  const names = await game(page, 'cases');
  /** Draws a case and tells what it looks like and what was sent to the graphics card for it. */
  const show = async (part: string) => {
    const name = names.find((one) => one.includes(part));
    if (name === undefined) throw new Error(`No case has "${part}" in its name`);
    return page.evaluate(async (wanted) => {
      const [hook, card] = [window.warlockTest, window.warlockCard];
      if (!hook || !card) throw new Error('The game cannot be watched');
      card.shaders = [];
      card.watchesPlaces = true;
      card.colourless = 0;
      await hook.showCase(wanted);
      // The last picture alone.
      const { drawCalls } = hook.stats();
      return {
        picture: document.querySelector('canvas')?.toDataURL() ?? '',
        draws: card.draws.slice(-drawCalls),
        places: card.places.slice(-drawCalls),
        colourless: card.colourless,
        world: card.shaders.filter((text) => text.includes('#define GRAIN_SAMPLES')).join(''),
      };
    }, name);
  };
  const now = await show('As it is now');
  expect(now.world).toContain('#define GRAIN_SAMPLES 1');
  expect(now.world).toContain('#define SHADOW_SAMPLES 1');
  expect(now.world).not.toContain('#define USES_LIGHT_PATTERN');
  expect((await show('As it is now')).picture).toBe(now.picture);

  // These change the picture, if only a little.
  for (const part of [
    'Without sun shadows',
    'Without point lights',
    'Without stone grain',
    'Without the finish',
    'Former grainSamples',
    'Former shadowSamples',
    'Former colourBytes',
  ]) {
    expect((await show(part)).picture === now.picture, part).toBe(false);
  }
  // These save work that nobody could see.
  for (const part of [
    'Former grainChannels',
    'Former unusedLightPattern',
    'only depths',
    'Former spareDepth',
    'Depth drawn first',
  ]) {
    expect((await show(part)).picture === now.picture, part).toBe(true);
  }

  expect((await show('Without stone grain')).world).toContain('#define GRAIN_SAMPLES 0');
  expect((await show('Former grainSamples')).world).toContain('#define GRAIN_SAMPLES 3');
  expect((await show('Former shadowSamples')).world).toContain('#define SHADOW_SAMPLES 5');
  const pattern = await show('Former unusedLightPattern');
  expect(pattern.world).toContain('#define GRAIN_SAMPLES 1');
  expect(pattern.world).toContain('#define USES_LIGHT_PATTERN');
  expect(now.colourless).toBe(0);
  expect((await show('only depths')).colourless).toBeGreaterThan(0);

  // The same things in another order: the sky last, and the rest by distance.
  const former = await show('Former drawOrder');
  const withoutSky = ({ draws, places }: typeof now) =>
    places.filter((_, i) => !draws[i]?.startsWith(SKY));
  const skyAt = ({ draws }: typeof now) => draws.findIndex((draw) => draw.startsWith(SKY));
  expect(skyAt(former)).toBeGreaterThan(-1);
  expect(skyAt(now)).toBeGreaterThan(skyAt(former));
  expect(former.draws.toSorted()).toEqual(now.draws.toSorted());
  expect(withoutSky(await show('As it is now'))).toEqual(withoutSky(now));
  expect(withoutSky(former)).not.toEqual(withoutSky(now));
  expect(errors).toEqual([]);
});
