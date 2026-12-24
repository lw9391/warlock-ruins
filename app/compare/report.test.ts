import { describe, expect, it } from 'vitest';
import { makeReport, mean, median, quantile } from './report.ts';
import { measuringOrder } from './cases.ts';
import type { Measured } from './run.ts';

/** One measurement of the usual order for each case, at the times 0, 1, 2 and so on. */
function measure(
  count: number,
  gpu: (index: number, step: number) => number | undefined,
  frame: (index: number) => readonly number[] = () => [33.3],
): Measured[] {
  return measuringOrder(count, true).map((index, step) => {
    const value = gpu(index, step);
    return {
      index,
      at: step,
      gpu: value === undefined ? [] : [value - 1, value, value, value, value + 1],
      frames: frame(index),
      work: [5, 7],
    };
  });
}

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
    const { rows, basis, drift, muchDrift } = makeReport(
      measure(3, (index) => [22, 18, 23][index]),
    );
    expect(basis).toBe('gpu');
    expect(rows.map(({ gpu }) => gpu)).toEqual([22, 18, 23]);
    expect(rows.map(({ difference }) => difference)).toEqual([undefined, -4, 1]);
    expect(rows.map(({ withinNoise }) => withinNoise)).toEqual([false, false, false]);
    expect(rows[1]).toMatchObject({ spread: [17, 19], work: 6 });
    expect(rows[1]?.framesPerSecond).toBeCloseTo(30, 0);
    expect(drift).toBe(0);
    expect(muchDrift).toBe(false);
  });

  it('is not fooled by a chip that slowly gets slower', () => {
    // Three quarters of a millisecond more with every step.
    const report = makeReport(measure(4, (index, step) => (index === 1 ? 16 : 20) + step * 0.75));
    expect(report.rows[1]?.difference).toBeCloseTo(-4);
    expect(report.rows[2]?.difference).toBeCloseTo(0);
    expect(report.rows[2]?.withinNoise).toBe(true);
    expect(report.baselines).toEqual([20, 23, 26]);
    expect(report.drift).toBe(6);
    expect(report.muchDrift).toBe(true);
  });

  it('calls a difference noise when repeating a case changes as much', () => {
    // Every case differs by 1 ms between its two measurements, but the second one gains 5.
    const report = makeReport(
      measure(
        4,
        (index, step) => 20 + (index === 0 ? 0 : step < 4 ? 0 : 1) - (index === 2 ? 5 : 0),
      ),
    );
    expect(report.noise).toBeGreaterThanOrEqual(1);
    expect(report.rows.map(({ withinNoise }) => withinNoise)).toEqual([false, true, false, true]);
  });

  it('distrusts a single case whose two measurements disagree', () => {
    const report = makeReport(
      measure(5, (index, step) => 20 - (index === 0 ? 0 : 2) + (index === 1 && step < 5 ? 3 : 0)),
    );
    expect(report.noise).toBeLessThan(1);
    expect(report.rows.map(({ withinNoise }) => withinNoise).slice(1)).toEqual([
      true,
      false,
      false,
      false,
    ]);
  });

  it('never trusts less than the browser can tell apart', () => {
    const { rows } = makeReport(measure(2, (index) => 20 - index * 0.1));
    expect(rows[1]?.withinNoise).toBe(true);
  });

  it('falls back to frame times and to the refresh of the screen', () => {
    const report = makeReport(
      measure(
        3,
        () => undefined,
        // 1: half of the frames take one refresh, half two. 2: one refresh more for all.
        (index) => [[16.7, 33.3, 33.3, 33.3], [16.7, 16.7, 33.3, 33.3], [50]][index] ?? [],
      ),
    );
    expect(report.basis).toBe('frame');
    expect(report.refresh).toBeCloseTo(16.67);
    expect(report.rows.map(({ gpu }) => gpu)).toEqual([undefined, undefined, undefined]);
    expect(report.rows.map(({ withinNoise }) => withinNoise)).toEqual([false, true, false]);
    expect(report.rows[2]?.difference).toBeCloseTo(50 - 29.15);
  });

  it('does not mix GPU times and frame times', () => {
    const { basis } = makeReport(measure(3, (index) => (index === 2 ? undefined : 20)));
    expect(basis).toBe('frame');
  });

  it('marks cases in which the graphics card could rest', () => {
    const { rows } = makeReport(measure(2, (index) => (index === 0 ? 30 : 8)));
    expect(rows.map(({ resting }) => resting)).toEqual([false, true]);
  });
});
