import { hopOf, type BeastPhase, type BeastState } from '../../render/characters/beast/posture.ts';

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
  /** Where a dodge goes, in radians to the left of straight ahead; a quarter turn without it. */
  readonly way?: number;
}

/** How a hop goes sideways, as in the rules: metres, and how fast at its two ends. */
export const HOP = { metres: 2.4, first: 1.7, last: 0.3 };
const hopped = (done: number): number =>
  HOP.metres * (HOP.first * done + ((HOP.last - HOP.first) * done * done) / 2);

/** Metres that the root goes to the left up to this state, from so many seconds before. */
export function asideOf(state: BeastState, passed: number): number {
  const { phase, seconds, length } = state;
  if (phase !== 'dodge') return 0;
  const way = hopped(seconds / length) - hopped(Math.max(0, seconds - passed) / length);
  return hopOf(state).left * way;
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
const WINDUP = { phase: 'windup', length: 25 / 60 } as const;
const STRIKE = { phase: 'strike', length: 16 / 60, speed: 5 / (16 / 60) } as const;
/** Out of the run it slides into the wind-up, and leaps further. */
const RUSH = { phase: 'approach', length: 1.2, speed: 8.5, change: 0.35 } as const;
const SLIDE = [
  { phase: 'windup', length: 25 / 60, speed: 0, change: 0.25 },
  { phase: 'strike', length: 20 / 60, speed: 7 / (20 / 60) },
] as const;
const DODGE = { phase: 'dodge', length: 20 / 60 } as const;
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
  { name: 'rush', parts: [go(8.5)], from: 3, every: 0.03 },
  { name: 'slide', parts: [go(8.5, 2), ...SLIDE, RECOVER], from: 1.98, every: 0.07 },
  { name: 'dodge', parts: [go(3, 2), DODGE, go(3)], from: 1.98, every: 0.07 },
  {
    name: 'dodge-ahead',
    parts: [go(3, 2), { ...DODGE, way: 0.2 }, { ...go(3), change: 0.1 }],
    from: 1.98,
    every: 0.07,
  },
  {
    name: 'dodge-rushing',
    parts: [go(8.5, 2), { ...DODGE, way: -Math.PI / 2 }, { ...go(8.5), change: 0.3 }],
    from: 1.98,
    every: 0.07,
  },
  { name: 'stop', parts: [go(5.5, 2), { phase: 'idle', length: 3 }], from: 1.95, every: 0.06 },
  { name: 'circle', parts: [{ ...go(3), turn: 0.8 }], from: 3, every: 0.07 },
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
    RUSH,
    ...SLIDE,
    RECOVER,
    { phase: 'approach', length: 1.5, speed: 3, change: 0.4, turn: 0.8 },
    DODGE,
    { phase: 'approach', length: 1.2, speed: 3, change: 0.4, turn: 0.6 },
    { ...DODGE, way: 0.2 },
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
    const yaw = this.state.yaw + turn * seconds;
    const dodgeYaw = yaw + (now.way ?? Math.PI / 2);
    const next = { phase: now.phase, seconds: passed, length: now.length, yaw, dodgeYaw };
    if (now.phase === 'dodge') {
      // What goes ahead is the speed of the root, as in the rules.
      const way = hopped(passed / now.length) - hopped((passed - seconds) / now.length);
      this.state = {
        ...next,
        speed: (Math.max(0, hopOf({ ...next, speed: 0 }).ahead) * way) / seconds,
      };
      return;
    }
    this.state = {
      phase: now.phase,
      seconds: passed,
      length: now.length,
      speed: this.#from + (speed - this.#from) * share,
      yaw,
    };
  }

  #next(): void {
    this.#started += this.#parts[this.#index]?.length ?? 0;
    this.#from = this.state.speed;
    this.#index += 1;
  }
}
