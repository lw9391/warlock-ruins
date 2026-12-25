import type { GameState } from '../../game/state.ts';
import { ATMOSPHERES, type ZoneName } from '../../render/atmosphere.ts';
import type { GpuTime } from '../../render/gpu-timer.ts';
import type { View } from '../../render/view.ts';
import { showComparison, showProgress } from '../../ui/compare.tsx';
import { browserName } from './browser-name.ts';
import { casesFor, measuringOrder, zoneLight, type CompareCase } from './cases.ts';
import { FULL, SHORT } from './plan.ts';
import { makeReport } from './report.ts';
import { run } from './run.ts';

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
  const plan = options.short ? SHORT : FULL;
  const { width, height, timing } = plan;
  const cases = casesFor(zoneLight(ATMOSPHERES[options.zone]));
  const order = measuringOrder(cases, plan.order);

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
    hasTimer: view.hasGpuTimer,
    rows: rows.map((row, i) => {
      const { name, group, changesLook } = cases[i] ?? cases[0];
      return { ...row, name, group, changesLook };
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
