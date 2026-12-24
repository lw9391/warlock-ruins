import { describe, expect, it } from 'vitest';
import { FrameTimes } from './frame-times.ts';

describe('frame times', () => {
  it('has nothing to say before the first frame', () => {
    expect(new FrameTimes().summary()).toBeUndefined();
  });

  it('shows a rare slow frame that the average hides', () => {
    const times = new FrameTimes(200);
    for (let i = 0; i < 200; i++) times.add(i % 50 === 0 ? 100 : 16, 4);
    const summary = times.summary();
    expect(summary?.average).toBeCloseTo(17.68);
    expect(summary?.framesPerSecond).toBeCloseTo(56.56, 1);
    expect(summary?.slowest).toBe(100);
    expect(summary?.work).toBe(4);
  });

  it('starts again after being cleared', () => {
    const times = new FrameTimes();
    times.add(30_000, 1);
    times.clear();
    times.add(16, 1);
    expect(times.summary()?.average).toBe(16);
  });

  it('forgets old frames', () => {
    const times = new FrameTimes(3);
    for (const length of [500, 10, 10, 10]) times.add(length, 1);
    expect(times.summary()?.slowest).toBe(10);
  });
});
