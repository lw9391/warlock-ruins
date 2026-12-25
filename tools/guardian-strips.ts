/**
 * Saves the guardian's movements to shots/, for a person or a reviewer to look at. A strip shows one
 * movement, with moments from left to right, seen from the side, the front, the back and from where
 * the player's camera stands. The film shows every phase in one go, as in a fight.
 *
 *   npm run strips:guardian                      all strips
 *   npm run strips:guardian -- slam            only those whose name contains "slam"
 *   npm run strips:guardian -- slam side       one view of it, twelve moments in lines of three
 *   npm run strips:guardian -- film              the film (needs ffmpeg)
 */
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium, type Page } from '@playwright/test';
import { createServer } from 'vite';
import type { View } from './guardian-strips/page.ts';
import { SCENES } from './guardian-strips/scenes.ts';

const FOLDER = 'shots';
const VIEWS: readonly View[] = ['side', 'front', 'player'];
/** Only when asked for by name. */
const MORE: readonly View[] = ['back', 'near', 'face', 'fire'];
const [, , wanted = '', only] = process.argv;

const bytes = (url: string): Buffer => Buffer.from(url.split(',')[1] ?? '', 'base64');

async function strips(page: Page): Promise<void> {
  const scenes = SCENES.filter(({ name }) => name.includes(wanted));
  if (scenes.length === 0) throw new Error(`No movement has "${wanted}" in its name`);
  const views = only === undefined ? VIEWS : [...VIEWS, ...MORE].filter((view) => view === only);
  for (const { name } of scenes) {
    const pictures = views.length === 1 ? 12 : 6;
    const url = await page.evaluate(
      ([what, from, count]) => window.drawGuardian?.(what, from, count),
      [name, views, pictures] as const,
    );
    const file = `${FOLDER}/guardian-${name}${only === undefined ? '' : `-${only}`}.png`;
    await writeFile(file, bytes(url ?? ''));
    console.log(file);
  }
}

async function film(page: Page): Promise<void> {
  const file = `${FOLDER}/guardian-fight.mp4`;
  const input = '-f image2pipe -framerate 30 -c:v mjpeg -i -';
  const output = '-c:v libx264 -pix_fmt yuv420p -crf 21 -movflags +faststart';
  const args = `-y -loglevel error ${input} ${output}`.split(' ');
  const maker = spawn('ffmpeg', [...args, file], { stdio: ['pipe', 'inherit', 'inherit'] });
  for (;;) {
    const pictures = await page.evaluate(() => window.drawFilm?.(15) ?? []);
    if (pictures.length === 0) break;
    for (const picture of pictures) maker.stdin.write(bytes(picture));
  }
  maker.stdin.end();
  await once(maker, 'close');
  console.log(file);
}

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
  await page.goto(`${address}tools/guardian-strips/index.html`);
  await page.waitForFunction(() => window.drawGuardian !== undefined, undefined, {
    timeout: 60_000,
  });
  await (wanted === 'film' ? film(page) : strips(page));
  if (errors.length > 0) throw new Error(`Errors in the page:\n${errors.join('\n')}`);
} finally {
  await browser.close();
  await server.close();
}
