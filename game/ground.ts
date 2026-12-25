import type { Solid } from './level.ts';
import { alongLane, forwards, nearestOn, type Lane, type Point } from './shapes.ts';
import { PLAYER_HEIGHT, PLAYER_RADIUS, STEEPEST_SLOPE, STEP_HEIGHT } from './tuning.ts';

/** Lengths that only come from rounding, in metres, and pieces of floor too small to be one. */
const NOTHING = 1e-6;

type Spot = Pick<Point, 'x' | 'z'>;

/** A value that changes evenly over the ground: a height, or how far a place is inside of a line. */
interface Slope {
  readonly x: number;
  readonly z: number;
  readonly at0: number;
}

interface Piece {
  readonly spots: readonly Spot[];
  readonly top: Slope;
}

const valueAt = (slope: Slope, { x, z }: Spot): number => slope.x * x + slope.z * z + slope.at0;
/** `a` and so many times `b`. */
const plus = (a: Slope, b: Slope, times = 1): Slope => ({
  x: a.x + b.x * times,
  z: a.z + b.z * times,
  at0: a.at0 + b.at0 * times,
});
const level = (at0: number): Slope => ({ x: 0, z: 0, at0 });
const isSame = (a: Slope, b: Slope): boolean =>
  Math.abs(a.x - b.x) + Math.abs(a.z - b.z) + Math.abs(a.at0 - b.at0) < NOTHING;

/**
 * The floor that a lane covers, as flat or sloped pieces that do not overlap: whatever lies at most
 * a step above or below the middle of the lane there. It follows stairs edge by edge, and leaves
 * out what is on top of a wall or down beside a terrace.
 */
export function groundOf(solids: readonly Solid[], lane: Lane): readonly (readonly Point[])[] {
  const ahead = forwards(lane.yaw);
  /** Metres along the lane, and to its right. */
  const far: Slope = { x: ahead.x, z: ahead.z, at0: -(lane.x * ahead.x + lane.z * ahead.z) };
  const aside: Slope = { x: -ahead.z, z: ahead.x, at0: lane.x * ahead.z - lane.z * ahead.x };

  const pieces = floorsIn(solids, cornersOf(lane));
  return follow(pieces, lane, far, aside).flatMap(({ from, to, height }) =>
    pieces.flatMap(({ spots, top }) => {
      const above = plus(top, height, -1);
      const part = [
        plus(far, level(from), -1),
        plus(level(to), far, -1),
        plus(above, level(STEP_HEIGHT + NOTHING)),
        plus(level(STEP_HEIGHT + NOTHING), above, -1),
      ].reduce(clip, spots);
      return part.length > 0 ? [part.map(({ x, z }) => ({ x, y: valueAt(top, { x, z }), z }))] : [];
    }),
  );
}

/** Whether somebody stands on the floor that a lane covers. Without pieces it is flat. */
export function isOnGround(lane: Lane, feet: Point): boolean {
  if (alongLane(lane, feet) === null) return false;
  if (!lane.ground) return Math.abs(feet.y - lane.y) <= STEP_HEIGHT + NOTHING;
  return lane.ground.some((piece) => {
    const near = nearestOn(piece, feet);
    const apart = Math.hypot(near.x - feet.x, near.z - feet.z);
    return apart < PLAYER_RADIUS && Math.abs(near.y - feet.y) <= STEP_HEIGHT + NOTHING * 2;
  });
}

/** The four corners of a lane, going round from the left of its start. */
function cornersOf({ x, z, yaw, length, width }: Lane): readonly Spot[] {
  const ahead = forwards(yaw);
  const corner = (side: number, by: number): Spot => ({
    x: x - ahead.z * side * (width / 2) + ahead.x * by,
    z: z + ahead.x * side * (width / 2) + ahead.z * by,
  });
  return [corner(-1, 0), corner(1, 0), corner(1, length), corner(-1, length)];
}

/** Every floor in a part of the ground, without what other solids stand on. */
function floorsIn(solids: readonly Solid[], corners: readonly Spot[]): Piece[] {
  const near = solids
    .map((solid) => ({ solid, top: topOf(solid), sides: sidesOf(solid) }))
    .filter(({ sides }) => sides.reduce(clip, corners).length > 0);
  return near.flatMap(({ top, sides }, i) => {
    if (Math.hypot(top.x, top.z) > Math.tan(STEEPEST_SLOPE) + NOTHING) return [];
    let parts = [sides.reduce(clip, corners)];
    for (const [j, other] of near.entries()) {
      const higher = plus(other.top, top, -1);
      // Of two floors at one height only one counts.
      if (j === i || (isSame(higher, level(0)) && j < i)) continue;
      const covers = [
        ...other.sides,
        ...(isSame(higher, level(0)) ? [] : [higher]),
        // What hangs overhead takes nobody's place.
        plus(top, level(PLAYER_HEIGHT - other.solid.y)),
      ];
      parts = parts.flatMap((part) => without(part, covers));
    }
    return parts.map((spots) => ({ spots, top }));
  });
}

/** What is left of a piece when the part inside of all these lines is taken away. */
function without(spots: readonly Spot[], lines: readonly Slope[]): (readonly Spot[])[] {
  const left: (readonly Spot[])[] = [];
  let rest = spots;
  for (const line of lines) {
    const outside = clip(rest, plus(level(0), line, -1));
    if (outside.length > 0) left.push(outside);
    rest = clip(rest, line);
    if (rest.length === 0) break;
  }
  return left;
}

/** The part of a piece where a slope is above 0, or nothing. */
function clip(spots: readonly Spot[], keep: Slope): readonly Spot[] {
  const kept: Spot[] = [];
  for (const [i, a] of spots.entries()) {
    const b = spots[(i + 1) % spots.length] ?? a;
    const [here, there] = [valueAt(keep, a), valueAt(keep, b)];
    if (here >= 0) kept.push(a);
    if (here >= 0 === there >= 0) continue;
    const share = here / (here - there);
    kept.push({ x: a.x + (b.x - a.x) * share, z: a.z + (b.z - a.z) * share });
  }
  // A line through a corner makes it twice.
  const corners = kept.filter((a, i) => {
    const b = kept[(i + 1) % kept.length] ?? a;
    return Math.abs(a.x - b.x) + Math.abs(a.z - b.z) > NOTHING;
  });
  return sizeOf(corners) > NOTHING ? corners : [];
}

/** Square metres. */
const sizeOf = (spots: readonly Spot[]): number =>
  Math.abs(
    spots.reduce((sum, a, i) => {
      const b = spots[(i + 1) % spots.length] ?? a;
      return sum + (a.x * b.z - b.x * a.z) / 2;
    }, 0),
  );

/** One floor under the middle of the lane, from so far along it to so far, and its height there. */
interface Span {
  readonly from: number;
  readonly to: number;
  readonly height: Slope;
}

/** The floors that the middle of the lane goes over, each at most a step from the one before. */
function follow(pieces: readonly Piece[], { y }: Lane, far: Slope, aside: Slope): Span[] {
  const spans: Span[] = [];
  let [at, last] = [0, y];
  const crossed = pieces.flatMap(({ spots, top }) => {
    const crossing = crossingOf(spots, far, aside);
    if (!crossing) return [];
    const [from, to] = crossing;
    const [start, end] = [valueAt(top, from.spot), valueAt(top, to.spot)];
    const rises = (end - start) / (to.far - from.far);
    // The same height everywhere across the lane.
    const height = plus(level(start - from.far * rises), far, rises);
    return [{ from: from.far, to: to.far, height, start, end }];
  });
  for (;;) {
    const next = crossed
      .filter(({ to, start, from, end }) => {
        const share = Math.max(0, at - from) / (to - from);
        const here = start + (end - start) * share;
        return to > at + NOTHING && Math.abs(here - last) <= STEP_HEIGHT + NOTHING;
      })
      .sort((a, b) => Math.max(at, a.from) - Math.max(at, b.from))[0];
    if (!next) return spans;
    const before = spans.at(-1);
    // Floors in one plane are one, so that they are not cut without need.
    if (before && isSame(before.height, next.height) && next.from <= at + NOTHING) {
      spans[spans.length - 1] = { ...before, to: next.to };
    } else {
      spans.push({ from: Math.max(at, next.from), to: next.to, height: next.height });
    }
    [at, last] = [next.to, next.end];
  }
}

/** Where the middle of the lane comes onto a piece and leaves it, or null when it does not. */
function crossingOf(spots: readonly Spot[], far: Slope, aside: Slope) {
  const crossings = spots.flatMap((a, i) => {
    const b = spots[(i + 1) % spots.length] ?? a;
    const [here, there] = [valueAt(aside, a), valueAt(aside, b)];
    if (here >= 0 === there >= 0) return [];
    const share = here / (here - there);
    const spot = { x: a.x + (b.x - a.x) * share, z: a.z + (b.z - a.z) * share };
    return [{ spot, far: valueAt(far, spot) }];
  });
  const [one, other] = crossings.sort((a, b) => a.far - b.far);
  return one && other && other.far - one.far > NOTHING ? ([one, other] as const) : null;
}

function topOf({ risesTo, x, y, z, width, height, depth }: Solid): Slope {
  if (risesTo === undefined) return level(y + height);
  const isEast = risesTo === 'east' || risesTo === 'west';
  const sign = risesTo === 'east' || risesTo === 'south' ? 1 : -1;
  const rises = (sign * height) / (isEast ? width : depth);
  const middle = y + height / 2;
  return isEast
    ? { x: rises, z: 0, at0: middle - rises * x }
    : { x: 0, z: rises, at0: middle - rises * z };
}

/** Four lines, and above 0 on the inside of each. */
const sidesOf = ({ x, z, width, depth }: Solid): readonly Slope[] => [
  { x: 1, z: 0, at0: width / 2 - x },
  { x: -1, z: 0, at0: width / 2 + x },
  { x: 0, z: 1, at0: depth / 2 - z },
  { x: 0, z: -1, at0: depth / 2 + z },
];
