import { describe, expect, it } from 'vitest';
import { readOptions } from './options.ts';

describe('options in the address', () => {
  it('has sensible values without any', () => {
    expect(readOptions('')).toEqual({ perf: false, test: false, zone: 'plaza', scale: 1 });
  });

  it('reads them', () => {
    expect(readOptions('?perf&zone=cenote&scale=0.8')).toEqual({
      perf: true,
      test: false,
      zone: 'cenote',
      scale: 0.8,
    });
  });

  it('ignores what it cannot read and keeps the scale in its limits', () => {
    expect(readOptions('?zone=constructor&scale=fast')).toMatchObject({ zone: 'plaza', scale: 1 });
    expect(readOptions('?scale=0.1').scale).toBe(0.7);
    expect(readOptions('?scale=4').scale).toBe(1);
  });
});
