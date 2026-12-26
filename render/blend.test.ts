import { describe, expect, it } from 'vitest';
import type { Camera, GameState, MonsterState, Player } from '../game/state.ts';
import { blendCamera, blendLane, blendMonster, blendPlayer, TICK_SECONDS } from './blend.ts';

/** Only what blending looks at. */
const player = (change: Partial<Player>): Player =>
  ({ x: 0, y: 0, z: 0, feetY: 0, yaw: 0, speed: 0, ...change }) as Player;

describe('blending between ticks', () => {
  it('starts at the first state and ends at the second', () => {
    const from = player({ x: 1, z: -2, yaw: 1 });
    const to = player({ x: 1.4, y: 0.2, feetY: 0.1, z: -1.6, yaw: 2 });
    expect(blendPlayer(from, to, 0)).toEqual(from);
    const end = blendPlayer(from, to, 1);
    expect([end.x, end.y, end.feetY, end.z, end.yaw]).toEqual([
      expect.closeTo(1.4),
      expect.closeTo(0.2),
      expect.closeTo(0.1),
      expect.closeTo(-1.6),
      expect.closeTo(2),
    ]);
    const quarter = blendPlayer(from, to, 0.25);
    expect(quarter.x).toBeCloseTo(1.1);
    expect(quarter.y).toBeCloseTo(0.05);
    expect(quarter.feetY).toBeCloseTo(0.025);
    expect(quarter.z).toBeCloseTo(-1.9);
    expect(quarter.yaw).toBeCloseTo(1.25);
  });

  it('turns the short way round', () => {
    const blended = blendPlayer(player({ yaw: 3 }), player({ yaw: -3 }), 0.5);
    expect(Math.cos(blended.yaw)).toBeCloseTo(-1);
    expect(Math.abs(Math.sin(blended.yaw))).toBeLessThan(0.01);
  });

  it('does not fly to a place that the player was put at', () => {
    const blended = blendPlayer(player({ y: -2 }), player({ z: 9 }), 0.1);
    expect(blended).toMatchObject({ x: 0, y: 0, z: 9 });
  });

  /** The camera of someone who stands somewhere and looks this way, as in the rules. */
  const seen = (x: number, z: number, yaw: number, pitch = 0, distance = 4.5): GameState => {
    const back = Math.cos(pitch) * distance;
    const camera = {
      x: x + 0.6 * Math.cos(yaw) + Math.sin(yaw) * back,
      y: 1.5 - Math.sin(pitch) * distance,
      z: z - 0.6 * Math.sin(yaw) + Math.cos(yaw) * back,
      ...{ yaw, pitch, distance },
    };
    return { player: player({ x, z, yaw }), camera } as GameState;
  };
  const between = (previous: GameState, current: GameState, blend: number): Camera =>
    blendCamera({ previous, current, blend });

  it('moves the camera with the player', () => {
    const half = between(seen(0, 0, 0), seen(0.1, -0.2, 0, -0.2, 4.3), 0.5);
    expect(half.x).toBeCloseTo(0.65);
    expect(half.pitch).toBeCloseTo(-0.1);
    expect(half.distance).toBeCloseTo(4.4);
  });

  it.each([0.1, 0.5, 1.5, 3])('keeps the player in place in a turn of %s rad', (turn) => {
    // How far to the side of the middle the player is seen.
    const aside = ({ x, z, yaw }: Camera): number => {
      const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)];
      return Math.atan2(-x * cos + z * sin, x * sin + z * cos);
    };
    const [from, to] = [seen(0, 0, 0.3), seen(0, 0, 0.3 + turn)];
    // Between the two the point beside the head cuts the corner a little.
    const most = turn > 1 ? 0.14 : 0.01;
    for (const blend of [0, 0.25, 0.5, 0.75, 1]) {
      const camera = between(from, to, blend);
      expect(Math.abs(aside(camera) - aside(from.camera)), `at ${blend}`).toBeLessThan(most);
      expect(camera.yaw).toBeCloseTo(0.3 + turn * blend);
    }
  });

  it('does not fly the camera to a place that the player was put at', () => {
    const to = seen(0, 9, 1);
    const camera = between(seen(0, 0, 0), to, 0.1);
    expect(camera.z).toBeCloseTo(to.camera.z);
    expect(camera.yaw).toBeCloseTo(1);
  });
});

describe('a monster as drawn', () => {
  it('knows where it hops', () => {
    const hops = monster({ phase: 'dodge', dodgeYaw: 1.25 });
    expect(blendMonster(hops, hops, 0.5).dodgeYaw).toBe(1.25);
  });

  const monster = (change: Partial<MonsterState>): MonsterState =>
    ({
      x: 0,
      y: 0,
      z: 0,
      yaw: 0,
      speed: 0,
      phase: 'windup',
      length: 30,
      ...change,
    }) as MonsterState;
  const ticks = (from: Partial<MonsterState>, to: Partial<MonsterState>, amount: number) =>
    blendMonster(monster(from), monster(to), amount).seconds / TICK_SECONDS;

  it('counts seconds since its phase began', () => {
    expect(ticks({ tick: 6 }, { tick: 7 }, 0.5)).toBeCloseTo(6.5);
    expect(ticks({ phase: 'approach', tick: 90 }, { tick: 1 }, 0)).toBe(0);
    expect(ticks({ phase: 'approach', tick: 90 }, { tick: 1 }, 0.5)).toBeCloseTo(0.5);
    // Staggered again.
    expect(ticks({ tick: 20 }, { tick: 1 }, 0.5)).toBeCloseTo(0.5);
    expect(blendMonster(monster({ tick: 1 }), monster({ tick: 2 }), 0).length).toBeCloseTo(0.5);
  });

  it('stands still in hit-stop', () => {
    expect(ticks({ tick: 7 }, { tick: 7 }, 0.1)).toBeCloseTo(7);
    expect(ticks({ tick: 7 }, { tick: 7 }, 0.9)).toBeCloseTo(7);
  });

  it('turns its attack with its body, and shows exactly what the rules hit in the end', () => {
    const lane = (yaw: number) => ({ x: 1, y: 0, z: 2, yaw, length: 4, width: 1.4 });
    const between = (from: Partial<MonsterState>, to: Partial<MonsterState>) =>
      blendLane(monster(from), monster(to), 0.5);
    expect(between({ lane: lane(1) }, { lane: lane(1.2) })?.yaw).toBeCloseTo(1.1);
    expect(between({ lane: lane(1.2) }, { lane: lane(1.2) })).toEqual(lane(1.2));
    expect(between({ lane: null }, { lane: lane(1.2) })).toEqual(lane(1.2));
    // No longer than it can hit.
    expect(between({ lane: lane(1) }, { phase: 'recover', lane: null })).toBeNull();

    // With its floor when that is flat, and not at all over steps, which it would dip into.
    const on = (yaw: number, y: number) => ({
      ...lane(yaw),
      ground: [
        [
          { x: 1, y: 0, z: 2 },
          { x: 1 - Math.sin(yaw), y, z: 2 - Math.cos(yaw) },
        ],
      ],
    });
    const end = between({ lane: on(1, 0) }, { lane: on(1.2, 0) })?.ground?.[0]?.[1];
    expect(end?.x).toBeCloseTo(1 - Math.sin(1.1));
    expect(end?.z).toBeCloseTo(2 - Math.cos(1.1));
    expect(between({ lane: on(1, 0.3) }, { lane: on(1.2, 0.3) })).toEqual(on(1.2, 0.3));
  });
});
