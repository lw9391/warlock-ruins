import {
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Matrix4,
  Mesh,
  Vector3,
  type Material,
  type Object3D,
} from 'three';
import { boneOf } from './pose.ts';

const WOOD = '#4A3A33';
const TRIM = '#E8DCC0';

/** Metres along the staff from where the hand holds it. */
const LOW = -0.82;
const HIGH = 0.86;
/** Where the orb floats, just above the end. */
export const ORB = 1.04;
const ORB_RADIUS = 0.075;

/** Outlines of round parts, from below: height and radius in metres. */
type Outline = readonly (readonly [height: number, radius: number])[];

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
  const positions: number[] = [];
  const colours: number[] = [];
  const glows: number[] = [];
  // Built from plain triangles: Three's own shapes would add to what every player downloads.
  const add = (
    outline: Outline,
    sides: number,
    colour: string,
    place = new Matrix4(),
    glow = 0,
  ): void => {
    const { r, g, b } = new Color(colour);
    const point = ([height, radius]: readonly [number, number], side: number): Vector3 => {
      const angle = (side / sides) * 2 * Math.PI;
      return new Vector3(Math.sin(angle) * radius, height, Math.cos(angle) * radius).applyMatrix4(
        place,
      );
    };
    outline.slice(1).forEach((upper, i) => {
      const lower = outline[i] ?? upper;
      for (let side = 0; side < sides; side++) {
        const [a, c] = [point(lower, side), point(upper, side)];
        const [b1, d] = [point(lower, side + 1), point(upper, side + 1)];
        // At the end of a round part, one of the two triangles has no size.
        const faces = [lower[1] > 0 ? [a, b1, d] : [], upper[1] > 0 ? [a, d, c] : []];
        for (const corner of faces.flat()) {
          positions.push(...corner.toArray());
          colours.push(r, g, b);
          glows.push(glow);
        }
      }
    });
  };
  add(SHAFT, 7, WOOD);
  add(HEAD, 7, TRIM);
  add(FOOT, 7, TRIM);
  // Three claws hold the space in which the orb floats.
  for (const turn of [0, 1, 2].map((k) => (k * 2 * Math.PI) / 3)) {
    const place = new Matrix4()
      .makeRotationY(turn)
      .multiply(new Matrix4().makeTranslation(0.024, HIGH + 0.02, 0))
      .multiply(new Matrix4().makeRotationZ(-0.35));
    add(CLAW, 5, TRIM, place);
  }
  add(BALL, 12, '#FFFFFF', new Matrix4(), 1);

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new Float32BufferAttribute(colours, 3));
  geometry.setAttribute('_glow', new Float32BufferAttribute(glows, 1));
  geometry.computeVertexNormals();
  const staff = new Mesh(geometry, material);
  staff.name = 'staff';
  staff.castShadow = true;
  staff.receiveShadow = true;
  return staff;
}

/**
 * Puts the staff into the closed right hand of a body that is in the pose of a clip: in the middle
 * of the circle on which the joints of each finger lie.
 */
export function holdStaff(staff: Mesh, body: Object3D): void {
  const hand = boneOf(body, 'weapon_r');
  hand.add(staff);
  body.updateMatrixWorld(true);
  const middles = ['index', 'middle', 'ring'].map((finger) => {
    const joint = (k: number): Vector3 =>
      hand.worldToLocal(boneOf(body, `${finger}_0${k}_r`).getWorldPosition(new Vector3()));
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
  for (const middle of middles) staff.position.addScaledVector(middle, 1 / middles.length);
  // Along the staff the bone itself is right.
  staff.position.y = 0;
}
