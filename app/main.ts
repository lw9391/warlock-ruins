import { createState } from '../game/game.ts';
import { View } from '../render/view.ts';
import { showMessage, showPerf } from '../ui/overlay.tsx';
import { FrameTimes } from './frame-times.ts';
import { Input, listen } from './input.ts';
import { Loop } from './loop.ts';
import { readOptions, type Options } from './options.ts';
import { Script } from './test-hook.ts';

/** How often the measurements are written out, in milliseconds. */
const PERF_EVERY = 500;
/** A frame longer than this is drawn as if it had been this long, in seconds. */
const LONGEST_FRAME = 0.1;
/** The moment, in seconds, that every photograph shows. */
const PHOTO_MOMENT = 4;

async function start(canvas: HTMLCanvasElement, ui: HTMLElement, options: Options): Promise<void> {
  const view = await View.create({
    canvas,
    assets: `${import.meta.env.BASE_URL}assets/`,
    zone: options.zone,
  });

  const fit = (): void => {
    // The pixel ratio is capped at 1 (ART_DIRECTION, section 8), so CSS pixels are real pixels.
    const [width, height] = options.perf ? [1920, 1080] : [innerWidth, innerHeight];
    view.setSize(
      Math.max(1, Math.round(width * options.scale)),
      Math.max(1, Math.round(height * options.scale)),
    );
  };
  canvas.classList.toggle('fixed-size', options.perf);
  addEventListener('resize', fit);
  fit();
  const initial = createState();
  await view.warmUp(initial);
  showMessage(ui, null);

  const input = new Input();
  listen(input, window, canvas);
  const script = new Script();
  const loop = new Loop({
    initial,
    nextIntent: () => script.take() ?? input.take(),
    onEvents: (events) => {
      view.handle(events);
    },
  });

  if (options.test) {
    window.warlockTest = {
      state: () => loop.current,
      stats: () => view.stats,
      play: async (intents) => {
        await script.play(intents);
        // The last intent has been taken, and its tick ends before anyone can look.
        return loop.current;
      },
      photograph: (camera) => {
        loop.paused = true;
        view.holdAt(PHOTO_MOMENT);
        view.setCamera(camera);
        view.draw(loop.previous, loop.current, loop.blend, 0);
      },
      clips: () => view.warlock.clipNames,
      poseWarlock: (clip, seconds) => {
        loop.paused = true;
        view.warlock.freeze(clip, seconds);
      },
    };
  }

  const times = new FrameTimes();
  let last: number | undefined;
  let written = 0;
  const frame = (now: number): void => {
    requestAnimationFrame(frame);
    const passed = Math.max(0, now - (last ?? now));
    last = now;
    const started = performance.now();
    loop.frame(now);
    // A picture taken for a test must stay as it is.
    if (!loop.paused) {
      view.draw(loop.previous, loop.current, loop.blend, Math.min(passed / 1000, LONGEST_FRAME));
    }
    if (!options.perf || passed === 0) return;

    times.add(passed, performance.now() - started);
    const summary = times.summary();
    if (!summary || now - written < PERF_EVERY) return;
    written = now;
    showPerf(ui, {
      ...view.stats,
      zone: options.zone,
      framesPerSecond: summary.framesPerSecond,
      frameMilliseconds: summary.average,
      slowestMilliseconds: summary.slowest,
      workMilliseconds: summary.work,
    });
  };
  requestAnimationFrame(frame);
}

const canvas = document.querySelector<HTMLCanvasElement>('#view');
const ui = document.querySelector<HTMLElement>('#ui');
if (!canvas || !ui) throw new Error('The page is missing its canvas or its #ui');

showMessage(ui, 'Loading…');
start(canvas, ui, readOptions(location.search)).catch((error: unknown) => {
  showMessage(ui, 'The game could not start. It needs a browser with WebGL 2.');
  throw error;
});
