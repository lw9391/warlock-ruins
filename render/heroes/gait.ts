export const GAITS = ['idle', 'walk', 'brisk', 'run', 'sprint'] as const;
export type Gait = (typeof GAITS)[number];

/**
 * The speed at which each clip is shown alone, in metres per second. Run, sprint and `brisk`, for
 * whoever casts, are the speeds of the rules (game/tuning.ts), which a test compares.
 */
export const GAIT_SPEED: Readonly<Record<Gait, number>> = {
  idle: 0,
  walk: 1.4,
  brisk: 2.5,
  run: 5,
  sprint: 7,
};

/**
 * How much of each clip is shown at a speed. The parts add up to 1. Between two clips the feet
 * slide. The keyboard passes through those speeds only for a moment; if anything is ever to go on
 * at one of them, slowed or with a gamepad, it needs a clip of its own.
 */
export function gaitShares(speed: number): Record<Gait, number> {
  const shares = { idle: 0, walk: 0, brisk: 0, run: 0, sprint: 0 };
  const above = GAITS.find((gait) => GAIT_SPEED[gait] >= speed);
  if (above === undefined) return { ...shares, sprint: 1 };
  const below = GAITS[GAITS.indexOf(above) - 1];
  if (below === undefined) return { ...shares, idle: 1 };
  const share = (speed - GAIT_SPEED[below]) / (GAIT_SPEED[above] - GAIT_SPEED[below]);
  return { ...shares, [below]: 1 - share, [above]: share };
}

/**
 * Where the legs are in their cycle. All clips are read at the same share of their length, so that
 * a left foot lands in all of them at once, and the cycle goes as fast as the ground passes.
 */
export class Steps {
  /** From 0, when the left foot lands, to 1. */
  phase = 0;
  readonly #strides: Readonly<Record<Gait, number>>;

  /** `strides` gives the metres that each clip covers in one cycle; standing covers none. */
  constructor(strides: Readonly<Record<Gait, number>>) {
    this.#strides = strides;
  }

  /** Below 0 the speed is that of steps backwards. */
  advance(seconds: number, speed: number): void {
    const shares = gaitShares(Math.abs(speed));
    const stride = GAITS.reduce((sum, gait) => sum + shares[gait] * this.#strides[gait], 0);
    if (stride === 0) return;
    const phase = (this.phase + (seconds * speed) / stride) % 1;
    this.phase = phase < 0 ? phase + 1 : phase;
  }
}
