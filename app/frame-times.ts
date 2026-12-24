export interface FrameSummary {
  readonly framesPerSecond: number;
  /** Milliseconds from one picture to the next. */
  readonly average: number;
  /** Only one frame in a hundred takes longer. */
  readonly slowest: number;
  /** Milliseconds of work per frame outside the graphics card. */
  readonly work: number;
}

/** Remembers the last few hundred frames. */
export class FrameTimes {
  readonly #size: number;
  readonly #frames: { readonly length: number; readonly work: number }[] = [];

  constructor(size = 300) {
    this.#size = size;
  }

  add(length: number, work: number): void {
    this.#frames.push({ length, work });
    if (this.#frames.length > this.#size) this.#frames.shift();
  }

  /** Forgets everything, for when the frames so far say nothing about the next ones. */
  clear(): void {
    this.#frames.length = 0;
  }

  summary(): FrameSummary | undefined {
    const count = this.#frames.length;
    if (count === 0) return undefined;
    const lengths = this.#frames.map((frame) => frame.length).sort((a, b) => a - b);
    const average = lengths.reduce((sum, length) => sum + length, 0) / count;
    return {
      framesPerSecond: 1000 / average,
      average,
      slowest: lengths[Math.min(count - 1, Math.floor(count * 0.99))] ?? average,
      work: this.#frames.reduce((sum, frame) => sum + frame.work, 0) / count,
    };
  }
}
