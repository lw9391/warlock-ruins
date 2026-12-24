import { describe, expect, it } from 'vitest';
import { readOptions } from './options.ts';

describe('options in the address', () => {
  it('has sensible values without any', () => {
    expect(readOptions('')).toEqual({
      perf: false,
      compare: false,
      test: false,
      zone: 'plaza',
      scale: 1,
    });
  });

  it('reads them', () => {
    expect(readOptions('?perf&zone=cenote&scale=0.8')).toEqual({
      perf: true,
      compare: false,
      test: false,
      zone: 'cenote',
      scale: 0.8,
    });
  });

  it('tells the speed test from the plain measurements', () => {
    expect(readOptions('?perf=compare&zone=pyramid')).toMatchObject({
      perf: true,
      compare: true,
      zone: 'pyramid',
    });
    expect(readOptions('?perf=something')).toMatchObject({ perf: true, compare: false });
    expect(readOptions('?zone=compare').compare).toBe(false);
  });

  it('ignores what it cannot read and keeps the scale in its limits', () => {
    expect(readOptions('?zone=constructor&scale=fast')).toMatchObject({ zone: 'plaza', scale: 1 });
    expect(readOptions('?scale=0.1').scale).toBe(0.7);
    expect(readOptions('?scale=4').scale).toBe(1);
  });
});
