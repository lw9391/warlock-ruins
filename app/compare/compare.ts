import type { GameState } from '../../game/game.ts';
import { ATMOSPHERES, type ZoneName } from '../../render/atmosphere.ts';
import type { GpuTime } from '../../render/gpu-timer.ts';
import type { View } from '../../render/view.ts';
import { showComparison, showProgress } from '../../ui/compare.tsx';
import { browserName } from './browser-name.ts';
import { casesFor, measuringOrder, zoneLight, type CompareCase } from './cases.ts';
import { makeReport } from './report.ts';
import { run, type Timing } from './run.ts';

interface Plan {
  readonly width: number;
  readonly height: number;
  /** Measures every case a second time, which also shows how far to trust the first. */
  readonly twice: boolean;
  readonly timing: Timing;
}

const FULL: Plan = {
  width: 1920,
  height: 1080,
  twice: true,
  timing: {
    settleFrames: 10,
    settleMilliseconds: 500,
    measureMilliseconds: 2000,
    results: 40,
    longestMilliseconds: 8000,
  },
};

/** For the browser tests, which draw in software: shows that the test runs, not how fast. */
const SHORT: Plan = {
  width: 320,
  height: 180,
  twice: false,
  timing: {
    settleFrames: 0,
    settleMilliseconds: 0,
    measureMilliseconds: 0,
    results: 1,
    longestMilliseconds: 0,
  },
};

/** The moment of the scene, in seconds, that every case shows. */
const MOMENT = 4;

/** Sets the renderer up for one case and does the slow work, so that measuring can start. */
export async function showCase(
  view: View,
  state: GameState,
  { settings, scale }: CompareCase,
  [width, height]: readonly [width: number, height: number],
): Promise<void> {
  view.configure(settings);
  view.setSize(Math.round(width * scale), Math.round(height * scale));
  view.holdAt(MOMENT);
  await view.warmUp(state);
}

/**
 * The speed test of `?perf=compare`: measures every case by itself, then stops drawing and shows one
 * table. The game does not run and reads no keys meanwhile.
 */
export async function compare(
  view: View,
  ui: HTMLElement,
  state: GameState,
  options: { readonly zone: ZoneName; readonly short: boolean },
): Promise<void> {
  const { width, height, twice, timing } = options.short ? SHORT : FULL;
  const cases = casesFor(zoneLight(ATMOSPHERES[options.zone]));
  const order = measuringOrder(cases.length, twice);

  let times: GpuTime[] = [];
  view.onGpuTime((time) => times.push(time));
  // Leaving the page and coming back can both happen between two frames, so count the events.
  let disturbed = false;
  const watch = new AbortController();
  const disturb = (): void => {
    disturbed = true;
  };
  document.addEventListener('visibilitychange', disturb, watch);
  addEventListener('blur', disturb, watch);
  addEventListener('focus', disturb, watch);

  const started = performance.now();
  const { measured, repeats } = await run(order, timing, {
    hasTimer: view.hasGpuTimer,
    async prepare(index) {
      await showCase(view, state, cases[index] ?? cases[0], [width, height]);
    },
    nextFrame: () => new Promise((resolve) => requestAnimationFrame(resolve)),
    draw() {
      const before = performance.now();
      const picture = view.draw(state, state, 0, 0);
      return { picture, work: performance.now() - before };
    },
    takeTimes() {
      const arrived = times;
      times = [];
      return arrived;
    },
    attention() {
      // Taking a screenshot, for one, slows the graphics card down, and so does another window.
      if (document.hidden || !document.hasFocus()) return 'away';
      if (!disturbed) return 'here';
      disturbed = false;
      return 'disturbed';
    },
    progress(step, state) {
      const { name } = cases[order[step] ?? 0] ?? cases[0];
      const passed = performance.now() - started;
      showProgress(ui, {
        name,
        step: step + 1,
        steps: order.length,
        away: state === 'away',
        secondsLeft: step === 0 ? undefined : ((passed / step) * (order.length - step)) / 1000,
      });
    },
  });
  watch.abort();
  view.onGpuTime(undefined);

  // Leaves only what the game itself needs on the graphics card.
  await showCase(view, state, cases[0], [width, height]);
  const { rows, ...report } = makeReport(measured);
  showComparison(ui, {
    ...report,
    rows: rows.flatMap((row, i) => {
      const { name, group } = cases[i] ?? {};
      return name === undefined || group === undefined ? [] : [{ ...row, name, group }];
    }),
    gpuName: view.stats.gpuName,
    browser: browserName(navigator.userAgent),
    zone: options.zone,
    width,
    height,
    seconds: (performance.now() - started) / 1000,
    repeats,
    short: options.short,
  });
}
