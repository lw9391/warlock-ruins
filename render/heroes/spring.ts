/** Something that is pulled to a target and swings past it before it rests. */
export interface Spring {
  value: number;
  /** Change of the value in one second. */
  speed: number;
}

/**
 * Moves a spring towards `target`. This is the exact solution, not small steps, so it gives the same
 * swing at any frame rate and cannot blow up after a long pause. `pace` is in radians per second;
 * `damping` lies between 0 (swings for ever) and 1 (does not swing).
 */
export function swing(
  spring: Spring,
  target: number,
  pace: number,
  damping: number,
  seconds: number,
): void {
  const fade = Math.exp(-pace * damping * seconds);
  const wave = pace * Math.sqrt(1 - damping * damping);
  const [cos, sin] = [Math.cos(wave * seconds), Math.sin(wave * seconds)];
  const away = spring.value - target;
  const side = (spring.speed + pace * damping * away) / wave;
  spring.value = target + fade * (away * cos + side * sin);
  spring.speed =
    fade * (wave * (side * cos - away * sin) - pace * damping * (away * cos + side * sin));
}

/** The share of a distance that is still left after `seconds`, when it shrinks evenly. */
export const left = (seconds: number, time: number): number => Math.exp(-seconds / time);

/** From 0 to 1 without a jerk at either end. */
export function ease(x: number): number {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
}
