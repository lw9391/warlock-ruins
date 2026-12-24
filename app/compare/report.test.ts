import { describe, expect, it } from 'vitest';
import { measuringOrder } from './cases.ts';
import { makeReport, mean, median, quantile } from './report.ts';
import type { Measured } from './run.ts';

/** Seven cases and a baseline after every second one, there and back. */
const ORDER = measuringOrder(
  Array.from({ length: 8 }, () => ({ light: false })),
  { atMost: 2, twice: true },
);

/** The GPU times of a case at a step of the order, each a little apart, or none. */
function measure(
  gpu: (index: number, step: number) => number | undefined,
  frame: (index: number) => readonly number[] = () => [33.3],
): Measured[] {
  return ORDER.map((index, step) => {
    const value = gpu(index, step);
    return {
      index,
      gpu: value === undefined ? [] : [value - 1, value, value, value, value + 1],
      frames: frame(index),
      work: [5, 7],
    };
  });
}

const isReal = ({ difference = 0, limit }: { difference: number | undefined; limit: number }) =>
  Math.abs(difference) > limit;

describe('statistics', () => {
  it('finds the middle and the edges', () => {
    expect(median([9, 1, 5])).toBe(5);
    expect(median([1, 2, 3, 10])).toBe(2.5);
    expect(quantile([0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100], 0.1)).toBe(10);
    expect(quantile([4], 0.9)).toBe(4);
    expect(mean([1, 2, 6])).toBe(3);
    expect(() => median([])).toThrow();
  });
});

describe('the report', () => {
  it('compares each case with the game as it is now', () => {
    const { rows, basis, baselines, muchDrift } = makeReport(
      measure((index) => [22, 18, 23][index] ?? 22),
    );
    expect(basis).toBe('gpu');
    expect(rows.map(({ gpu }) => gpu).slice(0, 4)).toEqual([22, 18, 23, 22]);
    expect(rows[0]?.difference).toBeUndefined();
    expect(rows[1]?.difference).toBeCloseTo(-4);
    expect(rows[2]?.difference).toBeCloseTo(1);
    expect(rows.map(isReal).slice(0, 4)).toEqual([false, true, true, false]);
    expect(rows[1]).toMatchObject({ spread: [17, 19], work: 6 });
    expect(rows[1]?.framesPerSecond).toBeCloseTo(30, 0);
    expect(new Set(baselines)).toEqual(new Set([22]));
    expect(muchDrift).toBe(false);
  });

  it('is not fooled by a chip that slowly gets slower, and says so', () => {
    const { rows, baselines, muchDrift } = makeReport(
      measure((index, step) => (index === 1 ? 16 : 20) + step * 0.25),
    );
    expect(rows[1]?.difference).toBeCloseTo(-4, 1);
    expect(rows[2]?.difference).toBeCloseTo(0, 1);
    expect(baselines[0]).toBe(20);
    expect(baselines.at(-1)).toBe(20 + 0.25 * (ORDER.length - 1));
    expect(muchDrift).toBe(true);
  });

  it('is not fooled by a boost that ends early in the test', () => {
    const { rows } = makeReport(
      measure((index, step) => (index === 1 ? 16 : 20) + (step > 4 ? 3 : 0)),
    );
    expect(rows[1]?.difference).toBeCloseTo(-4);
    expect(rows.map(isReal)).toEqual(rows.map((_, index) => index === 1));
  });

  it('is not moved by a few very slow pictures', () => {
    const slow = measure(() => 20).map((part) =>
      part.index === 1 ? { ...part, gpu: [...part.gpu, 90] } : part,
    );
    expect(makeReport(slow).rows[1]?.difference).toBeCloseTo(0);
  });

  it('never trusts less than the browser can tell apart', () => {
    const { rows } = makeReport(measure((index) => (index === 1 ? 19.85 : 20)));
    expect(rows[1]?.difference).toBeCloseTo(-0.15);
    expect(rows.some(isReal)).toBe(false);
  });

  it('falls back to frame times and to the refresh of the screen without a timer', () => {
    const { basis, refresh, rows } = makeReport(
      measure(
        () => undefined,
        // 1: half of the frames take one refresh, half two. 2: one refresh more for all.
        (index) => [[16.7, 33.3, 33.3, 33.3], [16.7, 16.7, 33.3, 33.3], [50]][index] ?? [29.15],
      ),
    );
    expect(basis).toBe('frame');
    expect(refresh).toBeCloseTo(16.67);
    expect(rows[1]?.gpu).toBeUndefined();
    expect(rows[1]?.limit).toBeCloseTo(16.67);
    expect(rows.map(isReal).slice(0, 4)).toEqual([false, false, true, false]);
    expect(rows[2]?.difference).toBeCloseTo(50 - 29.15);
  });

  it('keeps GPU times when one case could not be measured', () => {
    const { basis, rows } = makeReport(
      measure((index) => (index === 1 ? undefined : index === 2 ? 15 : 20)),
    );
    expect(basis).toBe('gpu');
    expect(rows[1]).toMatchObject({ gpu: undefined, difference: undefined });
    expect(rows[2]?.difference).toBeCloseTo(-5);
  });

  it('uses the good one of two measurements, and one lost baseline does no harm', () => {
    const { basis, rows, baselines } = makeReport(
      measure((index, step) =>
        step === ORDER.indexOf(1) || step === 0 ? undefined : index === 1 ? 15 : 20,
      ),
    );
    expect(basis).toBe('gpu');
    expect(rows[1]?.difference).toBeCloseTo(-5);
    expect(baselines.length).toBe(ORDER.filter((index) => index === 0).length - 1);
  });

  it('uses frame times when the baseline cannot be measured', () => {
    expect(makeReport(measure((index) => (index === 0 ? undefined : 20))).basis).toBe('frame');
    // One good baseline out of many is not enough to compare with either.
    const { basis } = makeReport(
      measure((index, step) => (index === 0 && step > 0 ? undefined : 20)),
    );
    expect(basis).toBe('frame');
  });

  it('marks cases in which the graphics card could rest', () => {
    // 60% of a frame of 33.3 ms is 20 ms.
    const { rows } = makeReport(measure((index) => [30, 19, 21, 12][index] ?? 30));
    expect(rows.map(({ resting }) => resting).slice(0, 4)).toEqual([false, true, false, true]);
  });
});
