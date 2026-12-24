import type { Measured } from './run.ts';

/** The browser rounds GPU times, to about this many milliseconds. Less than that is never real. */
const LEAST_NOISE = 0.2;
/** Turns the median distance between two measurements of a case into their usual error. */
const MEDIAN_TO_DEVIATION = 1.4826;
/** Assumed while no picture came faster than this: the frame of a 60 Hz screen. */
const USUAL_REFRESH = 1000 / 60;
/** Drift of the baseline that spoils the test, as a share of the baseline. */
const MUCH_DRIFT = 0.1;
/** Below this share of the time a chip may lower its clock to save power. */
const RESTING = 0.6;

export interface Row {
  /** Middle value over all pictures, or undefined without a GPU timer. */
  readonly gpu: number | undefined;
  /** One picture in ten was faster than the first and one in ten slower than the second. */
  readonly spread: readonly [low: number, high: number] | undefined;
  /** Against the game as it is now. Negative is faster. Undefined for the baseline itself. */
  readonly difference: number | undefined;
  /** The difference is not larger than what repeating the same measurement gives. */
  readonly withinNoise: boolean;
  readonly frame: number;
  readonly framesPerSecond: number;
  readonly work: number;
  /** The graphics card had so little to do that it may have slowed down, and so looks slower. */
  readonly resting: boolean;
}

export interface Report {
  /** What the differences are made of. */
  readonly basis: 'gpu' | 'frame';
  /** One row for each case, in the order of the cases. */
  readonly rows: readonly Row[];
  /** The baseline at the start, in the middle and at the end. */
  readonly baselines: readonly number[];
  /** Between the lowest and the highest of them. */
  readonly drift: number;
  readonly muchDrift: boolean;
  /** Differences up to this many milliseconds mean nothing. */
  readonly noise: number;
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

interface Point {
  readonly at: number;
  readonly value: number;
}

/** The baseline at any moment, on straight lines between its measurements. */
function baselineAt(points: readonly Point[], at: number): number {
  const after = points.find((point) => point.at >= at) ?? points.at(-1);
  const before = points.findLast((point) => point.at <= at) ?? points[0];
  if (!before || !after) throw new Error('The baseline was never measured');
  if (after.at === before.at) return before.value;
  const share = (at - before.at) / (after.at - before.at);
  return before.value + (after.value - before.value) * share;
}

/** Turns the measurements of `measuringOrder` into one row for each case. Case 0 is the baseline. */
export function makeReport(measured: readonly Measured[]): Report {
  const count = Math.max(...measured.map(({ index }) => index)) + 1;
  // A timer that gave nothing for some case cannot be used to compare.
  const basis = measured.every(({ gpu }) => gpu.length > 0) ? 'gpu' : 'frame';
  // Frame times jump between one and two refreshes, so only their mean says how many of each.
  const points = measured.map(({ index, at, gpu, frames }) => ({
    index,
    at,
    value: basis === 'gpu' ? median(gpu) : mean(frames),
  }));
  const refresh = Math.min(USUAL_REFRESH, ...measured.map(({ frames }) => quantile(frames, 0.1)));

  const baseline = points.filter(({ index }) => index === 0);
  const baselines = baseline.map(({ value }) => value);
  const drift = Math.max(...baselines) - Math.min(...baselines);
  const differences = Array.from({ length: count }, (_, index) =>
    points
      .filter((point) => point.index === index)
      .map(({ at, value }) => value - baselineAt(baseline, at)),
  );
  const disagreements = differences.slice(1).map((list) => Math.max(...list) - Math.min(...list));

  // How far the middle baseline lies off the line between the other two. Half of that is in every
  // difference, and repeating a case does not show it.
  const [first, ...rest] = baseline;
  const last = rest.pop();
  const bend = Math.max(
    0,
    ...rest.map(({ at, value }) =>
      first && last ? Math.abs(value - baselineAt([first, last], at)) : 0,
    ),
  );
  const noise = Math.max(
    basis === 'gpu' ? LEAST_NOISE : refresh,
    disagreements.length > 0 ? median(disagreements) * MEDIAN_TO_DEVIATION : 0,
    bend / 2,
  );

  const rows = differences.map((list, index): Row => {
    const own = measured.filter((part) => part.index === index);
    const gpu = own.flatMap((part) => part.gpu);
    const frame = mean(own.flatMap((part) => part.frames));
    const difference = index === 0 ? undefined : mean(list);
    // Usually the noise of all cases, but this one may have been disturbed more than others.
    const ownNoise = Math.max(noise, disagreements[index - 1] ?? 0);
    const middle = gpu.length > 0 ? median(gpu) : undefined;
    return {
      gpu: middle,
      spread: gpu.length > 0 ? [quantile(gpu, 0.1), quantile(gpu, 0.9)] : undefined,
      difference,
      withinNoise: difference !== undefined && Math.abs(difference) <= ownNoise,
      frame,
      framesPerSecond: 1000 / frame,
      work: mean(own.flatMap((part) => part.work)),
      resting: middle !== undefined && middle / frame < RESTING,
    };
  });
  return {
    basis,
    rows,
    baselines,
    drift,
    muchDrift: drift > MUCH_DRIFT * mean(baselines),
    noise,
    refresh,
  };
}
