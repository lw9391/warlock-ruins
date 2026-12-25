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

for (const place of ['limestone', 'day', 'dark', 'basalt'] as const) {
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
      expect(change).toBeGreaterThan(12);
      expect(clearly).toBeGreaterThan(0.35);
      // Some shards add light and some take it, so it stands out from a wall as bright as they are.
      expect(clearly - darker).toBeGreaterThan(0.08);
      if (place === 'limestone' || place === 'day') expect(darker).toBeGreaterThan(0.15);
    }
    expect(errors).toEqual([]);
  });
}

test('nothing of a dead wraith is drawn under the floor', async ({ page }) => {
  await open(page);
  for (const seconds of [0.5, 0.6, 0.75, 1.5]) {
    expect(await page.evaluate((after) => window.pixelsUnderFloor?.(after), seconds)).toBe(0);
  }
});
