/** Repeatable randomness for how things look, so that screenshots can be compared. */
export type Random = () => number;

/** The "mulberry32" generator: numbers from 0 up to 1. */
export function seededRandom(seed: number): Random {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}

/** A number between -size and size. */
export function spread(random: Random, size: number): number {
  return (random() * 2 - 1) * size;
}
