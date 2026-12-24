/** The one part of EXT_disjoint_timer_query_webgl2 that is needed. TypeScript does not know it. */
interface TimerExtension {
  readonly TIME_ELAPSED_EXT: number;
  readonly GPU_DISJOINT_EXT: number;
}

export interface GpuTime {
  /** The number the picture was given when it was drawn. */
  readonly picture: number;
  /** Undefined when the measurement was disturbed and means nothing. */
  readonly milliseconds: number | undefined;
}

/** If results stop coming, stop asking at this many. */
const MOST_WAITING = 8;

/**
 * Measures how long the graphics card works on a frame. Chrome and Edge allow it on most machines;
 * elsewhere `milliseconds` stays undefined.
 */
export class GpuTimer {
  /** The last frame whose result has arrived, a few frames late. */
  milliseconds: number | undefined;
  /** Called for every result, in the order of the pictures. */
  onTime: ((time: GpuTime) => void) | undefined;
  readonly #gl: WebGL2RenderingContext;
  readonly #extension: TimerExtension | null;
  readonly #waiting: { readonly query: WebGLQuery; readonly picture: number }[] = [];
  #running = false;

  constructor(gl: WebGL2RenderingContext) {
    this.#gl = gl;
    this.#extension = gl.getExtension('EXT_disjoint_timer_query_webgl2') as TimerExtension | null;
  }

  get available(): boolean {
    return this.#extension !== null;
  }

  begin(picture: number): void {
    if (!this.#extension) return;
    this.#collect(this.#extension);
    if (this.#waiting.length > MOST_WAITING) return;
    const query = this.#gl.createQuery();
    this.#gl.beginQuery(this.#extension.TIME_ELAPSED_EXT, query);
    this.#waiting.push({ query, picture });
    this.#running = true;
  }

  end(): void {
    if (!this.#extension || !this.#running) return;
    this.#gl.endQuery(this.#extension.TIME_ELAPSED_EXT);
    this.#running = false;
  }

  #collect(extension: TimerExtension): void {
    const gl = this.#gl;
    const pending = this.#waiting.findIndex(
      ({ query }) => gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE) !== true,
    );
    let arrived = pending < 0 ? this.#waiting.length : pending;
    if (arrived === 0) return;
    const times = this.#waiting.map(({ query }, i): unknown =>
      i < arrived ? gl.getQueryParameter(query, gl.QUERY_RESULT) : undefined,
    );
    // The card changed its clock speed in between, so the numbers mean nothing. Asking also clears
    // the mark, so the frames that are still on their way have to go now too.
    const broken = gl.getParameter(extension.GPU_DISJOINT_EXT) === true;
    if (broken) arrived = this.#waiting.length;

    this.#waiting.splice(0, arrived).forEach(({ query, picture }, i) => {
      const nanoseconds = times[i];
      const milliseconds =
        !broken && typeof nanoseconds === 'number' ? nanoseconds / 1e6 : undefined;
      gl.deleteQuery(query);
      this.milliseconds = milliseconds ?? this.milliseconds;
      this.onTime?.({ picture, milliseconds });
    });
  }
}
