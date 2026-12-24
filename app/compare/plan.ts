import type { Order } from './cases.ts';
import type { Timing } from './run.ts';

/** How the speed test measures. */
export interface Plan {
  readonly width: number;
  readonly height: number;
  readonly order: Order;
  readonly timing: Timing;
}

export const FULL: Plan = {
  width: 1920,
  height: 1080,
  order: { atMost: 4, twice: true },
  timing: {
    settleFrames: 10,
    settleMilliseconds: 500,
    measureMilliseconds: 1800,
    results: 40,
    leastResults: 20,
    longestMilliseconds: 8000,
  },
};

/** For the browser tests, which draw in software: shows that the test runs, not how fast. */
export const SHORT: Plan = {
  width: 320,
  height: 180,
  order: { atMost: Infinity, twice: false },
  timing: {
    settleFrames: 0,
    settleMilliseconds: 0,
    measureMilliseconds: 0,
    results: 1,
    leastResults: 1,
    longestMilliseconds: 0,
  },
};
