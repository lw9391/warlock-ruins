/**
 * Finds out how the stones of a dead sentinel lie on the ground: they are dropped one after the
 * other, and physics settles each on a face that carries it. The game only gets where they end.
 *
 *   node tools/assets/sentinel/heap.ts        writes render/characters/sentinel/heap.ts
 */
import { writeFile } from 'node:fs/promises';
import RAPIER, { type RigidBody } from '@dimforge/rapier3d-compat';
import { format } from 'prettier';
import type { Vector3 } from 'three';
import { Euler, Quaternion } from 'three';
import type { BoneName } from '../../../render/characters/sentinel/rig.ts';
import { realSentinel, stonesOf } from './file.ts';

const FILE = 'render/characters/sentinel/heap.ts';
/** Where each stone is dropped: metres to the left and ahead, and turns around X, Y and Z. What
 * lies below comes first. */
const DROPS: readonly (readonly [
  BoneName,
  x: number,
  z: number,
  pitch: number,
  yaw: number,
  roll: number,
])[] = [
  ['foot_l', 0.42, -0.1, 0, 0.3, 0],
  ['foot_r', -0.44, -0.12, 0, -0.35, 0],
  ['shin_l', 0.36, -0.55, 1.45, 0.15, 0],
  ['shin_r', -0.36, -0.55, 1.45, -0.2, 0],
  ['pelvis', 0, -0.2, 1.4, 0.1, 0.05],
  ['chest', 0.02, 0.45, 1.5, 0.15, -0.05],
  ['thigh_l', 0.62, 0.42, -1.4, 0.45, 0],
  ['thigh_r', -0.62, 0.4, -1.4, -0.4, 0],
  ['tasset_l', 0.86, 0.02, 0.1, 0.3, -1.4],
  ['tasset_r', -0.86, -0.04, 0.1, -0.2, 1.4],
  ['waist', 0.02, -0.8, 1.3, 0.4, 0.2],
  ['ribs_l', 0.5, 1.35, 1.4, 0.3, 0.2],
  ['ribs_r', -0.3, 1.5, 1.4, -0.4, -0.2],
  ['core', 0.1, -1.1, -1.4, 0.3, 0.3],
  ['slab_l', 0.62, -1.2, -1.55, 0.45, 0],
  ['slab_r', -0.6, -1.15, -1.55, -0.35, 0.1],
  ['crest', -0.1, -2.0, -1.57, 0.3, 0.1],
  ['upperarm_l', 1.1, -0.4, 1.4, 0.4, -0.2],
  ['upperarm_r', -1.1, -0.35, 1.4, -0.5, 0.1],
  ['forearm_l', 1.1, 0.35, 0.2, 0.6, 0.2],
  ['forearm_r', -1.1, 0.4, 1.5, 0.3, 0.1],
  ['fist', -1.0, 1.15, -1.45, -0.25, 0.05],
  ['shoulder_l', 1.4, 0.0, 0.1, 0.5, -0.2],
  ['shoulder_r', -1.45, -0.1, -0.1, 0.4, 0.2],
  ['shield', 0.55, 1.12, -1.45, 0.25, 0.1],
  ['head', -0.4, 1.72, -1.25, -0.35, 0.2],
];
const STEP = 1 / 240;
/** Seconds that a stone has before the next one falls, and all of them at the end. */
const SETTLES = { each: 1.5, all: 6 };
/** Metres between a stone that is let go and what lies below it. */
const ABOVE = 0.02;
/** They stop rolling soon and do not bounce: heavy stones on sand. */
const STONE = { friction: 0.9, density: 2600, slows: 0.4, rolls: 1.5 };

await RAPIER.init();
const stones = stonesOf(await realSentinel());
const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
world.timestep = STEP;
world.createCollider(RAPIER.ColliderDesc.cuboid(20, 1, 20).setTranslation(0, -1, 0).setFriction(1));
const run = (seconds: number): void => {
  for (let i = 0; i < seconds / STEP; i++) world.step();
};

const cornersOf = (name: BoneName): readonly Vector3[] =>
  stones.filter(({ bone }) => bone === name).flatMap(({ corners }) => corners);
const bodies = new Map<BoneName, RigidBody>();

/** The highest corner of all that already lies in a box from above. */
function topWithin(
  [left, right]: readonly [number, number],
  [near, far]: readonly [number, number],
) {
  let top = 0;
  for (const [name, body] of bodies) {
    const turn = new Quaternion().copy(body.rotation());
    for (const corner of cornersOf(name)) {
      const { x, y, z } = corner.clone().applyQuaternion(turn).add(body.translation());
      if (x > left && x < right && z > near && z < far) top = Math.max(top, y);
    }
  }
  return top;
}
const spread = (values: readonly number[], at: number): [number, number] => [
  Math.min(...values) + at,
  Math.max(...values) + at,
];

for (const [name, x, z, pitch, yaw, roll] of DROPS) {
  const turn = new Quaternion().setFromEuler(new Euler(pitch, yaw, roll, 'YXZ'));
  const corners = cornersOf(name).map((corner) => corner.clone().applyQuaternion(turn));
  const top = topWithin(
    spread(
      corners.map((corner) => corner.x),
      x,
    ),
    spread(
      corners.map((corner) => corner.z),
      z,
    ),
  );
  const low = Math.min(...corners.map(({ y }) => y));
  const body = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(x, top - low + ABOVE, z)
      .setRotation(turn)
      .setLinearDamping(STONE.slows)
      .setAngularDamping(STONE.rolls)
      .setCcdEnabled(true),
  );
  for (const { bone, corners: own } of stones) {
    if (bone !== name) continue;
    const shape = RAPIER.ColliderDesc.convexHull(
      new Float32Array(own.flatMap((corner) => corner.toArray())),
    );
    if (!shape) throw new Error(`A stone of ${name} is flat`);
    world.createCollider(
      shape.setFriction(STONE.friction).setRestitution(0).setDensity(STONE.density),
      body,
    );
  }
  bodies.set(name, body);
  run(SETTLES.each);
}
run(SETTLES.all);

const rows = DROPS.map(([name]) => {
  const body = bodies.get(name);
  if (!body) throw new Error(`No ${name}`);
  const { x, y, z } = body.translation();
  const turn = body.rotation();
  const values = [x, y, z, turn.x, turn.y, turn.z, turn.w];
  return `${name}: [${values.map((value) => String(Number(value.toFixed(4)))).join(', ')}],`;
});
const text = `import type { BoneName } from './rig.ts';

/** Where a stone lies: metres to the left, up and ahead, and its turn as a quaternion. */
export type Rest = readonly [
  x: number, y: number, z: number, i: number, j: number, k: number, w: number,
];

/** The stones of a dead sentinel at rest. Written by tools/assets/sentinel/heap.ts, not by hand. */
export const HEAP: Readonly<Record<BoneName, Rest>> = {
${rows.join('\n')}
};
`;
await writeFile(
  FILE,
  await format(text, { parser: 'typescript', singleQuote: true, printWidth: 100 }),
);
console.log(`${FILE}: ${topWithin([-9, 9], [-9, 9]).toFixed(2)} m high`);
