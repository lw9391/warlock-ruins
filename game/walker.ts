import type { Solid } from './level.ts';
import type { Area, Point } from './shapes.ts';
import { STEEPEST_SLOPE, STEP_HEIGHT } from './tuning.ts';

/** The gap that stays between a body and a wall, in metres. */
const GAP = 0.01;
/** Lengths that only come from rounding, in metres. */
const NOTHING = 1e-9;

export interface Moved extends Point {
  readonly onGround: boolean;
}

/** A place over the ground. */
type Spot = Pick<Point, 'x' | 'z'>;

/**
 * Moves an upright cylinder: along walls, up and down steps and slopes, and down through the air.
 *
 * It is worked out here and not by Rapier. A level is made of upright boxes and ramps, and between
 * those and an upright cylinder everything has an exact answer. Rapier only comes near to it: its
 * character controller ends up inside of walls that are run along at a slant, and its shape casts
 * are up to 5 mm off, which is enough to climb a step that is too high.
 *
 * Two things are never true: that a wall is floor, and that a body ends inside of something.
 */
export class Walker {
  readonly #radius: number;
  readonly #height: number;
  readonly #solids: () => readonly Solid[];

  /** `solids` tells what stands in the way at present. */
  constructor(radius: number, height: number, solids: () => readonly Solid[]) {
    this.#radius = radius;
    this.#height = height;
    this.#solids = solids;
  }

  /** `feet` is where it stands, and `x` and `z` are how far it wants to go. */
  walk(feet: Point, x: number, z: number): Moved {
    const near = this.#near(feet, x, z);
    const progress = (to: Point): number => (to.x - feet.x) * x + (to.z - feet.z) * z;
    const low = this.#follow(near, { ...this.#slide(near, feet, x, z), y: feet.y });
    if (progress(low) > (x * x + z * z) * 0.999) return low;
    const high = this.#step(near, feet, x, z);
    return high && progress(high) > progress(low) + NOTHING ? high : low;
  }

  /** How far its middle is from the floor that it stands on, in metres. More than 0 is over an edge. */
  overhang(feet: Point): number {
    const floors = this.#near(feet, 0, 0).filter((solid) => {
      const top = topUnder(solid, feet, this.#radius);
      return top !== null && Math.abs(top - feet.y) <= STEP_HEIGHT;
    });
    return Math.min(...floors.map((solid) => apart(feet, areaOf(solid))));
  }

  /** As `walk`, in the air, with `down` metres to fall. */
  fall(feet: Point, x: number, z: number, down: number): Moved {
    const near = this.#near(feet, x, z);
    const at = { ...this.#slide(near, feet, x, z), y: feet.y };
    const floor = this.#floor(near, at, feet.y);
    const lands = floor !== null && floor >= feet.y - down;
    const below = { ...at, y: lands ? floor : feet.y - down };
    if (this.#fits(near, below)) return { ...below, onGround: lands };
    // Beside an edge, or down a slope that is too steep to stand on.
    const beside = { ...this.#apart(near, below), y: below.y };
    if (this.#fits(near, beside)) return { ...beside, onGround: false };
    // Wedged between two of those.
    return { ...at, onGround: true };
  }

  /** The same way one step higher, or null when that does not end on something to stand on. */
  #step(near: readonly Solid[], feet: Point, x: number, z: number): Moved | null {
    let y = feet.y + STEP_HEIGHT;
    for (const solid of near) {
      const isOverhead = solid.y >= feet.y + this.#height - NOTHING;
      if (!isOverhead || apart(feet, areaOf(solid)) >= this.#radius) continue;
      y = Math.min(y, solid.y - this.#height);
    }
    const at = this.#slide(near, { ...feet, y }, x, z);
    const floor = this.#floor(near, at, y);
    if (floor === null || floor < feet.y - STEP_HEIGHT) return null;
    const moved = { ...at, y: floor };
    return this.#fits(near, moved) ? { ...moved, onGround: true } : null;
  }

  /** Down to the floor, when it is no further away than a step. Otherwise it begins to fall. */
  #follow(near: readonly Solid[], at: Point): Moved {
    const floor = this.#floor(near, at, at.y);
    if (floor === null || floor < at.y - STEP_HEIGHT - NOTHING) return { ...at, onGround: false };
    const moved = { ...at, y: floor };
    return this.#fits(near, moved) ? { ...moved, onGround: true } : { ...at, onGround: false };
  }

  /** The highest floor under any part of its sole that is no higher than `y`. */
  #floor(near: readonly Solid[], at: Spot, y: number): number | null {
    let highest: number | null = null;
    for (const solid of near) {
      if (steepness(solid) > STEEPEST_SLOPE + NOTHING) continue;
      const top = topUnder(solid, at, this.#radius);
      if (top === null || top > y + NOTHING) continue;
      if (highest === null || top > highest) highest = top;
    }
    return highest;
  }

  /** Goes as far as it can, and along whatever is in the way. */
  #slide(near: readonly Solid[], from: Point, x: number, z: number): Spot {
    const walls = this.#walls(near, from.y);
    const radius = this.#radius + GAP;
    let at: Spot = from;
    let left: Spot = { x, z };
    let before: Spot | null = null;
    for (let i = 0; i < 4; i++) {
      const stop = firstStop(walls, at, left, radius);
      if (!stop) {
        at = { x: at.x + left.x, z: at.z + left.z };
        break;
      }
      const { share, normal } = stop;
      at = { x: at.x + left.x * share, z: at.z + left.z * share };
      // What is left goes along the wall.
      const into = left.x * normal.x + left.z * normal.z;
      left = {
        x: (left.x - normal.x * into) * (1 - share),
        z: (left.z - normal.z * into) * (1 - share),
      };
      // Two walls make a corner, and there is no way on from there.
      if (before && left.x * before.x + left.z * before.z < -NOTHING) break;
      before = normal;
    }
    return this.#fits(near, { ...at, y: from.y }) ? at : from;
  }

  /** The gap to every wall, if it is less than that. */
  #apart(near: readonly Solid[], from: Point): Spot {
    const walls = this.#walls(near, from.y);
    let at: Spot = from;
    for (let i = 0; i < 4; i++) {
      let [nearest, wall]: [number, Area | null] = [this.#radius + GAP - NOTHING, null];
      for (const area of walls) {
        const far = apart(at, area);
        if (far > 0 && far < nearest) [nearest, wall] = [far, area];
      }
      if (!wall) return at;
      const { x, z } = nearestIn(wall, at);
      const by = (this.#radius + GAP - nearest) / nearest;
      at = { x: at.x + (at.x - x) * by, z: at.z + (at.z - z) * by };
    }
    return at;
  }

  #fits(near: readonly Solid[], { x, y, z }: Point): boolean {
    return this.#walls(near, y).every((area) => apart({ x, z }, area) >= this.#radius - NOTHING);
  }

  /** The ground that is taken by whatever stands higher than its sole and lower than its head. */
  #walls(near: readonly Solid[], y: number): Area[] {
    const areas: Area[] = [];
    for (const solid of near) {
      if (solid.y >= y + this.#height - NOTHING || solid.y + solid.height <= y + NOTHING) continue;
      areas.push(areaOf(solid, y + NOTHING));
    }
    return areas;
  }

  /** Whatever it could touch in this move. */
  #near({ x, z }: Point, byX: number, byZ: number): Solid[] {
    const reach = this.#radius + GAP * 2 + Math.hypot(byX, byZ);
    return this.#solids().filter(
      (solid) =>
        Math.abs(solid.x - x) < solid.width / 2 + reach &&
        Math.abs(solid.z - z) < solid.depth / 2 + reach,
    );
  }
}

/** Radians. */
const steepness = (solid: Solid): number =>
  solid.risesTo === undefined ? 0 : Math.atan2(solid.height, rise(solid).length);

/** The way a ramp goes up: along which axis, in which direction and how far. */
function rise({ risesTo, width, depth }: Solid): {
  readonly axis: 'x' | 'z';
  readonly sign: 1 | -1;
  readonly length: number;
} {
  const axis = risesTo === 'east' || risesTo === 'west' ? 'x' : 'z';
  const sign = risesTo === 'east' || risesTo === 'south' ? 1 : -1;
  return { axis, sign, length: axis === 'x' ? width : depth };
}

/** Seen from above, everything of a solid that is higher than `above`. */
function areaOf(solid: Solid, above = solid.y): Area {
  const { x, z, width, depth, height } = solid;
  const area = {
    minX: x - width / 2,
    maxX: x + width / 2,
    minZ: z - depth / 2,
    maxZ: z + depth / 2,
  };
  if (solid.risesTo === undefined) return area;
  const { axis, sign, length } = rise(solid);
  const cut = length * Math.max(0, (above - solid.y) / height);
  const side = `${sign > 0 ? 'min' : 'max'}${axis === 'x' ? 'X' : 'Z'}` as const;
  return { ...area, [side]: area[side] + sign * cut };
}

/** The highest point of a solid under a disc, or null when the disc is not over it. */
function topUnder(solid: Solid, at: Spot, radius: number): number | null {
  const area = areaOf(solid);
  const far = apart(at, area);
  if (far >= radius) return null;
  if (solid.risesTo === undefined) return solid.y + solid.height;
  const { axis, sign, length } = rise(solid);
  const near = nearestIn(area, at);
  const across = axis === 'x' ? at.z - near.z : at.x - near.x;
  // As far up the ramp as the disc reaches, counted from its low end.
  const reach = (at[axis] - solid[axis]) * sign + Math.sqrt(radius ** 2 - across ** 2);
  return solid.y + solid.height * Math.min(1, reach / length + 0.5);
}

const nearestIn = ({ minX, maxX, minZ, maxZ }: Area, { x, z }: Spot): Spot => ({
  x: Math.min(maxX, Math.max(minX, x)),
  z: Math.min(maxZ, Math.max(minZ, z)),
});

function apart(at: Spot, area: Area): number {
  const { x, z } = nearestIn(area, at);
  return Math.hypot(at.x - x, at.z - z);
}

/** Where a way is stopped: after this share of it, by something whose way out is `normal`. */
interface Stop {
  readonly share: number;
  readonly normal: Spot;
}

/** The first area that a point comes as near to as `radius`. Which one is asked first is all one. */
function firstStop(areas: readonly Area[], at: Spot, by: Spot, radius: number): Stop | null {
  let first: Stop | null = null;
  const into = ({ normal }: Stop): number => normal.x * by.x + normal.z * by.z;
  for (const area of areas) {
    const stop = stopAt(area, at, by, radius);
    if (!stop) continue;
    const isFirst =
      !first ||
      stop.share < first.share - NOTHING ||
      (stop.share < first.share + NOTHING && into(stop) < into(first));
    if (isFirst) first = stop;
  }
  return first;
}

/** The area with a margin round it has four straight sides and four round corners. */
function stopAt(area: Area, at: Spot, by: Spot, radius: number): Stop | null {
  const { minX, maxX, minZ, maxZ } = area;
  const stops: Stop[] = [];
  const meet = (share: number, normal: Spot): void => {
    // Whoever is nearer already, because a block came to them, is stopped at once.
    if (share <= 1 && normal.x * by.x + normal.z * by.z < -NOTHING * radius) {
      stops.push({ share: Math.max(0, share), normal });
    }
  };
  for (const [side, x] of [
    [minX - radius, -1],
    [maxX + radius, 1],
  ] as const) {
    const share = (side - at.x) / by.x;
    const z = at.z + by.z * Math.max(0, share);
    if (by.x * x < 0 && share * Math.abs(by.x) > -radius && z >= minZ && z <= maxZ) {
      meet(share, { x, z: 0 });
    }
  }
  for (const [side, z] of [
    [minZ - radius, -1],
    [maxZ + radius, 1],
  ] as const) {
    const share = (side - at.z) / by.z;
    const x = at.x + by.x * Math.max(0, share);
    if (by.z * z < 0 && share * Math.abs(by.z) > -radius && x >= minX && x <= maxX) {
      meet(share, { x: 0, z });
    }
  }
  for (const x of [minX, maxX]) {
    for (const z of [minZ, maxZ]) {
      const [toX, toZ] = [at.x - x, at.z - z];
      const a = by.x ** 2 + by.z ** 2;
      const b = toX * by.x + toZ * by.z;
      const c = toX ** 2 + toZ ** 2 - radius ** 2;
      const under = b * b - a * c;
      if (b >= 0 || under < 0) continue;
      const share = Math.max(0, (-b - Math.sqrt(under)) / a);
      const [hitX, hitZ] = [toX + by.x * share, toZ + by.z * share];
      // Only the outer quarter of the circle belongs to the corner.
      const isOuter = hitX * (x === minX ? -1 : 1) >= 0 && hitZ * (z === minZ ? -1 : 1) >= 0;
      if (isOuter)
        meet(share, { x: hitX / Math.hypot(hitX, hitZ), z: hitZ / Math.hypot(hitX, hitZ) });
    }
  }
  return stops.reduce<Stop | null>(
    (first, stop) => (first && first.share <= stop.share ? first : stop),
    null,
  );
}
