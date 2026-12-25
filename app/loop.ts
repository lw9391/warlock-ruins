import type { Intent } from '../game/intent.ts';
import type { GameEvent } from '../game/events.ts';
import type { StepResult } from '../game/game.ts';
import type { GameState } from '../game/state.ts';
import { MAX_TICKS_PER_FRAME, TICKS_PER_SECOND } from '../game/tuning.ts';

const TICK_MS = 1000 / TICKS_PER_SECOND;

export interface LoopParts {
  readonly initial: GameState;
  /** The rules: one tick (`Game.step`). */
  readonly step: (state: GameState, intent: Intent) => StepResult;
  /** Called exactly once for every tick that runs, and never otherwise. */
  readonly nextIntent: () => Intent;
  /** Called right after every tick, with the state it made. */
  readonly onTick?: (state: GameState, events: readonly GameEvent[]) => void;
}

/** Turns frames of any length into fixed ticks. It is given the time and never reads a clock. */
export class Loop {
  previous: GameState;
  current: GameState;
  paused = false;

  readonly #parts: LoopParts;
  #lastFrame: number | undefined;
  /** Time that has passed but has not been played yet, always less than one tick. */
  #owed = 0;

  constructor(parts: LoopParts) {
    this.#parts = parts;
    this.previous = parts.initial;
    this.current = parts.initial;
  }

  /** How far the picture is between `previous` and `current`, from 0 to 1. */
  get blend(): number {
    return this.#owed / TICK_MS;
  }

  /** Call once per frame with a time in milliseconds. */
  frame(now: number): void {
    // The first frame's time can lie before the page's own clock started, so never go back.
    const passed = Math.max(0, now - (this.#lastFrame ?? now));
    this.#lastFrame = now;
    if (this.paused) return;

    this.#owed += passed;
    for (let ticks = 0; this.#owed >= TICK_MS && ticks < MAX_TICKS_PER_FRAME; ticks++) {
      this.#owed -= TICK_MS;
      this.#tick();
    }
    // Too slow to keep up: forget the rest, so the game slows down instead of jumping ahead.
    this.#owed %= TICK_MS;
  }

  #tick(): void {
    const { state, events } = this.#parts.step(this.current, this.#parts.nextIntent());
    this.previous = this.current;
    this.current = state;
    this.#parts.onTick?.(state, events);
  }
}
