import type { GpuTime } from '../../render/gpu-timer.ts';

export interface Timing {
  /** Frames and milliseconds after a switch that do not count: the chip has to find its pace. */
  readonly settleFrames: number;
  readonly settleMilliseconds: number;
  /** A measurement ends when it has lasted this long and has this many results. */
  readonly measureMilliseconds: number;
  readonly results: number;
  /** With fewer results than this it is worth nothing. */
  readonly leastResults: number;
  /** It also ends after this long, when results do not come. */
  readonly longestMilliseconds: number;
}

/** What one uninterrupted measurement of a case gave, all in milliseconds. */
export interface Measured {
  /** Position in the list of cases. */
  readonly index: number;
  /** Work of the graphics card, picture by picture. Empty when it did not answer. */
  readonly gpu: readonly number[];
  /** From one picture to the next. */
  readonly frames: readonly number[];
  /** Work outside the graphics card, picture by picture. */
  readonly work: readonly number[];
}

export interface Drawn {
  /** Pictures are numbered upwards through the whole test. */
  readonly picture: number;
  readonly work: number;
}

/** One attempt to measure one case. It is told what happens and never looks at a clock. */
export class Attempt {
  readonly #timing: Timing;
  readonly #waitsForTimes: boolean;
  readonly #gpu: number[] = [];
  readonly #frames: number[] = [];
  readonly #work: number[] = [];
  #settled = 0;
  #firstFrame: number | undefined;
  #last = 0;
  /** The first picture that counts, and when it was drawn. */
  #start: { readonly picture: number; readonly at: number } | undefined;

  constructor(timing: Timing, waitsForTimes: boolean) {
    this.#timing = timing;
    this.#waitsForTimes = waitsForTimes;
  }

  /** A picture was drawn in the frame that began at `now`. */
  drew(now: number, { picture, work }: Drawn): void {
    const { settleFrames, settleMilliseconds } = this.#timing;
    this.#firstFrame ??= now;
    if (this.#start) {
      this.#frames.push(now - this.#last);
      this.#work.push(work);
    } else if (this.#settled >= settleFrames && now - this.#firstFrame >= settleMilliseconds) {
      this.#start = { picture, at: now };
    } else {
      this.#settled++;
    }
    this.#last = now;
  }

  /** A GPU time arrived. It may belong to an older picture, even to another case. */
  timed({ picture, milliseconds }: GpuTime): void {
    if (!this.#start || picture < this.#start.picture || milliseconds === undefined) return;
    this.#gpu.push(milliseconds);
  }

  get done(): boolean {
    if (!this.#start) return false;
    const { measureMilliseconds, results, longestMilliseconds } = this.#timing;
    const lasted = this.#last - this.#start.at;
    const have = this.#waitsForTimes ? this.#gpu.length : this.#frames.length;
    if (this.#frames.length === 0) return false;
    return (lasted >= measureMilliseconds && have >= results) || lasted >= longestMilliseconds;
  }

  result(index: number): Measured {
    return { index, gpu: this.#gpu, frames: this.#frames, work: this.#work };
  }
}

/** What the test needs from the page and the renderer. */
export interface Stage {
  readonly hasTimer: boolean;
  /** Gets a case ready: settings, shaders, textures and buffers. */
  prepare(index: number): Promise<void>;
  /** Waits for the next frame and returns its time. */
  nextFrame(): Promise<number>;
  /** Draws the same moment of the scene again. */
  draw(): Drawn;
  /** The GPU times that have arrived since the last call. */
  takeTimes(): readonly GpuTime[];
  /**
   * `away` while the page is hidden or another window is in front; `disturbed` once after it was,
   * even if it was only between two frames.
   */
  attention(): 'here' | 'disturbed' | 'away';
  progress(step: number, state: 'measuring' | 'away'): void;
}

export interface Run {
  readonly measured: readonly Measured[];
  /** How often a case was started again: the page was left, or too few GPU times came. */
  readonly repeats: number;
}

/** How often to measure a case again when too few GPU times came. */
const RETRIES_OF_CASE = 2;
/** After this many in the whole test, stop waiting for a timer that does not answer. */
const RETRIES_OF_TEST = 6;

/** Measures the cases in this order, each until it had one attempt without a disturbance. */
export async function run(order: readonly number[], timing: Timing, stage: Stage): Promise<Run> {
  const measured: Measured[] = [];
  let repeats = 0;
  let retriesLeft = stage.hasTimer ? RETRIES_OF_TEST : 0;

  for (const [step, index] of order.entries()) {
    stage.progress(step, 'measuring');
    await stage.prepare(index);
    let result = await measure(step, index);
    for (let i = 0; i < RETRIES_OF_CASE && retriesLeft > 0 && !isEnough(result); i++) {
      retriesLeft--;
      repeats++;
      result = await measure(step, index);
    }
    measured.push(isEnough(result) ? result : { ...result, gpu: [] });
  }
  return { measured, repeats };

  function isEnough({ gpu }: Measured): boolean {
    return gpu.length >= timing.leastResults;
  }

  async function measure(step: number, index: number): Promise<Measured> {
    const begin = (): Attempt => new Attempt(timing, retriesLeft > 0);
    let attempt = begin();
    let away = false;
    while (!attempt.done) {
      const now = await stage.nextFrame();
      const attention = stage.attention();
      if (attention !== 'here') {
        if (!away) repeats++;
        attempt = begin();
      }
      if (away !== (attention === 'away')) {
        away = !away;
        stage.progress(step, away ? 'away' : 'measuring');
      }
      if (away) continue;
      attempt.drew(now, stage.draw());
      for (const time of stage.takeTimes()) attempt.timed(time);
    }
    return attempt.result(index);
  }
}
