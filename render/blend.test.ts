import { describe, expect, it } from 'vitest';
import type { Player } from '../game/game.ts';
import { blendPlayer } from './blend.ts';

const player = (change: Partial<Player>): Player => ({
  x: 0,
  y: 0,
  z: 0,
  yaw: 0,
  speed: 0,
  ...change,
});

describe('blending between ticks', () => {
  it('starts at the first state and ends at the second', () => {
    const [from, to] = [player({ x: 1, z: -2, yaw: 1 }), player({ x: 3, y: 1, z: 4, yaw: 2 })];
    expect(blendPlayer(from, to, 0)).toEqual(from);
    expect(blendPlayer(from, to, 1)).toEqual(to);
    expect(blendPlayer(from, to, 0.25)).toMatchObject({ x: 1.5, y: 0.25, z: -0.5, yaw: 1.25 });
  });

  it('turns the short way round', () => {
    const blended = blendPlayer(player({ yaw: 3 }), player({ yaw: -3 }), 0.5);
    expect(Math.cos(blended.yaw)).toBeCloseTo(-1);
    expect(Math.abs(Math.sin(blended.yaw))).toBeLessThan(0.01);
  });
});
