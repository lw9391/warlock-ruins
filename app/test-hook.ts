import type { SoundName } from '../audio/sounds.ts';
import type { GameEvent } from '../game/events.ts';
import { IDLE, type Intent } from '../game/intent.ts';
import type { GameState, Player } from '../game/state.ts';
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
  /** What the last picture showed, and the two ticks it lies between. */
  drawn(): {
    readonly previous: Player;
    readonly current: Player;
    readonly shown: Player;
    readonly movement: string;
  };
  /** Holds the game still and draws one picture from a fixed camera. */
  photograph(camera: CameraName): void;
  /**
   * Holds the game still and draws a made-up state, as if these events had just happened and this
   * many seconds had passed since the last picture. For looking at what the rules do seldom.
   */
  show(state: GameState, events: readonly GameEvent[], seconds: number): void;
  /** The same state with the camera and the aim of someone who looks this way. */
  look(state: GameState, yaw: number, pitch: number): GameState;
  /** The last sounds that were asked for, whether or not the browser lets them be heard. */
  heard(): readonly SoundName[];
  /** The names of the cases of the speed test. */
  cases(): readonly string[];
  /** Holds the game still and draws one picture of a case, as the speed test does. */
  showCase(name: string): Promise<void>;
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
  #done: ((state: GameState) => void) | undefined;

  /** Resolves with the state right after the tick that used the last intent. */
  play(intents: readonly Partial<Intent>[]): Promise<GameState> {
    if (this.#done) throw new Error('The last script is still playing');
    if (intents.length === 0) throw new Error('A script needs at least one intent');
    this.#queue.push(...intents.map((intent) => ({ ...IDLE, ...intent })));
    return new Promise((resolve) => {
      this.#done = resolve;
    });
  }

  /** The intent for the next tick, or undefined when no script is playing. */
  take(): Intent | undefined {
    return this.#queue.shift();
  }

  /** Call after every tick. */
  ticked(state: GameState): void {
    if (this.#queue.length > 0) return;
    this.#done?.(state);
    this.#done = undefined;
  }
}
