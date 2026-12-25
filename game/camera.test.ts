import { beforeAll, describe, expect, it } from 'vitest';
import { follow, look } from './camera.ts';
import type { Level } from './level.ts';
import { startMonster } from './monsters.ts';
import { startObject } from './objects.ts';
import { Physics } from './physics.ts';
import { along, forwards } from './shapes.ts';
import { ahead, FLOOR, testLevel } from './test-level.ts';
import { AIM_REACH, CAMERA } from './tuning.ts';

const FEET = { x: 0, y: 0, z: 0 };

/** The level as it is at the start. */
async function build(change: Partial<Level> = {}): Promise<Physics> {
  const level = testLevel(change);
  const physics = await Physics.create(level);
  physics.arrange({
    objects: level.objects.map(startObject),
    monsters: level.monsters.map(startMonster),
  });
  return physics;
}

describe('the camera', () => {
  let open: Physics;
  beforeAll(async () => {
    open = await build();
  });

  it('is behind the player and a little to the right', () => {
    const { camera } = look(open, FEET, 0, 0);
    expect(camera.x).toBeCloseTo(CAMERA.right);
    expect(camera.y).toBeCloseTo(CAMERA.pivotHeight);
    expect(camera.z).toBeCloseTo(CAMERA.behind);
    expect(camera.distance).toBeCloseTo(CAMERA.behind);
  });

  it('turns about the player', () => {
    // Looking west: behind is east, and the right is north.
    const { camera } = look(open, FEET, Math.PI / 2, 0);
    expect(camera.x).toBeCloseTo(CAMERA.behind);
    expect(camera.z).toBeCloseTo(-CAMERA.right);
  });

  it('tilts no further than it may', () => {
    expect(look(open, FEET, 0, 1.5).camera.pitch).toBe(CAMERA.highestPitch);
    expect(look(open, FEET, 0, -1.5).camera.pitch).toBe(CAMERA.lowestPitch);
    expect(look(open, FEET, 0, -0.5).camera.pitch).toBe(-0.5);
  });

  it('follows the height of the feet softly, never too far behind', () => {
    expect(follow(0, 0.38)).toBeCloseTo(0.38 * CAMERA.following);
    expect(follow(5, 0)).toBe(CAMERA.mostBehind);
    expect(follow(0, 5)).toBe(5 - CAMERA.mostBehind);
    expect(look(open, FEET, 0, 0, 0.3).camera.y).toBeCloseTo(CAMERA.pivotHeight + 0.3);
  });

  it('stays below a ceiling, however far it is behind the feet', async () => {
    const roof = { ...FLOOR, y: 1.95 };
    const physics = await build({ solids: [FLOOR, roof] });
    expect(look(physics, FEET, 0, 0, 0.45).camera.y).toBeLessThanOrEqual(1.95 - CAMERA.radius);
  });

  it('stays above the floor when it looks up', () => {
    const { camera } = look(open, FEET, 0, CAMERA.highestPitch);
    expect(camera.y).toBeGreaterThanOrEqual(CAMERA.radius);
    expect(camera.distance).toBeLessThan(CAMERA.behind);
  });

  it('comes nearer when a wall is behind the player', async () => {
    const wall = { ...ahead(3, 4, 1, 40) };
    const { camera } = look(await build({ solids: [FLOOR, wall] }), FEET, 0, 0);
    expect(camera.z).toBeCloseTo(2 - CAMERA.radius, 1);
    expect(camera.z).toBeLessThanOrEqual(2 - CAMERA.radius);
  });

  it('comes nearer to the head when a wall is beside the player', async () => {
    const wall = { x: 1, y: 0, z: 0, width: 1.2, height: 4, depth: 40 };
    const { camera } = look(await build({ solids: [FLOOR, wall] }), FEET, 0, 0);
    expect(camera.x).toBeLessThanOrEqual(0.4 - CAMERA.radius);
    // The wall at its side does not push it forwards.
    expect(camera.distance).toBeCloseTo(CAMERA.behind);
  });

  it('sees what is under the reticle, however near something behind has pushed it', async () => {
    const target = ahead(-6, 4, 1, 40);
    const free = look(await build({ solids: [FLOOR, target] }), FEET, 0.3, 0.1);
    const wall = { ...ahead(2.5, 4, 1, 40) };
    const pushed = look(await build({ solids: [FLOOR, target, wall] }), FEET, 0.3, 0.1);
    expect(pushed.camera.distance).toBeLessThan(free.camera.distance - 1);
    expect(pushed.aim).toEqual(free.aim);
    for (const { camera, aim } of [free, pushed]) {
      const away = Math.hypot(aim.x - camera.x, aim.y - camera.y, aim.z - camera.z);
      const seen = along(camera, forwards(camera.yaw, camera.pitch), away);
      expect(seen.x).toBeCloseTo(aim.x, 4);
      expect(seen.y).toBeCloseTo(aim.y, 4);
      expect(seen.z).toBeCloseTo(aim.z, 4);
    }
  });
});

describe('the reticle', () => {
  const vines = { ...ahead(-5, 3, 0.5), id: 'vines', kind: 'vines' as const };
  const aim = async (level: Partial<Level>, yaw = 0) => look(await build(level), FEET, yaw, 0).aim;

  it('finds the first thing in front of the player', async () => {
    const found = await aim({ solids: [FLOOR, ahead(-8, 3, 1)], objects: [vines] });
    expect(found.on).toBe('vines');
    expect(found.z).toBeCloseTo(-5);
    const covered = await aim({ solids: [FLOOR, ahead(-3, 3, 1)], objects: [vines] });
    expect(covered.on).toBeNull();
    expect(covered.z).toBeCloseTo(-3);
  });

  it('finds monsters, traps and shrines too', async () => {
    const place = { x: CAMERA.right, y: 0.6, z: -5, yaw: 0 };
    const region = { minX: -9, maxX: 9, minZ: -9, maxZ: 9 };
    const jaguar = { ...place, id: 'jaguar', kind: 'jaguar' as const, region };
    expect((await aim({ monsters: [jaguar] })).on).toBe('jaguar');
    const shrine = { ...ahead(-5, 2, 1), id: 'shrine', stand: place };
    expect((await aim({ shrines: [shrine] })).on).toBe('shrine');
    const lane = { ...place, length: 1, width: 1 };
    const darts = { ...ahead(-5, 2, 1), id: 'darts', kind: 'darts' as const, plate: region, lane };
    expect((await aim({ traps: [darts] })).on).toBe('darts');
  });

  it('gives nothing hidden away', async () => {
    const hidden = { ...vines, hidden: true as const };
    // Solid, though hidden, as a false wall is: the ray ends there as at any stone.
    const found = await aim({ objects: [hidden] });
    expect(found).toMatchObject({ on: null });
    expect(found.z).toBeCloseTo(-5);
    const step = { ...vines, kind: 'step' as const, hidden: true as const };
    const through = await aim({ solids: [FLOOR, ahead(-8, 3, 1)], objects: [step] });
    expect(through.z).toBeCloseTo(-8);
  });

  it('ignores what is between the camera and the player', async () => {
    const behind = { ...vines, z: 2, id: 'behind' };
    expect((await aim({ objects: [behind, vines] })).on).toBe('vines');
  });

  it('ends in thin air when there is nothing', async () => {
    expect(await aim({})).toMatchObject({ on: null, z: -AIM_REACH });
  });
});
