import type { GameState } from '../game/game.ts';
import { IDLE, type Intent } from '../game/intent.ts';
import type { CameraName, ViewStats } from '../render/view.ts';

/**
 * What tests and tools may do to the running game, as `window.warlockTest`. Only there when the
 * address has `?test`. Everything waits for ticks, never for seconds, since the test browser draws
 * slowly.
 */
export interface TestHook {
  state(): GameState;
  stats(): ViewStats;
  /** Presses and movement for the coming ticks, one intent each. Resolves when all are used. */
  play(intents: readonly Partial<Intent>[]): Promise<GameState>;
  /** Holds the game still and draws one picture from a fixed camera. */
  photograph(camera: CameraName): void;
  /** The names of the warlock's movements. */
  clips(): readonly string[];
  /** Holds the game still, with the warlock this many seconds into a movement. */
  poseWarlock(clip: string, seconds: number): void;
}

declare global {
  interface Window {
    warlockTest?: TestHook;
  }
}

/** Intents from a script instead of from the keyboard. */
export class Script {
  readonly #queue: Intent[] = [];
  #done: (() => void) | undefined;

  play(intents: readonly Partial<Intent>[]): Promise<void> {
    if (this.#done) throw new Error('The last script is still playing');
    if (intents.length === 0) return Promise.resolve();
    this.#queue.push(...intents.map((intent) => ({ ...IDLE, ...intent })));
    return new Promise((resolve) => {
      this.#done = resolve;
    });
  }

  /** The intent for the next tick, or undefined when no script is playing. */
  take(): Intent | undefined {
    const intent = this.#queue.shift();
    if (intent && this.#queue.length === 0) {
      this.#done?.();
      this.#done = undefined;
    }
    return intent;
  }
}
