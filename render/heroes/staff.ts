import { Matrix4, Vector3, type Material, type Mesh, type Object3D } from 'three';
import { boneOf } from './pose.ts';
import { RoundParts, type Outline } from './round-parts.ts';

const WOOD = '#4A3A33';
const TRIM = '#E8DCC0';

/** Metres along the staff from where the hand holds it. */
const LOW = -1;
const HIGH = 0.68;
/** Where the orb floats, just above the end. */
export const ORB = 0.86;
const ORB_RADIUS = 0.075;

const SHAFT: Outline = [
  [LOW, 0.014],
  [HIGH, 0.018],
];
const FOOT: Outline = [
  [LOW - 0.045, 0],
  [LOW - 0.045, 0.01],
  [LOW + 0.045, 0.022],
  [LOW + 0.045, 0.014],
];
const HEAD: Outline = [
  [HIGH - 0.035, 0.018],
  [HIGH - 0.035, 0.02],
  [HIGH + 0.035, 0.034],
  [HIGH + 0.035, 0],
];
const CLAW: Outline = [
  [0, 0.012],
  [0.15, 0.004],
  [0.15, 0],
];
const BALL: Outline = Array.from({ length: 9 }, (_, i) => {
  const angle = (i / 8 - 0.5) * Math.PI;
  return [ORB + Math.sin(angle) * ORB_RADIUS, Math.cos(angle) * ORB_RADIUS] as const;
});

/** The staff that every hero carries, along +Y, with the hand at 0. One mesh, one draw call. */
export function createStaff(material: Material): Mesh {
  const parts = new RoundParts();
  parts.add(SHAFT, 7, WOOD);
  parts.add(HEAD, 7, TRIM);
  parts.add(FOOT, 7, TRIM);
  // Three claws hold the space in which the orb floats.
  for (const turn of [0, 1, 2].map((k) => (k * 2 * Math.PI) / 3)) {
    const place = new Matrix4()
      .makeRotationY(turn)
      .multiply(new Matrix4().makeTranslation(0.024, HIGH + 0.02, 0))
      .multiply(new Matrix4().makeRotationZ(-0.35));
    parts.add(CLAW, 5, TRIM, place);
  }
  parts.add(BALL, 12, '#FFFFFF', new Matrix4(), 1);

  const staff = parts.mesh(material);
  staff.name = 'staff';
  return staff;
}

/** Puts the staff into the closed right hand of a body that is in the pose of a clip. */
export function holdStaff(staff: Mesh, body: Object3D): void {
  const hand = boneOf(body, 'weapon_r');
  hand.add(staff);
  body.updateMatrixWorld(true);
  staff.position.copy(middleOfFist(body, 'r', hand));
  // Along the staff the bone itself is right.
  staff.position.y = 0;
}

/**
 * The middle of what a closed hand holds, seen from `space`: that of the circle on which the joints
 * of each finger lie. The body's matrices must be up to date.
 */
export function middleOfFist(body: Object3D, side: 'l' | 'r', space: Object3D): Vector3 {
  const middles = ['index', 'middle', 'ring'].map((finger) => {
    const joint = (k: number): Vector3 =>
      space.worldToLocal(boneOf(body, `${finger}_0${k}_${side}`).getWorldPosition(new Vector3()));
    const [a, b, c] = [joint(1), joint(2), joint(3)];
    // The shares of the corners in the middle of the circle around a triangle.
    const [x, y, z] = [b.distanceToSquared(c), c.distanceToSquared(a), a.distanceToSquared(b)];
    const shares = [x * (y + z - x), y * (z + x - y), z * (x + y - z)] as const;
    const total = shares[0] + shares[1] + shares[2];
    return a
      .multiplyScalar(shares[0] / total)
      .addScaledVector(b, shares[1] / total)
      .addScaledVector(c, shares[2] / total);
  });
  return middles.reduce((sum, middle) => sum.addScaledVector(middle, 1 / 3), new Vector3());
}
