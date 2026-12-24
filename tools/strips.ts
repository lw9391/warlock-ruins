/**
 * Saves strips of a hero's movements to shots/, for a person or a reviewer to look at: one picture
 * for each movement, with moments from left to right, seen from the side, from the front, and from
 * behind, as the player sees it.
 *
 *   npm run strips -- own            all of them
 *   npm run strips -- own run        only those whose name contains "run"
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import type { HeroName } from '../render/heroes/load.ts';
import { SCENES } from './strips/scenes.ts';

const FOLDER = 'shots';

const [, , hero = 'own', wanted = ''] = process.argv;
const scenes = SCENES.filter(({ name }) => name.includes(wanted));
if (scenes.length === 0) throw new Error(`No movement has "${wanted}" in its name`);

await mkdir(FOLDER, { recursive: true });
const server = await createServer({ server: { port: 0, hmr: false, watch: null } });
await server.listen();
const browser = await chromium.launch();
try {
  const address = server.resolvedUrls?.local[0];
  if (!address) throw new Error('The server has no address');
  const page = await browser.newPage();
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await page.goto(`${address}tools/strips/index.html`);
  await page.waitForFunction(() => window.drawStrip !== undefined, undefined, { timeout: 60_000 });
  for (const { name } of scenes) {
    const url = await page.evaluate(([who, what]) => window.drawStrip?.(who as HeroName, what), [
      hero,
      name,
    ] as const);
    const file = `${FOLDER}/${hero}-${name}.png`;
    await writeFile(file, Buffer.from(url?.split(',')[1] ?? '', 'base64'));
    console.log(file);
  }
  if (errors.length > 0) throw new Error(`Errors in the page:\n${errors.join('\n')}`);
} finally {
  await browser.close();
  await server.close();
}
