/**
 * What the rules of the Guardian and its picture have to agree about: what a hand can do, what a blow
 * covers on the floor, and where a shot starts. `game/` may not load it and `render/` may load only
 * types from there. So the rules of task 3.5 get numbers of their own, and a test compares the two,
 * as for `TICK_SECONDS`. This file imports nothing, so that such a test is easy.
 *
 * The rules own when a blow happens and whom it hits. What they have to keep to:
 *
 * - The fight is meant for a player 5 to 9 m from the middle of the head. A target of a slam or a
 *   sweep lies between `TARGETS.nearest` and `TARGETS.farthest`, or a hand would have to be faster
 *   than can be seen, or go into its own head.
 * - A blow is struck by the hand that is nearer to its target. The other one would have to fly round
 *   the head, faster on its way than in the blow itself.
 * - A slam lands in the tick in which its wind-up is over: then the hand is down on `target`.
 * - A sweep runs through its strike, and `sweepAngle` says where the hand is.
 * - The shots of a volley leave during its strike, at `shotAt`, from `muzzle`.
 * - No blow winds up while the head is exposed: its eyes would warn of it out of an open mask, and
 *   the opening is the player's.
 */

export interface Place {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export type Blow = 'slam' | 'sweep' | 'volley';
export type HandAct =
  /** Between two blows, for as long as the rules like. */
  | 'hover'
  | Blow
  /** Stuck in the floor where a slowed slam has landed. */
  | 'stuck'
  /** Knocked away by Force, until it is back: the head should be `exposed` for as long. */
  | 'thrown';

export interface HandState {
  readonly act: HandAct;
  /** Only read for the three blows. After `recover` the rules go on with `hover`. */
  readonly phase: 'windup' | 'strike' | 'recover';
  /** Seconds since the act, or this phase of a blow, began. Frost lets them pass more slowly. */
  readonly seconds: number;
  /** Seconds that it lasts in all. Not read for `hover`. */
  readonly length: number;
  /**
   * In the world. Slam: the middle of the circle that it hits; two hands that come down at once need
   * theirs `COVERS.slam.apart` from each other. Sweep: the middle of the band. Both stay the same
   * from the wind-up to the end of the strike. Volley: whom it aims at, may move. Stuck: where the
   * slam has landed. Not read for the others.
   */
  readonly target: Place | null;
  /** By Frost. May change at any moment. */
  readonly slowed: boolean;
  /**
   * Thrown: the way in which Force pushes it, in the world, of any length: it flies about 2 m that way
   * before it turns to its side of the head. May be left out.
   */
  readonly push?: { readonly x: number; readonly z: number } | null;
}

/** Metres from the middle of the head to the target of a slam or a sweep. */
export const TARGETS = { nearest: 4.5, farthest: 9 } as const;

/** What the blows cover on the floor as they are drawn: metres and radians. */
export const COVERS = {
  /** A circle around `target`: from the wrist to the points of the fingers. */
  slam: { radius: 1.25, apart: 2.7 },
  /**
   * A band around the head through `target`: `across` metres to its inner and its outer side, and to
   * the left and right of it as far as `sweepHalf` says: `half` radians, but no more than `along`
   * metres, so that the hand winds up where the player can see it.
   */
  sweep: { half: 1.05, along: 3.6, across: 1.15 },
  /** One from each finger, the index first and the thumb last. */
  volley: { shots: 5 },
} as const;

/** How far a sweep goes to each side of its target, in radians around the head. */
export const sweepHalf = (radius: number): number =>
  Math.min(COVERS.sweep.half, COVERS.sweep.along / radius);

/**
 * Where the middle of a sweeping hand is, `share` of its strike being over: an angle around the head,
 * from 1 (its own side) to -1 (the other one), in units of `sweepHalf` from `target`.
 */
export const sweepAngle = (share: number): number => 1 - 2 * share * (1.2 - 0.2 * share);

/** The share of a volley's strike at which a finger shoots, counted from 0. */
export const shotAt = (finger: number): number => (finger + 0.5) / COVERS.volley.shots;

/** How far a phase is, from 0 to 1. */
export const shareOf = ({ seconds, length }: { seconds: number; length: number }): number =>
  length > 0 ? Math.min(1, Math.max(0, seconds / length)) : 1;

// ------------------------------------------------------------------------- the hand of a volley

/**
 * How the left hand hangs that shoots, seen from the head when it looks at the target: to its left,
 * up, ahead. The right one is its mirror image.
 */
const SHOOTS = {
  place: { x: 3, y: 3.1, z: 3.7 },
  /** How far the hand stands up, so that the player sees its palm and every finger. */
  raised: 1.05,
  /** Metres above the feet of whom it aims at. */
  breast: 1.1,
};
/**
 * The points of its straight fingers, from the middle of the palm: to the side of the little finger,
 * towards the back of the hand, along the fingers.
 */
const TIPS: readonly (readonly [number, number, number])[] = [
  [-0.655, -0.24, 1.465],
  [-0.17, -0.24, 1.605],
  [0.32, -0.26, 1.49],
  [0.71, -0.25, 1.125],
  [-1.29, -0.095, 0.315],
];
/** The ring finger of the right hand has lost its claw. */
const BROKEN = { finger: 2, tip: [0.295, -0.205, 1.37] } as const;

export interface VolleyHand {
  /** The middle of the palm. */
  readonly place: Place;
  /** Towards the target. */
  readonly way: Place;
  /** Ways of length 1: to the side of the little finger, to its back, and along the fingers. */
  readonly side: Place;
  readonly back: Place;
  readonly fingers: Place;
}

const unit = (x: number, y: number, z: number): Place => {
  const length = Math.hypot(x, y, z) || 1;
  return { x: x / length, y: y / length, z: z / length };
};
const across = (a: Place, b: Place): Place => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});

/**
 * How a left hand is held that shoots at `target`. Both are seen from the head: x to its left, z
 * ahead. For the right hand, x is turned round before and after.
 */
export function volleyHand(target: Place): VolleyHand {
  const angle = Math.atan2(target.x, target.z);
  const [sin, cos] = [Math.sin(angle), Math.cos(angle)];
  const { x, y, z } = SHOOTS.place;
  const place = { x: x * cos + z * sin, y, z: z * cos - x * sin };
  const way = unit(target.x - place.x, target.y + SHOOTS.breast - y, target.z - place.z);
  const fingers = unit(way.x, way.y + SHOOTS.raised, way.z);
  const sideways = across({ x: -way.x, y: 1, z: -way.z }, fingers);
  const side = unit(sideways.x, sideways.y, sideways.z);
  return { place, way, side, back: across(fingers, side), fingers };
}

/**
 * Where a shot of a volley starts, in the world: the point of a finger in the moment `shotAt`.
 * `hand` 0 is the left one, `head` where the Guardian stands and looks to, `target` whom it aims at.
 */
export function muzzle(
  hand: 0 | 1,
  finger: number,
  head: Place & { readonly yaw: number },
  target: Place,
): Place {
  const mirror = hand === 0 ? 1 : -1;
  const [sin, cos] = [Math.sin(head.yaw), Math.cos(head.yaw)];
  const [dx, dz] = [target.x - head.x, target.z - head.z];
  // Its left is at +x when it looks along -z turned by yaw, like everybody in the game.
  const seen = {
    x: mirror * (dz * sin - dx * cos),
    y: target.y - head.y,
    z: -dx * sin - dz * cos,
  };
  const { place, side, back, fingers } = volleyHand(seen);
  const broken = hand === 1 && finger === BROKEN.finger;
  const [a, b, c] = (broken ? BROKEN.tip : TIPS[finger]) ?? [0, 0, 0];
  const x = mirror * (place.x + a * side.x + b * back.x + c * fingers.x);
  const z = place.z + a * side.z + b * back.z + c * fingers.z;
  return {
    x: head.x - x * cos - z * sin,
    y: head.y + place.y + a * side.y + b * back.y + c * fingers.y,
    z: head.z + x * sin - z * cos,
  };
}
