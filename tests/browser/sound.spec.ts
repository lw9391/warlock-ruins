import { expect, test, type Page } from '@playwright/test';
import { game, openGame } from './open-game.ts';

declare global {
  interface Window {
    /** Listens to everything that goes to the loudspeakers. */
    ear?: AnalyserNode;
  }
}

/** Puts an ear in front of the loudspeakers, before the page makes any sound. */
async function listen(page: Page): Promise<void> {
  await page.addInitScript(() => {
    // eslint-disable-next-line @typescript-eslint/unbound-method -- it is called on a node below
    const connect = AudioNode.prototype.connect as (this: AudioNode, to: AudioNode) => AudioNode;
    AudioNode.prototype.connect = function (this: AudioNode, to: AudioNode) {
      if (to instanceof AudioDestinationNode) {
        window.ear ??= new AnalyserNode(this.context, { fftSize: 8192 });
        connect.call(this, window.ear);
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

test("the player's own sounds stay near, however far the player gets", async ({ page }) => {
  await listen(page);
  await openGame(page, '?test=start');
  await page.mouse.click(320, 60);
  await expect.poll(() => context(page)).toBe('running');
  const state = await game(page, 'state');
  const far = { ...state, camera: { ...state.camera, x: state.camera.x + 200 } };
  /** The loudest moment of a return to the shrine, seen from there right after it began. */
  const loudest = async (from: typeof state) => {
    await game(page, 'show', state, [{ type: 'returned', to: 'shrine', tick: 1 }], 0.02);
    // Twice, since the ear glides for as long as the last picture took.
    for (let i = 0; i < 2; i++) await game(page, 'show', from, [], 0.02);
    let most = 0;
    for (let i = 0; i < 12; i++) {
      most = Math.max(most, await level(page));
      await page.waitForTimeout(30);
    }
    await page.waitForTimeout(1500);
    return most;
  };
  const near = await loudest(state);
  expect(near).toBeGreaterThan(0.02);
  expect(await loudest(far)).toBeGreaterThan(near / 2);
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
