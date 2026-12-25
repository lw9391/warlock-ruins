import { expect, test, type Page } from '@playwright/test';
import type { NewEvent } from '../../game/events.ts';
import { game, openGame } from './open-game.ts';

declare global {
  interface Window {
    /** Listens to everything that goes to the loudspeakers. */
    ear?: AnalyserNode;
    /** Where each sound that was played comes from, or null for one without a place. */
    places?: ({ x: number; z: number } | null)[];
  }
}

/** Puts an ear in front of the loudspeakers, before the page makes any sound. */
async function listen(page: Page): Promise<void> {
  await page.addInitScript(() => {
    // eslint-disable-next-line @typescript-eslint/unbound-method -- it is called on a node below
    const connect = AudioNode.prototype.connect as (this: AudioNode, to: AudioNode) => AudioNode;
    AudioNode.prototype.connect = function (this: AudioNode, to: AudioNode) {
      if (to instanceof AudioDestinationNode) {
        window.ear ??= new AnalyserNode(this.context, { fftSize: 32768 });
        connect.call(this, window.ear);
      }
      if (this instanceof AudioBufferSourceNode) {
        const place =
          to instanceof PannerNode ? { x: to.positionX.value, z: to.positionZ.value } : null;
        window.places?.push(place);
      }
      return connect.call(this, to);
    } as typeof AudioNode.prototype.connect;
  });
}

const context = (page: Page) => page.evaluate(() => window.ear?.context.state ?? 'none');
/** The loudest sample of the last moment. */
const level = (page: Page) =>
  page.evaluate(() => {
    if (!window.ear) return 0;
    const samples = new Float32Array(window.ear.fftSize);
    window.ear.getFloatTimeDomainData(samples);
    return samples.reduce((most, sample) => Math.max(most, Math.abs(sample)), 0);
  });

test('sound begins with the first click, and stops during a pause', async ({ page }) => {
  await listen(page);
  const { errors } = await openGame(page, '?test=start');
  expect(await context(page)).toBe('none');
  await page.mouse.click(320, 60);
  await expect.poll(() => context(page)).toBe('running');
  // Sight is the longest sound that needs nothing to aim at.
  await game(page, 'play', [{ pressed: ['sight'] }]);
  await expect.poll(() => level(page)).toBeGreaterThan(0.01);
  await page.evaluate(() => {
    document.exitPointerLock();
  });
  await expect.poll(() => context(page)).toBe('suspended');
  expect(errors).toEqual([]);
});

test("the player's own sounds have no place, and a monster's comes from the monster", async ({
  page,
}) => {
  await listen(page);
  await openGame(page, '?test=start');
  await page.mouse.click(320, 60);
  await expect.poll(() => context(page)).toBe('running');
  const state = await game(page, 'state');
  const [jaguar] = state.monsters;
  if (!jaguar) throw new Error('The room has no monster');
  const placesOf = async (event: NewEvent) => {
    await page.evaluate(() => (window.places = []));
    await game(page, 'show', state, [{ ...event, tick: 1 }], 0.02);
    return page.evaluate(() => window.places);
  };
  // A place would stay behind when the shrine is far from where the player died.
  expect(await placesOf({ type: 'returned', to: 'shrine' })).toEqual([null]);
  const windup = { type: 'monster-phase', who: jaguar.id, phase: 'windup' } as const;
  const [place, ...others] = (await placesOf(windup)) ?? [];
  expect(others).toEqual([]);
  expect(place?.x).toBeCloseTo(jaguar.x);
  expect(place?.z).toBeCloseTo(jaguar.z);
});

test('steps are heard as often as feet touch the ground', async ({ page }) => {
  await openGame(page, '?test');
  await game(
    page,
    'play',
    Array.from({ length: 180 }, () => ({ moveForward: 1 })),
  );
  const steps = (await game(page, 'heard')).filter((sound) => sound === 'step').length;
  // Three seconds at 5 m/s. A slow browser draws too few pictures to see every one of them.
  expect(steps).toBeGreaterThan(3);
  expect(steps).toBeLessThan(15);
});
