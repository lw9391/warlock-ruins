import { describe, expect, it } from 'vitest';
import { readOptions } from './options.ts';

describe('options in the address', () => {
  it('has sensible values without any', () => {
    expect(readOptions('')).toEqual({
      perf: false,
      compare: false,
      test: false,
      front: true,
      scene: 'room',
      zone: 'plaza',
      scale: 1,
      hero: 'makehuman',
    });
  });

  it('reads them', () => {
    expect(readOptions('?perf&zone=cenote&scale=0.8')).toEqual({
      perf: true,
      compare: false,
      test: false,
      front: false,
      scene: 'stress',
      zone: 'cenote',
      scale: 0.8,
      hero: 'makehuman',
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

  it('waits for a click only where the game is played', () => {
    for (const query of ['', '?scene=room&hero=own', '?scene=room&perf', '?test=start']) {
      expect(readOptions(query).front, query).toBe(true);
    }
    for (const query of ['?test', '?test&scene=room', '?perf', '?zone=plaza', '?perf=compare']) {
      expect(readOptions(query).front, query).toBe(false);
    }
  });

  it('shows the room, and the stress scene for measuring and comparing', () => {
    expect(readOptions('?test').scene).toBe('room');
    for (const query of ['?perf', '?perf=compare', '?zone=plaza', '?hero=own', '?scene=stress']) {
      expect(readOptions(query).scene, query).toBe('stress');
    }
    expect(readOptions('?scene=room&perf&zone=jungle&hero=own').scene).toBe('room');
    expect(readOptions('?scene=other').scene).toBe('room');
  });

  it('ignores what it cannot read and keeps the scale in its limits', () => {
    expect(readOptions('?zone=constructor&scale=fast')).toMatchObject({ zone: 'plaza', scale: 1 });
    expect(readOptions('?scale=0.1').scale).toBe(0.7);
    expect(readOptions('?scale=4').scale).toBe(1);
  });
});
