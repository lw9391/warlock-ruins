/**
 * Saves screenshots of the built game to shots/, for a person or a reviewer to look at.
 *
 *   npm run shots              all of them
 *   npm run shots -- plaza     only those whose name contains "plaza"
 *   npm run shots -- plaza own the same with another body of the warlock (`?hero=own`)
 *   npm run shots -- fight     the made-up moments of tools/moments.ts, with the display
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium, type Browser, type Page } from '@playwright/test';
import { preview } from 'vite';
import type { TestHook } from '../app/test-hook.ts';
import { framesOf, MOMENTS, type Moment } from './moments.ts';

const FOLDER = 'shots';
const [, , wanted = '', hero = ''] = process.argv;
const SIZE = { width: 1280, height: 720 };

interface Shot {
  readonly name: string;
  /** Of the stress scene, or null for the game's room. */
  readonly zone: string | null;
  readonly camera: Parameters<TestHook['photograph']>[0];
  /** The warlock's movement and the moment in it. */
  readonly pose?: readonly [clip: string, seconds: number];
}

const SHOTS: readonly Shot[] = [
  { name: 'room-play', zone: null, camera: 'play' },
  { name: 'room-above', zone: null, camera: 'room' },
  { name: 'plaza-play', zone: 'plaza', camera: 'play' },
  { name: 'plaza-start', zone: 'plaza', camera: 'start' },
  { name: 'plaza-overview', zone: 'plaza', camera: 'overview' },
  { name: 'plaza-jaguar', zone: 'plaza', camera: 'jaguar' },
  { name: 'jungle-start', zone: 'jungle', camera: 'start' },
  { name: 'cenote-start', zone: 'cenote', camera: 'start' },
  { name: 'pyramid-start', zone: 'pyramid', camera: 'start' },
  ...(
    [
      ['idle', 0.4],
      ['run', 0.2],
      ['roll', 0.2],
      ['ember', 0.4],
      ['force', 0.47],
      ['frost', 0.62],
      ['sight', 1.1],
      ['heal', 0.95],
      ['hit', 0.2],
      ['death', 0.8],
    ] as const
  ).map((pose) => ({
    name: `warlock-${pose[0]}`,
    zone: 'plaza',
    camera: 'warlock' as const,
    pose,
  })),
];

/** Shaders that do not compile only say so in the console. */
function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  return errors;
}

/** Takes the shots of one zone or of the room, all from one page. */
async function photographZone(
  browser: Browser,
  address: string,
  shots: readonly Shot[],
): Promise<void> {
  const page = await browser.newPage({ viewport: SIZE });
  const errors = collectErrors(page);
  const zone = shots[0]?.zone;
  await page.goto(`${address}?test&${zone ? `zone=${zone}` : 'scene=room'}&hero=${hero}`);
  await page.waitForFunction(() => window.warlockTest !== undefined, undefined, {
    timeout: 60_000,
  });
  for (const { name, camera, pose } of shots) {
    // Read the picture in the same task that draws it: a canvas is emptied after it is shown.
    const picture = await page.evaluate(
      ([wantedCamera, wantedPose]) => {
        const hook = window.warlockTest;
        if (!hook) throw new Error('The test hook is gone');
        hook.poseWarlock(...(wantedPose ?? (['idle', 0.4] as const)));
        hook.photograph(wantedCamera);
        const canvas = document.querySelector('canvas');
        return { url: canvas?.toDataURL('image/png') ?? '', stats: hook.stats() };
      },
      [camera, pose] as const,
    );
    const file = `${FOLDER}/${hero && `${hero}-`}${name}.png`;
    await writeFile(file, Buffer.from(picture.url.split(',')[1] ?? '', 'base64'));
    const { drawCalls, triangles, textureMegabytes } = picture.stats;
    console.log(
      `${file}: ${drawCalls} draw calls, ${triangles} triangles, ${Math.round(textureMegabytes)} MB`,
    );
  }
  await page.close();
  if (errors.length > 0) throw new Error(`Errors in the page:\n${errors.join('\n')}`);
}

/** Plays the moments one after another, each from a page of its own. */
async function photographMoments(
  browser: Browser,
  address: string,
  moments: readonly Moment[],
): Promise<void> {
  const page = await browser.newPage({ viewport: SIZE });
  const errors = collectErrors(page);
  for (const moment of moments) {
    // A new page, so that nothing is left of the moment before.
    await page.goto(`${address}?test&scene=room&hero=${hero}`);
    await page.waitForFunction(() => window.warlockTest !== undefined);
    const start = await page.evaluate(() => window.warlockTest?.state());
    if (!start) throw new Error('The test hook is gone');
    const stats = await page.evaluate(
      ([frames, pitch]) => {
        const hook = window.warlockTest;
        if (!hook) throw new Error('The test hook is gone');
        for (const [state, events, seconds] of frames) {
          hook.show(hook.look(state, frames[0]?.[0].player.yaw ?? 0, pitch), events, seconds);
        }
        return hook.stats();
      },
      [framesOf(moment, start), moment.pitch ?? 0] as const,
    );
    const file = `${FOLDER}/${hero && `${hero}-`}fight-${moment.name}.png`;
    // Of the page, since the display is no part of the canvas.
    await page.screenshot({ path: file, animations: 'disabled' });
    console.log(`${file}: ${stats.drawCalls} draw calls, ${stats.triangles} triangles`);
  }
  await page.close();
  if (errors.length > 0) throw new Error(`Errors in the page:\n${errors.join('\n')}`);
}

const shots = SHOTS.filter(({ name }) => name.includes(wanted));
const moments = MOMENTS.filter(({ name }) => `fight-${name}`.includes(wanted));
if (shots.length + moments.length === 0) throw new Error(`No shot has "${wanted}" in its name`);

await mkdir(FOLDER, { recursive: true });
const server = await preview({ preview: { port: 0, open: false } });
const browser = await chromium.launch();
try {
  const address = server.resolvedUrls?.local[0];
  if (!address) throw new Error('The preview server has no address');
  const zones = Map.groupBy(shots, ({ zone }) => zone);
  await Promise.all([...zones.values()].map((list) => photographZone(browser, address, list)));
  await photographMoments(browser, address, moments);
} finally {
  await browser.close();
  await server.close();
}
