/**
 * After Esc some browsers refuse the mouse for about a second. So it is asked for again and again,
 * for this long altogether.
 */
const TRIES = 10;
const BETWEEN_TRIES = 200;

/** Keeps the mouse for the game: no pointer on the screen, and movement without an end. */
export class Capture {
  readonly #surface: HTMLElement;
  readonly #page: Document;
  readonly #wait: (milliseconds: number) => Promise<void>;
  /** Without the acceleration of the operating system, where the browser can. */
  #raw = true;

  constructor(
    surface: HTMLElement,
    page: Document,
    wait = (milliseconds: number): Promise<void> =>
      new Promise((resolve) => setTimeout(resolve, milliseconds)),
  ) {
    this.#surface = surface;
    this.#page = page;
    this.#wait = wait;
  }

  get held(): boolean {
    return this.#page.pointerLockElement === this.#surface;
  }

  /** Call it because of a click: browsers refuse otherwise. Returns whether the mouse is held. */
  async take(): Promise<boolean> {
    for (let tries = 0; tries < TRIES; tries++) {
      if (tries > 0) await this.#wait(BETWEEN_TRIES);
      if (this.held || (await this.#ask())) return true;
      // Someone who has gone elsewhere does not want to lose the mouse there.
      if (!this.#page.hasFocus()) return false;
    }
    return false;
  }

  release(): void {
    if (this.held) this.#page.exitPointerLock();
  }

  async #ask(): Promise<boolean> {
    const ended = new AbortController();
    const answer = new Promise<void>((resolve) => {
      for (const type of ['pointerlockchange', 'pointerlockerror']) {
        this.#page.addEventListener(
          type,
          () => {
            resolve();
          },
          ended,
        );
      }
    });
    try {
      // Older browsers return nothing and answer with an event only.
      const asked = this.#surface.requestPointerLock(
        this.#raw ? { unadjustedMovement: true } : undefined,
      ) as Promise<void> | undefined;
      await (asked ?? answer);
      return this.held;
    } catch (error) {
      if (!this.#raw || !(error instanceof Error) || error.name !== 'NotSupportedError') {
        return false;
      }
      this.#raw = false;
      return await this.#ask();
    } finally {
      ended.abort();
    }
  }
}
