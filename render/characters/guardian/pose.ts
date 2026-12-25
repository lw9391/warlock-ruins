import { Quaternion, Vector3 } from 'three';
import { FINGERS } from './rig.ts';

/** For each finger how far its three joints are bent towards the palm, and how far it is spread. */
export const TURNS = 4;

/**
 * A hand by itself, seen from the root. All of it is written down for the left one; the right hand
 * is its mirror image. At rest the fingers point ahead (+Z), the back of the hand up (+Y) and the
 * little finger to the left (+X).
 */
export interface HandPose {
  /**
   * The middle of the palm: x is its angle around the head, from straight ahead to the left, y its
   * height, z how far it is from the middle of the head. So whatever lies between two poses goes
   * round the head and never through it. Two angles that differ by a whole turn are the same place.
   */
  readonly place: Vector3;
  readonly turn: Quaternion;
  /** `TURNS` numbers for each of `FINGERS`, in radians. */
  readonly fingers: number[];
}

export const newPose = (): HandPose => ({
  place: new Vector3(),
  turn: new Quaternion(),
  fingers: FINGERS.flatMap(() => [0, 0, 0, 0]),
});

export function copyPose(from: HandPose, to: HandPose): void {
  to.place.copy(from.place);
  to.turn.copy(from.turn);
  from.fingers.forEach((value, i) => (to.fingers[i] = value));
}

/** The angle, height and distance of a place on the plain axes, and back. */
export const around = ({ x, y, z }: Vector3, to: Vector3): Vector3 =>
  to.set(Math.atan2(x, z), y, Math.hypot(x, z));
export const onAxes = ({ x, y, z }: Vector3, to: Vector3): Vector3 =>
  to.set(Math.sin(x) * z, y, Math.cos(x) * z);
/** The same angle, less than half a turn away from another one. */
export const nearest = (angle: number, other: number): number =>
  angle - 2 * Math.PI * Math.round((angle - other) / (2 * Math.PI));

const between = new Quaternion();

/** `to` becomes the pose between two others. */
export function mixPose(a: HandPose, b: HandPose, share: number, to: HandPose): void {
  to.place.lerpVectors(a.place, b.place, share);
  // `to` may be one of the two.
  to.turn.copy(between.slerpQuaternions(a.turn, b.turn, share));
  a.fingers.forEach((value, i) => (to.fingers[i] = value + ((b.fingers[i] ?? 0) - value) * share));
}

/** The joints of a finger from the palm outwards, and the spread. */
export type Shape = readonly [number, number, number, number];

/** Shapes of the whole hand. The thumb has its own, since it lies across. */
export const SHAPES = {
  flat: { fingers: [0.02, 0.04, 0.02, 0.06], thumb: [0, 0.05, 0.05, 0.1] },
  relaxed: { fingers: [0.26, 0.42, 0.3, 0.1], thumb: [0.2, 0.25, 0.2, 0.05] },
  /** Bent back, as far apart as they go. */
  open: { fingers: [-0.32, -0.05, 0.06, 0.24], thumb: [-0.3, -0.05, 0, 0.45] },
  claw: { fingers: [0.02, 0.62, 0.5, 0.18], thumb: [0.12, 0.5, 0.4, 0.25] },
  /** For the sweep: closed, a little hollow. */
  blade: { fingers: [0.12, 0.16, 0.14, -0.03], thumb: [0.1, 0.1, 0.1, 0.35] },
  /** For the volley: each finger points somewhere else. */
  fan: { fingers: [0.1, 0.16, 0.16, 0.3], thumb: [0, 0.05, 0.1, 0.4] },
  limp: { fingers: [0.42, 0.62, 0.45, 0.02], thumb: [0.35, 0.4, 0.3, -0.05] },
} as const satisfies Record<string, { fingers: Shape; thumb: Shape }>;
export type ShapeName = keyof typeof SHAPES;

/** To which side each finger spreads, and how far. The thumb goes away from the others. */
const SPREADS = [-0.8, -0.15, 0.5, 1.1, -1];
/** How much more each finger bends than the index does. */
const BENDS = [1, 1.02, 1.1, 1.25, 1];

/** Adds `share` of a shape to the fingers, on top of what is left of the present one. */
export function shape(pose: HandPose, name: ShapeName, share = 1): void {
  const { fingers, thumb } = SHAPES[name];
  FINGERS.forEach((finger, i) => {
    const wanted = finger === 'thumb' ? thumb : fingers;
    for (let joint = 0; joint < TURNS; joint++) {
      const factor = (joint === 3 ? SPREADS[i] : BENDS[i]) ?? 1;
      const at = i * TURNS + joint;
      const before = pose.fingers[at] ?? 0;
      pose.fingers[at] = before + ((wanted[joint] ?? 0) * factor - before) * share;
    }
  });
}

/** Bends one finger further: `amount` at its root, less towards its point. */
export function bend(pose: HandPose, finger: number, amount: number, further = 0.8): void {
  let now = amount;
  for (let joint = 0; joint < 3; joint++) {
    const at = finger * TURNS + joint;
    pose.fingers[at] = (pose.fingers[at] ?? 0) + now;
    now *= further;
  }
}

const [x, y, z] = [new Vector3(), new Vector3(), new Vector3()];
const [cx, cy, cz] = [new Quaternion(), new Quaternion(), new Quaternion()];
const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);
const Z = new Vector3(0, 0, 1);

/** The turn that lets the fingers point along `fingers`, with the back of the hand to `back`. */
export function facing(fingers: Vector3, back: Vector3, to: Quaternion): Quaternion {
  z.copy(fingers).normalize();
  x.crossVectors(back, z).normalize();
  y.crossVectors(z, x);
  // The same as from a matrix with these three columns, without one.
  const [m00, m11, m22] = [x.x, y.y, z.z];
  const trace = m00 + m11 + m22;
  if (trace > 0) {
    const s = 0.5 / Math.sqrt(trace + 1);
    return to.set((y.z - z.y) * s, (z.x - x.z) * s, (x.y - y.x) * s, 0.25 / s);
  }
  if (m00 > m11 && m00 > m22) {
    const s = 2 * Math.sqrt(1 + m00 - m11 - m22);
    return to.set(0.25 * s, (y.x + x.y) / s, (z.x + x.z) / s, (y.z - z.y) / s);
  }
  if (m11 > m22) {
    const s = 2 * Math.sqrt(1 + m11 - m00 - m22);
    return to.set((y.x + x.y) / s, 0.25 * s, (z.y + y.z) / s, (z.x - x.z) / s);
  }
  const s = 2 * Math.sqrt(1 + m22 - m00 - m11);
  return to.set((z.x + x.z) / s, (z.y + y.z) / s, 0.25 * s, (x.y - y.x) / s);
}

/**
 * Tilts a hand in its own directions, after whatever turned it before: `nod` lets the fingers sink,
 * `twist` turns it to its left, `roll` lifts the side of the thumb.
 */
export function tilt(turn: Quaternion, nod: number, twist: number, roll: number): void {
  turn.multiply(cy.setFromAxisAngle(Y, twist));
  turn.multiply(cx.setFromAxisAngle(X, nod));
  turn.multiply(cz.setFromAxisAngle(Z, -roll));
}

/** From 0 to 1 without a jerk at either end, softer than `ease`: heavy things start slowly. */
export function heave(t: number): number {
  const s = Math.min(1, Math.max(0, t));
  return s * s * s * (10 - 15 * s + 6 * s * s);
}

/** How far a stretch from `from` to `to` has been passed, 0 to 1. */
export const within = (from: number, to: number, t: number): number =>
  Math.min(1, Math.max(0, (t - from) / (to - from)));
/** Up and down again between two moments, 0 at both. */
export const hump = (from: number, to: number, t: number): number =>
  Math.sin(Math.PI * within(from, to, t)) ** 2;
