import { Scene } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { Game } from '../game/game.ts';
import { Physics } from '../game/physics.ts';
import { along, alongLane, forwards, yawTo, type Lane, type Point } from '../game/shapes.ts';
import { play, still } from '../game/test-play.ts';
import { PLAYER_RADIUS, STEP_HEIGHT } from '../game/tuning.ts';
import { GREY_ROOM } from '../levels/grey-room.ts';
import { cornersOf, Lanes, MOST_CORNERS } from '../render/effects/lanes.ts';

const LANE: Lane = { x: 3, y: 0.7, z: -2, yaw: 0.8, length: 6, width: 1.6 };

/** The corners by the rules' own arithmetic. */
function rulesCorners({ x, y, z, yaw, length, width }: Lane) {
  const start = { x, y, z };
  const right = forwards(yaw - Math.PI / 2);
  return (
    [
      [-1, 0],
      [1, 0],
      [1, length],
      [-1, length],
    ] as const
  ).map(([side, far]) => along(along(start, right, (side * width) / 2), forwards(yaw), far));
}

/** The corners of all triangles of the first shape. */
function drawn(lanes: Lanes): Point[] {
  const geometry = lanes.shown[0]?.geometry;
  const position = geometry?.getAttribute('position');
  if (!geometry || !position) throw new Error('Nothing is drawn');
  return Array.from({ length: geometry.drawRange.count }, (_, i) => ({
    x: position.getX(i),
    y: position.getY(i),
    z: position.getZ(i),
  }));
}

describe('the red shape on the ground', () => {
  it.each([0, 0.8, Math.PI / 2, -2.5])('covers exactly the lane, turned by %s', (yaw) => {
    const lane = { ...LANE, yaw };
    cornersOf(lane).forEach((corner, i) => {
      const wanted = rulesCorners(lane)[i];
      expect(corner.x).toBeCloseTo(wanted?.x ?? NaN);
      expect(corner.y).toBeCloseTo(wanted?.y ?? NaN);
      expect(corner.z).toBeCloseTo(wanted?.z ?? NaN);
    });
  });

  it('is drawn with these corners, once for each attack, and filled as far as told', () => {
    const lanes = new Lanes(new Scene());
    lanes.begin();
    lanes.add(LANE, 0.4);
    lanes.add({ ...LANE, x: 9 }, 1);
    expect(lanes.shown).toHaveLength(2);
    const corners = drawn(lanes);
    for (const { x, y, z } of rulesCorners(LANE)) {
      // A little above the floor.
      const near = corners.map((one) => Math.hypot(one.x - x, one.y - 0.03 - y, one.z - z));
      expect(Math.min(...near)).toBeLessThan(1e-4);
    }
    expect(corners).toHaveLength(6);
    const filled = lanes.shown.map(({ material }) => Number(material.uniforms['filled']?.value));
    expect(filled).toEqual([0.4, 1]);
    lanes.begin();
    expect(lanes.shown).toHaveLength(0);
  });
});

describe('the red shape on uneven ground', () => {
  let physics: Physics;
  let game: Game;
  beforeAll(async () => {
    physics = await Physics.create(GREY_ROOM);
    game = await Game.create(GREY_ROOM);
    physics.arrange(game.start);
  });

  const shown = (lane: Lane): (readonly [Point, Point, Point])[] => {
    const lanes = new Lanes(new Scene());
    lanes.begin();
    lanes.add(lane, 1);
    const corners = drawn(lanes);
    expect(corners.length).toBeLessThan(MOST_CORNERS);
    const triangles: (readonly [Point, Point, Point])[] = [];
    for (let i = 0; i + 2 < corners.length; i += 3) {
      triangles.push(corners.slice(i, i + 3) as unknown as [Point, Point, Point]);
    }
    return triangles;
  };
  const sizeOf = ([a, b, c]: readonly [Point, Point, Point]): number =>
    Math.abs((b.x - a.x) * (c.z - a.z) - (c.x - a.x) * (b.z - a.z)) / 2;
  const mix = ([a, b, c]: readonly [Point, Point, Point], [i, j, k]: readonly number[]): Point =>
    along(along(along({ x: 0, y: 0, z: 0 }, a, i ?? 0), b, j ?? 0), c, k ?? 0);

  // Where the jaguar stands, and where the player.
  it.each([
    ['up the stairs', [6.6, 0, 3.7], [9.9, 1.2, 3.9]],
    ['down the stairs', [10.4, 1.2, 3.75], [7.2, 0, 3.6]],
    ['across the stairs', [7.2, 0, 2.6], [9.8, 0.9, 4.4]],
    ['up steep stairs', [7.6, 0, -4], [10.6, 1.52, -3.6]],
    ['up the ramp', [5.9, 0, -0.3], [9.3, 0.95, -0.2]],
    ['down the ramp', [10.4, 1.2, -0.3], [7.3, 0.22, -0.2]],
    ['along the edge of the terrace', [13.2, 1.2, 8.6], [10.7, 1.2, 8.6]],
    ['below the edge of the terrace', [13.2, 0, 9.5], [10.7, 0, 9.5]],
    ['beside the pit', [-4.5, 0, -12.4], [-8.4, 0, -12.4]],
  ] as const)('lies on the floor %s, and under the player', (_, [x, y, z], [px, py, pz]) => {
    const yaw = yawTo({ x, y, z }, { x: px, y: py, z: pz });
    const strip = { x, y, z, yaw, length: 5, width: 1.4 };
    const lane = { ...strip, ground: physics.groundOf(strip) };
    const triangles = shown(lane);
    // The fronts of steps stand upright and have no size from above.
    const floors = triangles.filter((one) => sizeOf(one) > 1e-3);
    let isUnderPlayer = false;
    for (const triangle of floors) {
      for (let i = 1; i < 12; i++) {
        for (let j = 1; i + j < 12; j++) {
          const at = mix(triangle, [i / 12, j / 12, (12 - i - j) / 12]);
          const floor = physics.floorUnder({ ...at, y: at.y + STEP_HEIGHT / 2 }, 9)?.y ?? NaN;
          expect(at.y - floor).toBeGreaterThan(0.02);
          expect(at.y - floor).toBeLessThan(0.04);
          const far = alongLane({ ...strip, width: 1.401 }, at);
          expect(far).not.toBeNull();
          // Nothing of what lies more than a step above or below the middle.
          const middle = along({ ...strip, y: 3 }, forwards(yaw), far ?? 0);
          const height = physics.floorUnder(middle, 9)?.y ?? NaN;
          expect(Math.abs(at.y - 0.03 - height)).toBeLessThan(STEP_HEIGHT + 1e-3);
          const isNear = Math.hypot(at.x - px, at.z - pz) < 0.3;
          isUnderPlayer ||= isNear && Math.abs(at.y - py) < 0.05;
        }
      }
    }
    expect(isUnderPlayer).toBe(true);
    // Where all of it can be stood on, all of it is there.
    const size = floors.reduce((sum, one) => sum + sizeOf(one), 0);
    expect(size).toBeLessThan(5 * 1.4 + 1e-3);
    expect(size).toBeGreaterThan(5 * 1.4 * 0.4);
  });

  it('ends at an edge, and does not go on below it', () => {
    const strip = { x: 11.5, y: 1.2, z: 5.75, yaw: Math.PI / 2, length: 5, width: 0.4 };
    const corners = shown({ ...strip, ground: physics.groundOf(strip) }).flat();
    expect(Math.min(...corners.map(({ x }) => x))).toBeCloseTo(10);
    expect(corners.every(({ y }) => Math.abs(y - 1.23) < 1e-4)).toBe(true);
  });

  it('is drawn anew when the lane has turned', () => {
    const lanes = new Lanes(new Scene());
    const [first, second] = [LANE, { ...LANE, yaw: LANE.yaw + 0.3 }].map((lane) => {
      lanes.begin();
      lanes.add(lane, 0.5);
      return drawn(lanes);
    });
    expect(second).not.toEqual(first);
    const fresh = new Lanes(new Scene());
    fresh.begin();
    fresh.add({ ...LANE, yaw: LANE.yaw + 0.3 }, 0.5);
    expect(second).toEqual(drawn(fresh));
  });

  it('shows the fronts of the steps, which are all that is seen from below', () => {
    const strip = { x: 10.4, y: 1.2, z: 3.75, yaw: Math.PI / 2, length: 4, width: 1.4 };
    const lane = { ...strip, ground: physics.groundOf(strip) };
    const fronts = shown(lane).filter((one) => sizeOf(one) < 1e-4);
    for (const edge of [9.65, 9.3, 8.95, 8.6]) {
      const its = fronts.flat().filter(({ x }) => Math.abs(x - (edge - 0.03)) < 1e-3);
      expect(its.length, `${edge}`).toBeGreaterThanOrEqual(6);
      const [low, high] = [Math.min(...its.map(({ y }) => y)), Math.max(...its.map(({ y }) => y))];
      expect(high - low).toBeCloseTo(0.3);
    }
  });

  it('is under everybody who is hit, wherever they fight on the terrace', () => {
    let hits = 0;
    for (const [x, y, z] of [
      ...[
        [7.6, 0.4, 7.2],
        [9.8, 1.2, 7.6],
        [11, 1.2, 8.6],
        [8.8, 0.35, 4.6],
      ],
      ...[
        [9.9, 1.2, 2.7],
        [8.2, 0.6, -0.2],
        [9.7, 1.2, 0.8],
        [8.9, 0.8, -4.6],
        [9.7, 0, 1.4],
      ],
    ] as [number, number, number][]) {
      const player = { ...game.start.player, x, y: y + 0.1, z, onGround: false, health: 1e6 };
      const monsters = game.start.monsters.map((one) => ({
        ...{ ...one, x: 5, z: z + 0.4, phase: 'approach' as const, angryTicks: 360 },
      }));
      const { states } = play(game, { ...game.start, player, monsters }, still(1500));
      for (const [i, state] of states.entries()) {
        const before = states[i - 1];
        if (!before || state.player.health === before.player.health) continue;
        hits++;
        const lane = state.monsters[0]?.lane;
        if (!lane) throw new Error('Hit by nothing');
        const feet = state.player;
        const stands = shown(lane).some((triangle) =>
          Array.from({ length: 66 }, (_, k) => [k % 11, Math.floor(k / 11)])
            .map(([a = 0, b = 0]) => [a / 10, (b / 10) * (1 - a / 10)] as const)
            .map(([a, b]) => mix(triangle, [a, b, 1 - a - b]))
            .some(
              (at) =>
                Math.hypot(at.x - feet.x, at.z - feet.z) < PLAYER_RADIUS + 0.1 &&
                Math.abs(at.y - feet.y) < STEP_HEIGHT + 0.04,
            ),
        );
        expect(stands, `${feet.x}, ${feet.y}, ${feet.z}`).toBe(true);
      }
    }
    expect(hits).toBeGreaterThan(20);
  });
});
