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
