import { Vector3 } from 'three';
import type { Outlines } from './outline.ts';
import type { BoneName, Joint, Rig } from './rig.ts';

/** The plate of the shield, seen from the shield's joint: its middle, and half its width and height
 * (`shield` in tools/assets/sentinel/body.py). Metres. */
const PLATE = { x: -0.22, y: -0.325, wide: 0.5, high: 0.68 };
/** How far ahead of that joint anything may be that the plate covers. Its back begins at 0.2. */
const COVERS = 0.24;
/** Beside the plate everything may be further ahead: so many metres for each metre beside it. */
const BESIDE = 2.5;
/** What has to stay behind it. The arm is what holds it, so it comes along when the plate moves. */
const BEHIND = [
  'forearm_l',
  'upperarm_l',
  'shoulder_l',
  'chest',
  'ribs_l',
  'head',
] as const satisfies readonly BoneName[];

/** An arm does not fold flat: so far ahead of the shoulder the hand stays at least when it is right
 * before it, and how quickly that ends beside it. Metres. Without it the arm would turn over when
 * the hand passes the shoulder. */
const FOLDS = { ahead: 0.5, beside: 0.75 };

const way = new Vector3();

/** The same for the shoulder alone, before the arm is posed. The hand is to come to `hand`, and the
 * plate faces `facing`. */
export function missingFold(rig: Rig, hand: Vector3, facing: Vector3): number {
  rig.hanging('upperarm_l', way).sub(hand).negate();
  const ahead = way.dot(facing);
  const beside = Math.sqrt(Math.max(0, way.lengthSq() - ahead * ahead)) / FOLDS.beside;
  const missing = FOLDS.ahead * Math.exp(-beside * beside) - ahead;
  // Without a corner where it begins, and only as far as the shoulder is really in the way.
  return Math.exp(-beside * beside) * eased(missing, 0.03);
}

/** Never less than 0 or `missing`, and without a corner where that begins, in `metres`. */
export const eased = (missing: number, metres: number): number =>
  missing > metres * 30 ? missing : metres * Math.log1p(Math.exp(missing / metres));

/** Metres by which the plate has to go ahead, so that no arm or shoulder comes out of its front; less
 * than 0 if there is room left. */
export function missingAhead(rig: Rig, outlines: Outlines): number {
  const shield = rig.joint('shield');
  let most = -Infinity;
  for (const name of BEHIND) {
    most = Math.max(most, aheadOf(shield, rig.joint(name), outlines[name]));
  }
  return most;
}

function aheadOf(shield: Joint, { place, turn }: Joint, corners: readonly Vector3[]): number {
  // Both turns as one: from the stone to the shield. Written out, since this runs for every corner.
  const [ax, ay, az, aw] = [-shield.turn.x, -shield.turn.y, -shield.turn.z, shield.turn.w];
  const { x: bx, y: by, z: bz, w: bw } = turn;
  const x = ax * bw + aw * bx + ay * bz - az * by;
  const y = ay * bw + aw * by + az * bx - ax * bz;
  const z = az * bw + aw * bz + ax * by - ay * bx;
  const w = aw * bw - ax * bx - ay * by - az * bz;
  const [dx, dy, dz] = [
    place.x - shield.place.x,
    place.y - shield.place.y,
    place.z - shield.place.z,
  ];
  // The way between both joints, seen from the shield.
  const [tx, ty, tz] = [2 * (ay * dz - az * dy), 2 * (az * dx - ax * dz), 2 * (ax * dy - ay * dx)];
  const across = dx + aw * tx + ay * tz - az * ty;
  const up = dy + aw * ty + az * tx - ax * tz;
  const ahead = dz + aw * tz + ax * ty - ay * tx;
  let most = -Infinity;
  for (const corner of corners) {
    const side =
      across +
      corner.x * (1 - 2 * (y * y + z * z)) +
      corner.y * 2 * (x * y - w * z) +
      corner.z * 2 * (x * z + w * y);
    const high =
      up +
      corner.x * 2 * (x * y + w * z) +
      corner.y * (1 - 2 * (x * x + z * z)) +
      corner.z * 2 * (y * z - w * x);
    const deep =
      ahead +
      corner.x * 2 * (x * z - w * y) +
      corner.y * 2 * (y * z + w * x) +
      corner.z * (1 - 2 * (x * x + y * y));
    const beside =
      Math.max(0, Math.abs(side - PLATE.x) - PLATE.wide) +
      Math.max(0, Math.abs(high - PLATE.y) - PLATE.high);
    most = Math.max(most, deep - COVERS - beside * BESIDE);
  }
  return most;
}
