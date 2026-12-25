/**
 * Saves the wraith's movements to shots/, for a person or a reviewer to look at, drawn with the
 * game's own after-effects. A strip shows one movement, with moments from left to right, seen from
 * the side, the front, the back and from where the player's camera stands.
 *
 *   npm run strips:wraith                          all strips
 *   npm run strips:wraith -- windup                only those whose name contains "windup"
 *   npm run strips:wraith -- windup front,close    some views of it, or one with twelve moments
 *                                                  (side, front, back, player, above, close,
 *                                                  hood, hem, heap)
 *   npm run strips:wraith -- windup front 0.05     with so many seconds between two moments
 *   npm run strips:wraith -- windup front 0.05 dark    in the dark of the pyramid; or before
 *                                                  one stone: limestone, worn, basalt
 *   npm run strips:wraith -- film                  the film (needs ffmpeg)
 *   npm run strips:wraith -- film 0 150            only so many pictures of it, from one on
 *   npm run strips:wraith -- time                  milliseconds of one update
 */
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium, type Page } from '@playwright/test';
import { createServer } from 'vite';
import type { Place, View } from './wraith-strips/page.ts';
import { SCENES } from './wraith-strips/scenes.ts';

const FOLDER = 'shots';
const VIEWS: readonly View[] = ['side', 'front', 'back', 'player'];
const [, , wanted = '', second, third, fourth] = process.argv;

const bytes = (url: string): Buffer => Buffer.from(url.split(',')[1] ?? '', 'base64');

async function strips(page: Page): Promise<void> {
  const exact = SCENES.filter(({ name }) => name === wanted);
  const scenes = exact.length > 0 ? exact : SCENES.filter(({ name }) => name.includes(wanted));
  if (scenes.length === 0) throw new Error(`No movement has "${wanted}" in its name`);
  const views = second === undefined ? VIEWS : (second.split(',') as View[]);
  const place = (fourth ?? 'day') as Place;
  for (const { name } of scenes) {
    const url = await page.evaluate((order) => window.drawWraith?.(order), {
      name,
      views,
      place,
      ...(views.length === 1 ? { pictures: 12, across: 4 } : { pictures: 6 }),
      ...(third !== undefined && { every: Number(third) }),
    });
    const only = second === undefined ? '' : `-${views.join('-')}`;
    const file = `${FOLDER}/wraith-${name}${only}${place === 'day' ? '' : `-${place}`}.png`;
    await writeFile(file, bytes(url ?? ''));
    console.log(file);
  }
}

async function film(page: Page): Promise<void> {
  const [from, most] = [Number(second ?? 0), Number(third ?? Infinity)];
  const file = `${FOLDER}/wraith-fight${second === undefined ? '' : `-${from}`}.mp4`;
  const input = '-f image2pipe -framerate 30 -c:v mjpeg -i -';
  const output = '-c:v libx264 -pix_fmt yuv420p -crf 20 -movflags +faststart';
  const args = `-y -loglevel error ${input} ${output}`.split(' ');
  const maker = spawn('ffmpeg', [...args, file], { stdio: ['pipe', 'inherit', 'inherit'] });
  await page.evaluate((count) => window.skipFilm?.(count), from);
  for (let done = 0; done < most;) {
    const count = Math.min(10, most - done);
    const pictures = await page.evaluate((n) => window.drawFilm?.(n) ?? [], count);
    if (pictures.length === 0) break;
    for (const picture of pictures) maker.stdin.write(bytes(picture));
    done += pictures.length;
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
  await page.goto(`${address}tools/wraith-strips/index.html`);
  await page.waitForFunction(() => window.drawWraith !== undefined, undefined, { timeout: 60_000 });
  if (wanted === 'film') await film(page);
  else if (wanted === 'time') console.log(await page.evaluate(() => window.timeUpdates?.()));
  else await strips(page);
  if (errors.length > 0) throw new Error(`Errors in the page:\n${errors.join('\n')}`);
} finally {
  await browser.close();
  await server.close();
}
