/** The legs, in the order of all lists: left and right in front, left and right behind. */
export const LEGS = ['front_l', 'front_r', 'hind_l', 'hind_r'] as const;
export type LegName = (typeof LEGS)[number];
/** One number for each leg, in the order of `LEGS`. */
export type PerLeg = readonly [number, number, number, number];

/** What the legs do at one speed. */
export interface Gait {
  /** How much of each way of going is in it. They add up to 1. */
  readonly walk: number;
  readonly trot: number;
  readonly gallop: number;
  /** Metres covered in one cycle of all four legs. */
  readonly stride: number;
  /** Cycles in a second. */
  readonly pace: number;
  /** The share of a cycle in which a front or hind paw carries. */
  readonly duty: { readonly front: number; readonly hind: number };
  /** When in the cycle each paw lands. The cycle starts with the left hind paw. */
  readonly lands: PerLeg;
  /** How high front and hind paws swing, in metres. */
  readonly lift: { readonly front: number; readonly hind: number };
}

/**
 * The order in which paws land. Walk: left hind, left front, right hind, right front, evenly.
 * Trot: diagonal pairs. Gallop: both hind paws, then both front paws in the order of cats, with
 * the body in the air after each pair. Numbers above 1 mean the next cycle, so that from one gait
 * to the next every leg takes the short way.
 */
const LANDS = {
  walk: [0.25, 0.75, 0, 0.5],
  trot: [0.5, 1, 0, 0.5],
  gallop: [0.55, 1.43, 0, 0.12],
} as const satisfies Record<string, PerLeg>;

/** Speeds in metres per second between which one gait turns into the next. */
const WALK_TO_TROT = [1.9, 2.6] as const;
const TROT_TO_GALLOP = [3.3, 4.2] as const;

/** Speed, metres in a cycle. Large cats: about 1 m at a slow walk, 2.4 m in an easy gallop. */
const STRIDES = [
  [0, 0.62],
  [0.5, 0.78],
  [1, 0.96],
  [1.5, 1.1],
  [2.5, 1.4],
  [3.3, 1.66],
  [4.2, 2.05],
  [5.5, 2.45],
  [7, 2.95],
  [12, 4.4],
] as const;

/** Speed, share of the cycle on the ground. */
const DUTY = [
  [0, 0.72],
  [0.8, 0.67],
  [1.6, 0.61],
  [2.6, 0.48],
  [3.3, 0.42],
  [4.2, 0.31],
  [5.5, 0.265],
  [7, 0.22],
  [12, 0.15],
] as const;

export const smooth = (low: number, high: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - low) / (high - low)));
  return t * t * (3 - 2 * t);
};

export const mixed = (a: number, b: number, share: number): number => a + (b - a) * share;

/** Reads a table of (x, y), rising in x, with straight lines between its rows. */
export function read(table: readonly (readonly [number, number])[], x: number): number {
  let [fromX, fromY] = table[0] ?? [0, 0];
  for (const [toX, toY] of table) {
    if (x <= toX) return toX === fromX ? toY : mixed(fromY, toY, (x - fromX) / (toX - fromX));
    [fromX, fromY] = [toX, toY];
  }
  return fromY;
}

export function gaitAt(speed: number): Gait {
  const v = Math.max(0, speed);
  const faster = smooth(...WALK_TO_TROT, v);
  const gallop = smooth(...TROT_TO_GALLOP, v);
  const [walk, trot] = [1 - faster, faster - gallop];
  const lands = [0, 1, 2, 3].map(
    (leg) =>
      walk * (LANDS.walk[leg] ?? 0) +
      trot * (LANDS.trot[leg] ?? 0) +
      gallop * (LANDS.gallop[leg] ?? 0),
  ) as [number, number, number, number];
  const stride = read(STRIDES, v);
  const duty = read(DUTY, v);
  return {
    walk,
    trot,
    gallop,
    stride,
    pace: v / stride,
    // In a gallop the hind paws, which push, stay down a little longer.
    duty: { front: duty - 0.015 * gallop, hind: duty + 0.02 * gallop },
    lands,
    lift: {
      front: walk * 0.075 + trot * 0.11 + gallop * 0.17,
      hind: walk * 0.055 + trot * 0.09 + gallop * 0.19,
    },
  };
}
