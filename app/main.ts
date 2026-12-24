import { Game } from '../game/game.ts';
import { MAX_TICKS_PER_FRAME, TICKS_PER_SECOND } from '../game/tuning.ts';
import { GREY_ROOM } from '../levels/grey-room.ts';
import { OPEN_FLOOR } from '../levels/open-floor.ts';
import { ATMOSPHERES } from '../render/atmosphere.ts';
import { NoWebGlError, View } from '../render/view.ts';
import { showMessage, showPerf } from '../ui/overlay.tsx';
import { casesFor, zoneLight } from './compare/cases.ts';
import { compare, showCase } from './compare/compare.ts';
import { FrameTimes } from './frame-times.ts';
import { Input, listen } from './input.ts';
import { Loop } from './loop.ts';
import { readOptions, type Options } from './options.ts';
import { Script } from './test-hook.ts';

/** How often the measurements are written out, in milliseconds. */
const PERF_EVERY = 500;
/** The picture's time goes no further in one frame than the rules do, in seconds. */
const LONGEST_FRAME = MAX_TICKS_PER_FRAME / TICKS_PER_SECOND;
/** The moment, in seconds, that every photograph shows. */
const PHOTO_MOMENT = 4;

async function start(canvas: HTMLCanvasElement, ui: HTMLElement, options: Options): Promise<void> {
  const level = options.scene === 'room' ? GREY_ROOM : OPEN_FLOOR;
  const game = await Game.create(level);
  const view = await View.create({
    scene: options.scene,
    level,
    canvas,
    assets: `${import.meta.env.BASE_URL}assets/`,
    zone: options.zone,
    hero: options.hero,
  });

  const fit = (): void => {
    // The pixel ratio is capped at 1 (ART_DIRECTION, section 8). It is lower than 1 when the page
    // is zoomed out, and drawing more pixels than the screen shows would be a waste.
    const scale = options.scale * (options.perf ? 1 : Math.min(1, devicePixelRatio));
    const [width, height] = options.perf ? [1920, 1080] : [innerWidth, innerHeight];
    view.setSize(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)));
  };
  canvas.classList.toggle('fixed-size', options.perf);
  fit();
  const initial = game.start;
  await view.warmUp(initial);
  showMessage(ui, null);
  if (options.compare) {
    await compare(view, ui, initial, { zone: options.zone, short: options.test });
    return;
  }

  const input = new Input();
  listen(input, window, canvas);
  const script = new Script();
  const loop = new Loop({
    initial,
    step: (state, intent) => game.step(state, intent),
    nextIntent: () => script.take() ?? input.take(),
    onTick: (state, events) => {
      view.handle(events, state);
      script.ticked(state);
    },
  });
  addEventListener('resize', () => {
    fit();
    // A new size empties the canvas, and nothing else draws during a pause.
    if (loop.paused) view.draw(loop.previous, loop.current, loop.blend, 0);
  });

  if (options.test) {
    const cases = casesFor(zoneLight(ATMOSPHERES[options.zone]));
    window.warlockTest = {
      state: () => loop.current,
      stats: () => view.stats,
      play: (intents) => {
        if (loop.paused) throw new Error('The game is held still');
        return script.play(intents);
      },
      drawn: () => ({
        previous: loop.previous.player,
        current: loop.current.player,
        shown: view.shown ?? loop.current.player,
        movement: view.warlock.playing,
      }),
      photograph: (camera) => {
        loop.paused = true;
        view.holdAt(PHOTO_MOMENT);
        view.setCamera(camera);
        view.draw(loop.previous, loop.current, loop.blend, 0);
      },
      show: (state, events, seconds) => {
        loop.paused = true;
        view.handle(events, state);
        view.draw(state, state, 1, seconds);
      },
      cases: () => cases.map(({ name }) => name),
      showCase: async (name) => {
        const wanted = cases.find((one) => one.name === name);
        if (!wanted) throw new Error(`There is no case "${name}"`);
        loop.paused = true;
        await showCase(view, loop.current, wanted, [innerWidth, innerHeight]);
        view.draw(loop.current, loop.current, 0, 0);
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
  // No frames come while the page is hidden. That gap says nothing about speed.
  document.addEventListener('visibilitychange', () => {
    last = undefined;
    times.clear();
  });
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
  showMessage(
    ui,
    error instanceof NoWebGlError
      ? 'The game could not start. It needs a browser with WebGL 2.'
      : 'The game could not be loaded. Check your connection, then reload the page.',
  );
  throw error;
});
