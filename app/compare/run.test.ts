import { describe, expect, it } from 'vitest';
import type { GpuTime } from '../../render/gpu-timer.ts';
import { run, type Stage, type Timing } from './run.ts';

const TIMING: Timing = {
  settleFrames: 3,
  settleMilliseconds: 40,
  measureMilliseconds: 200,
  results: 8,
  leastResults: 5,
  longestMilliseconds: 1000,
};
const FRAME = 20;

interface Script {
  readonly hasTimer?: boolean;
  /** Frames until a GPU time arrives. */
  readonly late?: number;
  readonly attention?: (frame: number) => ReturnType<Stage['attention']>;
  /** Makes the GPU time of a picture: `first` counts from the switch to the case. */
  readonly gpu?: (index: number, first: number) => number | undefined;
}

/** A page and a graphics card that follow a script. The GPU time of case n is n + 10 ms. */
function stage(script: Script = {}) {
  const { hasTimer = true, late = 4, attention = () => 'here' } = script;
  const { gpu = (index: number) => index + 10 } = script;
  let frame = 0;
  let picture = 0;
  let current = -1;
  let since = 0;
  const onTheWay: (GpuTime & { due: number })[] = [];
  const progress: string[] = [];
  const drawnWhile: string[] = [];
  const made: Stage = {
    hasTimer,
    prepare(index) {
      current = index;
      since = 0;
      return Promise.resolve();
    },
    nextFrame: () => Promise.resolve(++frame * FRAME),
    draw() {
      since++;
      drawnWhile.push(attention(frame));
      if (hasTimer) {
        onTheWay.push({
          picture: picture + 1,
          milliseconds: gpu(current, since),
          due: frame + late,
        });
      }
      return { picture: ++picture, work: current + 1 };
    },
    takeTimes() {
      const waiting = onTheWay.findIndex(({ due }) => due > frame);
      return onTheWay.splice(0, waiting < 0 ? onTheWay.length : waiting);
    },
    attention: () => attention(frame),
    progress: (step, state) => progress.push(`${step} ${state}`),
  };
  return { made, progress, drawnWhile, frames: () => frame };
}

describe('measuring', () => {
  it('measures the cases in order and long enough', async () => {
    const { made, progress } = stage();
    const { measured, repeats } = await run([0, 1, 2, 0], TIMING, made);
    expect(measured.map(({ index }) => index)).toEqual([0, 1, 2, 0]);
    for (const { frames, gpu, work, index } of measured) {
      expect(frames.length * FRAME).toBeGreaterThanOrEqual(TIMING.measureMilliseconds);
      expect(frames.every((length) => length === FRAME)).toBe(true);
      expect(gpu.length).toBeGreaterThanOrEqual(TIMING.results);
      expect(new Set(work)).toEqual(new Set([index + 1]));
    }
    expect(repeats).toBe(0);
    expect(progress).toEqual(['0 measuring', '1 measuring', '2 measuring', '3 measuring']);
  });

  it('never credits a late result to the next case', async () => {
    // So late that many results of a case arrive while the next one is measured.
    const { made } = stage({ late: 9 });
    const { measured } = await run([0, 1, 2, 3], TIMING, made);
    for (const { index, gpu } of measured) expect(new Set(gpu)).toEqual(new Set([index + 10]));
  });

  it('drops the pictures right after a switch', async () => {
    const { made } = stage({ gpu: (_, first) => (first <= TIMING.settleFrames ? 99 : 10) });
    const { measured } = await run([0, 1], TIMING, made);
    for (const { gpu } of measured) expect(gpu).not.toContain(99);
  });

  it('leaves out disturbed results and waits for good ones', async () => {
    const { made } = stage({ gpu: (_, first) => (first % 2 === 0 ? undefined : 10) });
    const { measured } = await run([0], TIMING, made);
    expect(measured[0]?.gpu.length).toBe(TIMING.results);
  });

  it('waits for the chip to find its pace, however fast the frames come', async () => {
    const slowFor = { ...TIMING, settleFrames: 1, settleMilliseconds: 10 * FRAME };
    const { made } = stage({ gpu: (_, first) => (first <= 10 ? 99 : 10) });
    const { measured } = await run([0], slowFor, made);
    expect(measured[0]?.gpu).not.toContain(99);
  });

  it('measures a case again when too few results came', async () => {
    let attempts = 0;
    // The first attempt at case 1 ends without a single good result.
    const { made } = stage({
      gpu: (index, first) => {
        if (index !== 1) return 10;
        attempts = Math.max(attempts, first);
        return first < 60 ? undefined : 11;
      },
    });
    const { measured, repeats } = await run([0, 1, 0], TIMING, made);
    expect(repeats).toBe(1);
    expect(attempts).toBeGreaterThan(60);
    expect(new Set(measured[1]?.gpu)).toEqual(new Set([11]));
  });

  it('does not count a handful of results as a measurement', async () => {
    const { made } = stage({
      gpu: (index, first) => (index === 1 && first % 20 > 0 ? undefined : 10),
    });
    const { measured, repeats } = await run([0, 1, 0], TIMING, made);
    expect(repeats).toBe(2);
    expect(measured.map(({ gpu }) => gpu.length > 0)).toEqual([true, false, true]);
    // The frame times are still good.
    expect(measured[1]?.frames.length).toBeGreaterThan(0);
  });

  it('stops waiting for a timer that never answers', async () => {
    const { made, frames } = stage({ late: Infinity });
    const order = Array.from({ length: 20 }, () => 0);
    const { measured } = await run(order, TIMING, made);
    expect(measured.every(({ gpu }) => gpu.length === 0)).toBe(true);
    const [long, usual] = [TIMING.longestMilliseconds / FRAME, TIMING.measureMilliseconds / FRAME];
    // Eight or nine long attempts at most, then as if there was no timer.
    expect(frames()).toBeLessThan(9 * (long + 10) + 20 * (usual + 10));
  });

  it('measures frame times when there is no timer', async () => {
    const { made } = stage({ hasTimer: false });
    const { measured } = await run([0, 1], TIMING, made);
    for (const { gpu, frames } of measured) {
      expect(gpu).toEqual([]);
      expect(frames.length * FRAME).toBe(TIMING.measureMilliseconds);
    }
  });

  it('measures a case again when the page was hidden', async () => {
    // Everything before the page comes back is slow, and so are the results still on their way.
    let away = false;
    let returned = false;
    const { made, progress, drawnWhile } = stage({
      attention: (frame) => {
        away = frame >= 8 && frame < 12;
        returned ||= away;
        return away ? 'away' : frame === 12 ? 'disturbed' : 'here';
      },
      gpu: () => (returned ? 10 : 99),
    });
    const { measured, repeats } = await run([0, 1], TIMING, made);
    expect(repeats).toBe(1);
    expect(measured.map(({ index }) => index)).toEqual([0, 1]);
    for (const { gpu, frames } of measured) {
      expect(gpu).not.toContain(99);
      // The gap itself is no frame time.
      expect(Math.max(...frames)).toBe(FRAME);
    }
    expect(drawnWhile).not.toContain('away');
    expect(progress).toEqual(['0 measuring', '0 away', '0 measuring', '1 measuring']);
  });

  it('notices that the page was hidden between two frames', async () => {
    const { made } = stage({
      attention: (frame) => (frame === 10 ? 'disturbed' : 'here'),
      gpu: (_, first) => (first < 10 ? 99 : 10),
    });
    const { measured, repeats } = await run([0], TIMING, made);
    expect(repeats).toBe(1);
    expect(measured[0]?.gpu).not.toContain(99);
  });
});
