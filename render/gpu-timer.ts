/** The one part of EXT_disjoint_timer_query_webgl2 that is needed. TypeScript does not know it. */
interface TimerExtension {
  readonly TIME_ELAPSED_EXT: number;
  readonly GPU_DISJOINT_EXT: number;
}

/**
 * Measures how long the graphics card works on a frame. Chrome and Edge allow it on most machines;
 * elsewhere `milliseconds` stays undefined.
 */
export class GpuTimer {
  /** The last frame whose result has arrived, a few frames late. */
  milliseconds: number | undefined;
  readonly #gl: WebGL2RenderingContext;
  readonly #extension: TimerExtension | null;
  readonly #waiting: WebGLQuery[] = [];
  #running = false;

  constructor(gl: WebGL2RenderingContext) {
    this.#gl = gl;
    this.#extension = gl.getExtension('EXT_disjoint_timer_query_webgl2') as TimerExtension | null;
  }

  begin(): void {
    if (!this.#extension) return;
    this.#collect(this.#extension);
    // If results stop coming, stop asking.
    if (this.#waiting.length > 8) return;
    const query = this.#gl.createQuery();
    this.#gl.beginQuery(this.#extension.TIME_ELAPSED_EXT, query);
    this.#waiting.push(query);
    this.#running = true;
  }

  end(): void {
    if (!this.#extension || !this.#running) return;
    this.#gl.endQuery(this.#extension.TIME_ELAPSED_EXT);
    this.#running = false;
  }

  #collect(extension: TimerExtension): void {
    const gl = this.#gl;
    for (;;) {
      const [query] = this.#waiting;
      if (!query || gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE) !== true) return;
      this.#waiting.shift();
      const nanoseconds: unknown = gl.getQueryParameter(query, gl.QUERY_RESULT);
      // The card changed its clock speed in between, so the number means nothing.
      const broken = gl.getParameter(extension.GPU_DISJOINT_EXT) === true;
      if (!broken && typeof nanoseconds === 'number') this.milliseconds = nanoseconds / 1e6;
      gl.deleteQuery(query);
    }
  }
}
