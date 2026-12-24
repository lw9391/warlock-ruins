import { prepareEffects } from './effects.ts';
import type { Measured } from './run.ts';

/** Differences below this many milliseconds are never called real, since browsers round. */
const LEAST_LIMIT = 0.2;
/** Assumed while no picture came faster than this: the frame of a 60 Hz screen. */
const USUAL_REFRESH = 1000 / 60;
/** This much between the baselines spoils the test, as a share of the baseline. */
const MUCH_DRIFT = 0.1;
/** Below this share of the time a chip may lower its clock to save power. */
const RESTING = 0.6;

export interface Row {
  /** Middle value over all pictures, as measured. Undefined without GPU times. */
  readonly gpu: number | undefined;
  /** One picture in ten was faster than the first and one in ten slower than the second. */
  readonly spread: readonly [low: number, high: number] | undefined;
  /**
   * Against the game as it is now, corrected for the changing speed of the chip. Negative is faster.
   * Undefined for the baseline itself and for cases that could not be measured.
   */
  readonly difference: number | undefined;
  /** How far off the difference may be by chance. Smaller differences mean nothing. */
  readonly limit: number;
  readonly frame: number;
  readonly framesPerSecond: number;
  /** The page's own work for a picture. */
  readonly work: number;
  /** The graphics card had so little to do that it may have slowed down, and so looks slower. */
  readonly resting: boolean;
}

export interface Report {
  /** What the differences are made of. */
  readonly basis: 'gpu' | 'frame';
  /** One row for each case, in the order of the cases. */
  readonly rows: readonly Row[];
  /** The game as it is now, each time it was measured. */
  readonly baselines: readonly number[];
  readonly muchDrift: boolean;
  /** The shortest time between two pictures that this screen seems to allow. */
  readonly refresh: number;
}

/** The value below which this share of the list lies, between its neighbours if need be. */
export function quantile(values: readonly number[], share: number): number {
  if (values.length === 0) throw new Error('No values to sort');
  const sorted = values.toSorted((a, b) => a - b);
  const place = (sorted.length - 1) * share;
  const [low, high] = [sorted[Math.floor(place)] ?? 0, sorted[Math.ceil(place)] ?? 0];
  return low + (high - low) * (place - Math.floor(place));
}

export const median = (values: readonly number[]): number => quantile(values, 0.5);

export const mean = (values: readonly number[]): number =>
  values.reduce((sum, value) => sum + value, 0) / values.length;

/** Turns the measurements, in the order they were made, into one row for each case. */
export function makeReport(measured: readonly Measured[]): Report {
  const count = Math.max(...measured.map(({ index }) => index)) + 1;
  const now = measured.filter(({ index }) => index === 0);
  // One case without GPU times only loses its own row, but without the baseline there is nothing to
  // compare with.
  const answered = now.filter(({ gpu }) => gpu.length > 0).length;
  const basis = answered > now.length / 2 ? 'gpu' : 'frame';
  const usable = basis === 'gpu' ? measured.filter(({ gpu }) => gpu.length > 0) : measured;
  // Frame times jump between one and two refreshes, so only their mean says how many of each.
  const valueOf = ({ gpu, frames }: Measured): number =>
    basis === 'gpu' ? median(gpu) : mean(frames);

  const refresh = Math.min(USUAL_REFRESH, ...measured.map(({ frames }) => quantile(frames, 0.1)));
  const leastLimit = basis === 'gpu' ? LEAST_LIMIT : refresh;
  const effects = prepareEffects(usable.map(({ index }) => index))(usable.map(valueOf));
  const baselines = usable.filter(({ index }) => index === 0).map(valueOf);

  const rows = Array.from({ length: count }, (_, index): Row => {
    const own = measured.filter((part) => part.index === index);
    const gpu = own.flatMap((part) => part.gpu);
    const frame = mean(own.flatMap((part) => part.frames));
    const middle = gpu.length > 0 ? median(gpu) : undefined;
    const effect = effects.get(index);
    return {
      gpu: middle,
      spread: gpu.length > 0 ? [quantile(gpu, 0.1), quantile(gpu, 0.9)] : undefined,
      difference: effect?.difference,
      limit: Math.max(leastLimit, effect?.limit ?? 0),
      frame,
      framesPerSecond: 1000 / frame,
      work: mean(own.flatMap((part) => part.work)),
      resting: middle !== undefined && middle / frame < RESTING,
    };
  });
  const range = Math.max(...baselines) - Math.min(...baselines);
  return { basis, rows, baselines, muchDrift: range > MUCH_DRIFT * mean(baselines), refresh };
}
