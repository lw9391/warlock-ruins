import { expect, test, type Page } from '@playwright/test';
import { createServer, type ViteDevServer } from 'vite';
import type { Look } from '../../tools/wraith-strips/page.ts';
import { collectErrors } from './open-game.ts';

// The wraith's shaders decide what can be seen of it, and only a picture can tell whether they do.
// No room of the game has one yet, so this looks at the page that draws its strips.

let server: ViteDevServer;
test.beforeAll(async () => {
  server = await createServer({ server: { port: 0, hmr: false, watch: null }, logLevel: 'error' });
  await server.listen();
});
test.afterAll(async () => {
  await server.close();
});

async function open(page: Page): Promise<{ readonly errors: string[] }> {
  const errors = collectErrors(page);
  await page.goto(`${server.resolvedUrls?.local[0] ?? ''}tools/wraith-strips/index.html`);
  await page.waitForFunction(() => window.measureWraith !== undefined);
  return { errors };
}

const measure = async (page: Page, look: Look) => {
  const seen = await page.evaluate((order) => window.measureWraith?.(order), look);
  if (!seen) throw new Error('Nothing was measured');
  expect(seen.pixels).toBeGreaterThan(5000);
  return seen;
};

const idle = { parts: [{ phase: 'idle', length: 9 }], revealed: 0 } as const;
const windup = {
  parts: [
    { phase: 'approach', length: 1 },
    { phase: 'windup', length: 0.7 },
  ],
  revealed: 0,
} as const;

for (const place of ['limestone', 'day', 'worn', 'dark', 'basalt'] as const) {
  test(`before ${place} an unseen wraith is a hint, and its windup is clear`, async ({ page }) => {
    const { errors } = await open(page);
    for (const seconds of [2, 3.3]) {
      const { change, clearly } = await measure(page, { ...idle, place, seconds });
      expect(change).toBeGreaterThan(0.3);
      expect(change).toBeLessThan(6);
      expect(clearly).toBeLessThan(0.1);
    }
    for (const seconds of [0.15, 0.4, 0.68]) {
      const { change, clearly, darker } = await measure(page, { ...windup, place, seconds });
      if (place === 'worn') {
        // Neither lighter nor darker than its haze, so only its shards and its outline show it.
        expect(change).toBeGreaterThan(9);
        expect(clearly).toBeGreaterThan(0.35);
        continue;
      }
      expect(change).toBeGreaterThan(13);
      // It darkens bright stone and lightens dark stone: the same way everywhere, so it is calm.
      const bright = place === 'limestone' || place === 'day';
      expect(bright ? darker : clearly - darker).toBeGreaterThan(0.35);
    }
    expect(errors).toEqual([]);
  });
}

// Quick flicker can bring on a seizure.
for (const place of ['limestone', 'basalt'] as const) {
  test(`before ${place} the windup of an unseen wraith is calm`, async ({ page }) => {
    test.slow();
    await open(page);
    const often = async (revealed: number, of: 'flashes' | 'shimmer') => {
      const order = { place, revealed, of };
      const seen = await page.evaluate((watch) => window.measureFlashes?.(watch), order);
      expect(seen?.pixels).toBeGreaterThan(20_000);
      return seen?.often ?? 1;
    };
    // Its movement alone lets some pixels flash, but never more than when all of it can be seen.
    expect(await often(0, 'flashes')).toBeLessThan((await often(1, 'flashes')) + 0.003);
    // Held still, each shard changes once at most.
    expect(await often(0, 'shimmer')).toBeLessThan(0.18);
  });
}

test('its eyes warn from the front, and are never black holes or a second face', async ({
  page,
}) => {
  await open(page);
  const strike = { phase: 'strike', length: 0.25 } as const;
  const eyes = async (
    view: 'close' | 'hood',
    revealed: number,
    seconds: number,
    struck = false,
  ) => {
    const parts = struck ? [...windup.parts, strike] : windup.parts;
    const order = { place: 'limestone', view, revealed, parts, seconds } as const;
    const seen = await page.evaluate((look) => window.measureEyes?.(look), order);
    if (!seen) throw new Error('Nothing was measured');
    return seen;
  };
  for (const seconds of [0.2, 0.4, 0.68]) {
    for (const revealed of [0, 1]) {
      expect((await eyes('close', revealed, seconds)).red).toBeGreaterThan(150);
      expect((await eyes('hood', revealed, seconds)).red).toBeLessThan(30);
    }
    expect((await eyes('hood', 0, seconds)).black).toBeLessThan(250);
  }
  // Their red is gone before the shimmer is. A few drifting shards may be dark.
  for (const seconds of [0.07, 0.1, 0.12]) {
    const { red, black } = await eyes('close', 0, seconds, true);
    expect(red).toBe(0);
    expect(black).toBeLessThan(250);
  }
});

test('nothing of a dead wraith is drawn under the floor', async ({ page }) => {
  await open(page);
  for (const seconds of [0.5, 0.6, 0.75, 1.5]) {
    expect(await page.evaluate((after) => window.pixelsUnderFloor?.(after), seconds)).toBe(0);
  }
});
