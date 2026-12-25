export interface Point {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** A place on the floor and the way someone there faces. 0 faces -Z; positive turns left. */
export interface Standing extends Point {
  readonly yaw: number;
}

/** An upright box. `x` and `z` are those of its middle, `y` is that of its underside. */
export interface Box extends Point {
  /** Along X. */
  readonly width: number;
  /** Along Y. */
  readonly height: number;
  /** Along Z. */
  readonly depth: number;
}

/** A rectangle on the ground, seen from above. */
export interface Area {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

/**
 * The strip of ground that an attack hits: it starts at the middle of its short side and runs
 * `length` metres the way it faces. The red shape on the ground is exactly this.
 */
export interface Lane extends Standing {
  readonly length: number;
  readonly width: number;
  /**
   * The floor that it covers: pieces with straight sides, each flat or sloped, going round. Without
   * them all of it is flat and as high as its start.
   */
  readonly ground?: readonly (readonly Point[])[];
}

/** The way someone looks: up and down is `pitch`, in radians, positive upwards. */
export function forwards(yaw: number, pitch = 0): Point {
  return {
    x: -Math.sin(yaw) * Math.cos(pitch),
    y: Math.sin(pitch),
    z: -Math.cos(yaw) * Math.cos(pitch),
  };
}

export function along(from: Point, direction: Point, distance: number): Point {
  return {
    x: from.x + direction.x * distance,
    y: from.y + direction.y * distance,
    z: from.z + direction.z * distance,
  };
}

/** The way from one place to another over the ground, as a yaw. */
export const yawTo = (from: Point, to: Point): number => Math.atan2(from.x - to.x, from.z - to.z);

/** How far to turn from one yaw to another, the short way round. Positive turns left. */
export const turnTo = (from: number, to: number): number =>
  Math.atan2(Math.sin(to - from), Math.cos(to - from));

/** The straight way from one place to another, one metre long. */
export function directionTo(from: Point, to: Point): Point {
  const far = howFar(from, to);
  return { x: (to.x - from.x) / far, y: (to.y - from.y) / far, z: (to.z - from.z) / far };
}

/** Of two directions that are one metre long. */
export const angleBetween = (a: Point, b: Point): number =>
  Math.acos(Math.min(1, Math.max(-1, a.x * b.x + a.y * b.y + a.z * b.z)));

/** Metres in a straight line. */
export const howFar = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/** Metres over the ground. */
export const distance = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.z - b.z);

export const inArea = (point: Point, area: Area): boolean => outside(point, area) === 0;

/** How far a point lies outside of an area, in metres. */
export const outside = ({ x, z }: Point, { minX, maxX, minZ, maxZ }: Area): number =>
  Math.hypot(Math.max(0, minX - x, x - maxX), Math.max(0, minZ - z, z - maxZ));

/** How far along a lane a point lies, in metres, or null when it lies beside it. */
export function alongLane(lane: Lane, point: Point): number | null {
  const ahead = forwards(lane.yaw);
  const [x, z] = [point.x - lane.x, point.z - lane.z];
  const along = x * ahead.x + z * ahead.z;
  const aside = Math.abs(x * ahead.z - z * ahead.x);
  return along < 0 || along > lane.length || aside > lane.width / 2 ? null : along;
}

/** The point of a flat or sloped piece of floor that is nearest to a place, seen from above. */
export function nearestOn(piece: readonly Point[], { x, z }: Pick<Point, 'x' | 'z'>): Point {
  let [normalX, normalY, normalZ] = [0, 0, 0];
  let [least, near] = [Infinity, piece[0] ?? { x, y: 0, z }];
  let sides = 0;
  for (const [i, a] of piece.entries()) {
    const b = piece[(i + 1) % piece.length] ?? a;
    normalX += (a.y - b.y) * (a.z + b.z);
    normalY += (a.z - b.z) * (a.x + b.x);
    normalZ += (a.x - b.x) * (a.y + b.y);
    const [toX, toZ] = [b.x - a.x, b.z - a.z];
    sides += Math.sign(toX * (z - a.z) - toZ * (x - a.x));
    const share = ((x - a.x) * toX + (z - a.z) * toZ) / (toX * toX + toZ * toZ || 1);
    const on = along(a, { x: toX, y: b.y - a.y, z: toZ }, Math.min(1, Math.max(0, share)));
    const far = Math.hypot(on.x - x, on.z - z);
    if (far < least) [least, near] = [far, on];
  }
  if (Math.abs(sides) < piece.length) return near;
  // Inside, and as high as the piece is there.
  const y = near.y - (normalX * (x - near.x) + normalZ * (z - near.z)) / normalY;
  return { x, y, z };
}

/** Whether two boxes share any space. Touching is not sharing, and neither is a rounding error. */
export function overlaps(a: Box, b: Box): boolean {
  const none = 1e-9;
  return (
    Math.abs(a.x - b.x) < (a.width + b.width) / 2 - none &&
    Math.abs(a.z - b.z) < (a.depth + b.depth) / 2 - none &&
    a.y < b.y + b.height - none &&
    b.y < a.y + a.height - none
  );
}
