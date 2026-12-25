import type { Capture } from './capture.ts';

/**
 * - `start`: opened, and waiting for the first click;
 * - `asking`: clicked, and waiting for the browser to hand over the mouse;
 * - `refused`: the browser did not, so it needs another click;
 * - `playing`, and `paused`.
 */
export type Mode = 'start' | 'asking' | 'refused' | 'playing' | 'paused';

/** Whether the game runs. It runs only while it holds the mouse and the page has the focus. */
export class Session {
  mode: Mode = 'start';
  readonly #capture: Pick<Capture, 'take' | 'release' | 'held'>;
  readonly #onMode: (mode: Mode) => void;
  /** How often the mouse was asked for. */
  #asked = 0;

  constructor(capture: Pick<Capture, 'take' | 'release' | 'held'>, onMode: (mode: Mode) => void) {
    this.#capture = capture;
    this.#onMode = onMode;
  }

  /** The click that starts the game or goes on with it. */
  async play(): Promise<void> {
    if (this.mode === 'asking' || this.mode === 'playing') return;
    this.#enter('asking');
    const asked = ++this.#asked;
    const held = await this.#capture.take();
    // Left and clicked again meanwhile: the later click decides.
    if (asked !== this.#asked) return;
    // The page may have lost the focus meanwhile.
    if ((this.mode as Mode) !== 'asking') this.#capture.release();
    else this.#enter(held ? 'playing' : 'refused');
  }

  /** The mouse or the focus is gone, for whatever reason. */
  lost(): void {
    if (this.mode !== 'playing' && this.mode !== 'asking') return;
    this.#enter('paused');
    this.#capture.release();
  }

  #enter(mode: Mode): void {
    this.mode = mode;
    this.#onMode(mode);
  }
}

/** Tells the session whenever the page loses the mouse or the focus. */
export function watch(session: Session, capture: Pick<Capture, 'held'>, page: Window): void {
  const { document } = page;
  document.addEventListener('pointerlockchange', () => {
    if (!capture.held && session.mode === 'playing') session.lost();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) session.lost();
  });
  page.addEventListener('blur', () => {
    session.lost();
  });
}
