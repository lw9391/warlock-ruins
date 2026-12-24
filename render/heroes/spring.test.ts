import { describe, expect, it } from 'vitest';
import { swing, type Spring } from './spring.ts';

/** Two thirds of a second of swinging towards 1, in steps of this many seconds. */
function swung(step: number): Spring {
  const spring = { value: 0, speed: 0 };
  for (let i = 0; i < Math.round(2 / 3 / step); i++) swing(spring, 1, 9, 0.4, step);
  return spring;
}

describe('a spring', () => {
  it('swings the same at any frame rate', () => {
    const wanted = swung(1 / 60);
    for (const step of [1 / 144, 1 / 21, 1 / 3]) {
      expect(swung(step).value).toBeCloseTo(wanted.value, 6);
      expect(swung(step).speed).toBeCloseTo(wanted.speed, 6);
    }
  });

  it('passes its target once and rests there, also after a long pause', () => {
    const spring = { value: 0, speed: 0 };
    let most = 0;
    for (let i = 0; i < 60; i++) {
      swing(spring, 1, 9, 0.4, 1 / 60);
      most = Math.max(most, spring.value);
    }
    expect(most).toBeGreaterThan(1.05);
    expect(most).toBeLessThan(1.5);
    swing(spring, 1, 9, 0.4, 100);
    expect(spring.value).toBeCloseTo(1);
    expect(spring.speed).toBeCloseTo(0);
  });
});
