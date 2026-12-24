import type { BeastPhase, BeastState } from '../../render/characters/beast/posture.ts';

/** One phase of a scene, as the rules would give it. */
export interface Part {
  readonly phase: BeastPhase;
  /** Seconds. */
  readonly length: number;
  /** Metres per second, at its end when it changes from the part before. */
  readonly speed?: number;
  /** Seconds that the change of speed takes; without it the speed jumps. */
  readonly change?: number;
  /** Radians to the left in each second. */
  readonly turn?: number;
}

export interface Scene {
  readonly name: string;
  readonly parts: readonly Part[];
  /** Seconds that pass before the first picture. */
  readonly from?: number;
  /** Seconds between two pictures of a strip. */
  readonly every: number;
}

/** The starting values of the rules, in seconds and metres per second. */
const NOTICE = { phase: 'notice', length: 0.6 } as const;
const WINDUP = { phase: 'windup', length: 0.5 } as const;
const STRIKE = { phase: 'strike', length: 0.45, speed: 5 / 0.45 } as const;
const RECOVER = { phase: 'recover', length: 0.7 } as const;
const STAGGER = { phase: 'stagger', length: 0.8 } as const;
const go = (speed: number, length = 6): Part => ({ phase: 'approach', length, speed });

export const SCENES: readonly Scene[] = [
  { name: 'idle', parts: [{ phase: 'idle', length: 20 }], from: 3, every: 0.8 },
  {
    name: 'notice',
    parts: [{ phase: 'idle', length: 2 }, NOTICE, go(1.5)],
    from: 1.9,
    every: 0.08,
  },
  { name: 'stalk', parts: [go(1)], from: 3, every: 0.09 },
  { name: 'walk', parts: [go(1.6)], from: 3, every: 0.06 },
  { name: 'trot', parts: [go(2.9)], from: 3, every: 0.05 },
  { name: 'gallop', parts: [go(5.5)], from: 3, every: 0.04 },
  { name: 'start', parts: [{ phase: 'idle', length: 2 }, go(5.5)], from: 1.95, every: 0.06 },
  {
    name: 'faster',
    parts: [go(1, 2), { phase: 'approach', length: 3, speed: 5.5, change: 1 }],
    from: 1.9,
    every: 0.1,
  },
  { name: 'stop', parts: [go(5.5, 2), { phase: 'idle', length: 3 }], from: 1.95, every: 0.06 },
  { name: 'circle', parts: [{ ...go(2), turn: 0.5 }], from: 3, every: 0.07 },
  { name: 'curve', parts: [{ ...go(5.5), turn: 1.6 }], from: 3, every: 0.045 },
  { name: 'spin', parts: [{ phase: 'idle', length: 5, turn: 1.8 }], from: 2, every: 0.08 },
  { name: 'windup', parts: [go(5.5, 2), WINDUP, STRIKE], from: 1.98, every: 0.045 },
  { name: 'strike', parts: [go(0, 1), WINDUP, STRIKE, RECOVER], from: 1.46, every: 0.045 },
  { name: 'recover', parts: [go(0, 1), WINDUP, STRIKE, RECOVER, go(1.5)], from: 1.93, every: 0.07 },
  {
    name: 'stagger',
    parts: [go(0, 1), { ...WINDUP, length: 0.3 }, STAGGER, go(1.5)],
    from: 1.29,
    every: 0.08,
  },
  { name: 'dead', parts: [go(0, 1), { phase: 'dead', length: 8 }], from: 0.98, every: 0.12 },
  {
    name: 'dead-running',
    parts: [go(5.5, 2), { phase: 'dead', length: 8 }],
    from: 1.98,
    every: 0.12,
  },
];

/** Every phase in one go, as in a fight. */
export const FIGHT: Scene = {
  name: 'fight',
  every: 1 / 30,
  parts: [
    { phase: 'idle', length: 4 },
    NOTICE,
    { phase: 'approach', length: 3, speed: 1.6, change: 0.4, turn: 0.3 },
    { phase: 'approach', length: 2, speed: 2.4, change: 0.4, turn: -0.75 },
    { phase: 'approach', length: 1.8, speed: 5.5, change: 0.5, turn: 0.35 },
    WINDUP,
    STRIKE,
    RECOVER,
    { phase: 'approach', length: 1.4, speed: 2, change: 0.3, turn: 1.9 },
    { phase: 'approach', length: 1.6, speed: 5.5, change: 0.35, turn: 0.4 },
    { ...WINDUP, length: 0.32 },
    STAGGER,
    { phase: 'approach', length: 2.2, speed: 1.5, change: 0.3, turn: -0.9 },
    WINDUP,
    STRIKE,
    RECOVER,
    { phase: 'approach', length: 1.2, speed: 1.2, change: 0.3, turn: 0.5 },
    { phase: 'dead', length: 3.5 },
  ],
};

/** The state at a time, worked out step by step like the rules do. */
export class Play {
  state: BeastState = { phase: 'idle', seconds: 0, length: 1, speed: 0, yaw: 0 };
  time = 0;
  readonly #parts: readonly Part[];
  #index = -1;
  #started = 0;
  #from = 0;

  constructor(scene: Scene) {
    this.#parts = scene.parts;
    this.#next();
  }

  get over(): boolean {
    return this.#index >= this.#parts.length;
  }

  advance(seconds: number): void {
    this.time += seconds;
    const part = this.#parts[this.#index];
    if (part && this.time - this.#started >= part.length - 1e-6) this.#next();
    const now = this.#parts[this.#index];
    if (!now) return;
    const passed = this.time - this.#started;
    const { speed = 0, change = 0, turn = 0 } = now;
    const share = change > 0 ? Math.min(1, passed / change) : 1;
    this.state = {
      phase: now.phase,
      seconds: passed,
      length: now.length,
      speed: this.#from + (speed - this.#from) * share,
      yaw: this.state.yaw + turn * seconds,
    };
  }

  #next(): void {
    this.#started += this.#parts[this.#index]?.length ?? 0;
    this.#from = this.state.speed;
    this.#index += 1;
  }
}
