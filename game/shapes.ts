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

/** Whether a point lies in an area, or at most `margin` metres outside it. */
export const inArea = ({ x, z }: Point, { minX, maxX, minZ, maxZ }: Area, margin = 0): boolean =>
  x >= minX - margin && x <= maxX + margin && z >= minZ - margin && z <= maxZ + margin;

/** How far along a lane a point lies, in metres, or null when it lies beside it. */
export function alongLane(lane: Lane, point: Point): number | null {
  const ahead = forwards(lane.yaw);
  const [x, z] = [point.x - lane.x, point.z - lane.z];
  const along = x * ahead.x + z * ahead.z;
  const aside = Math.abs(x * ahead.z - z * ahead.x);
  return along < 0 || along > lane.length || aside > lane.width / 2 ? null : along;
}

/** Whether two boxes share any space. Touching is not sharing. */
export function overlaps(a: Box, b: Box): boolean {
  return (
    Math.abs(a.x - b.x) < (a.width + b.width) / 2 &&
    Math.abs(a.z - b.z) < (a.depth + b.depth) / 2 &&
    a.y < b.y + b.height &&
    b.y < a.y + a.height
  );
}
