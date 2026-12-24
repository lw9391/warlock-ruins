import type { GpuTime } from '../../render/gpu-timer.ts';

export interface Timing {
  /** Frames and milliseconds after a switch that do not count: the chip has to find its pace. */
  readonly settleFrames: number;
  readonly settleMilliseconds: number;
  /** A measurement ends when it has lasted this long and has this many results. */
  readonly measureMilliseconds: number;
  readonly results: number;
  /** It also ends after this long, when results do not come. */
  readonly longestMilliseconds: number;
}

/** What one uninterrupted measurement of a case gave, all in milliseconds. */
export interface Measured {
  /** Position in the list of cases. */
  readonly index: number;
  /** The middle of the measurement on the page's clock. */
  readonly at: number;
  /** Work of the graphics card, picture by picture. Empty without a GPU timer. */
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
  readonly #hasTimer: boolean;
  readonly #gpu: number[] = [];
  readonly #frames: number[] = [];
  readonly #work: number[] = [];
  #settled = 0;
  #firstFrame: number | undefined;
  #last = 0;
  /** The first picture that counts, and when it was drawn. */
  #start: { readonly picture: number; readonly at: number } | undefined;

  constructor(timing: Timing, hasTimer: boolean) {
    this.#timing = timing;
    this.#hasTimer = hasTimer;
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
    const have = this.#hasTimer ? this.#gpu.length : this.#frames.length;
    if (this.#frames.length === 0) return false;
    return (lasted >= measureMilliseconds && have >= results) || lasted >= longestMilliseconds;
  }

  result(index: number): Measured {
    const at = ((this.#start?.at ?? this.#last) + this.#last) / 2;
    return { index, at, gpu: this.#gpu, frames: this.#frames, work: this.#work };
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
  /** How often a case was started again because the page was hidden or left. */
  readonly repeats: number;
}

/** Measures the cases in this order, each until it had one attempt without a disturbance. */
export async function run(order: readonly number[], timing: Timing, stage: Stage): Promise<Run> {
  const measured: Measured[] = [];
  let repeats = 0;
  for (const [step, index] of order.entries()) {
    stage.progress(step, 'measuring');
    await stage.prepare(index);
    let attempt = new Attempt(timing, stage.hasTimer);
    let away = false;
    while (!attempt.done) {
      const now = await stage.nextFrame();
      const attention = stage.attention();
      if (attention !== 'here') {
        if (!away) repeats++;
        attempt = new Attempt(timing, stage.hasTimer);
      }
      if (away !== (attention === 'away')) {
        away = !away;
        stage.progress(step, away ? 'away' : 'measuring');
      }
      if (away) continue;
      attempt.drew(now, stage.draw());
      for (const time of stage.takeTimes()) attempt.timed(time);
    }
    measured.push(attempt.result(index));
  }
  return { measured, repeats };
}
