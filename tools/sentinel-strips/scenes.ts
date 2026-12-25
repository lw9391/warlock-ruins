import type { Phase, SentinelState } from '../../render/characters/sentinel/posture.ts';

/** One phase of a scene, as the rules would give it. */
export interface Part {
  readonly phase: Phase;
  /** Seconds. */
  readonly length: number;
  /** Seconds after which it is broken off, if it does not last its whole length. */
  readonly cut?: number;
  /** Metres per second, at its end when it changes from the part before. */
  readonly speed?: number;
  /** Seconds that the change of speed takes; without it the speed jumps. */
  readonly change?: number;
  /** Radians to the left in each second, for all of the part or for its first `turnFor` seconds. */
  readonly turn?: number;
  readonly turnFor?: number;
  readonly exposed?: boolean;
  /** Seconds after which a spell hits the shield. */
  readonly blockedAt?: number;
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
const NOTICE = { phase: 'notice', length: 0.8 } as const;
const WINDUP = { phase: 'windup', length: 0.9 } as const;
const STRIKE = { phase: 'strike', length: 0.35 } as const;
const RECOVER = { phase: 'recover', length: 1.2 } as const;
/** Force swings it round by so many radians in so many seconds. */
const swung = (angle: number, time = 0.45): Part => ({
  phase: 'stagger',
  length: 1.2,
  turn: angle / time,
  turnFor: time,
});
const go = (speed: number, length = 6): Part => ({ phase: 'approach', length, speed });
const ASLEEP: Part = { phase: 'idle', length: 2 };

export const SCENES: readonly Scene[] = [
  { name: 'idle', parts: [{ phase: 'idle', length: 40 }], from: 2.9, every: 0.15 },
  { name: 'notice', parts: [ASLEEP, NOTICE, go(0)], from: 2, every: 0.13 },
  { name: 'walk', parts: [go(1.5)], from: 3, every: 0.1 },
  { name: 'frozen-walk', parts: [go(0.75)], from: 3, every: 0.2 },
  { name: 'start', parts: [go(0, 2), go(1.5)], from: 1.95, every: 0.16 },
  { name: 'stop', parts: [go(1.5, 2.2), go(0, 3)], from: 2.1, every: 0.14 },
  { name: 'turn', parts: [{ ...go(0), turn: 1.2 }], from: 2, every: 0.16 },
  { name: 'curve', parts: [{ ...go(1.5), turn: 0.7 }], from: 3, every: 0.13 },
  { name: 'windup', parts: [go(1.5, 2), WINDUP, STRIKE], from: 2, every: 0.18 },
  { name: 'strike', parts: [go(0, 1), WINDUP, STRIKE, RECOVER], from: 1.88, every: 0.075 },
  { name: 'recover', parts: [go(0, 1), WINDUP, STRIKE, RECOVER, go(0)], from: 2.27, every: 0.24 },
  { name: 'stagger', parts: [go(0, 1), swung(Math.PI), go(0)], from: 1, every: 0.2 },
  {
    name: 'stagger-windup',
    parts: [go(0, 1), { ...WINDUP, length: 0.7 }, swung(-2.2), go(0)],
    from: 1.7,
    every: 0.2,
  },
  { name: 'blocked', parts: [{ ...go(0), blockedAt: 2 }], from: 1.98, every: 0.05 },
  { name: 'exposed', parts: [go(0, 1), { ...go(0), exposed: true }], from: 1, every: 0.16 },
  {
    name: 'dead',
    parts: [go(0, 1), { phase: 'dead', length: 1.6 }, { phase: 'dead', length: 9 }],
    from: 1.1,
    every: 0.21,
  },
  {
    name: 'dead-walking',
    parts: [go(1.5, 2.1), { phase: 'dead', length: 1.6 }],
    from: 2.1,
    every: 0.2,
  },
];

/** Every phase in one go, as in a fight. */
export const FIGHT: Scene = {
  name: 'fight',
  every: 1 / 30,
  parts: [
    { phase: 'idle', length: 2.6 },
    NOTICE,
    { phase: 'approach', length: 3, speed: 1.5, change: 0.4, turn: 0.15 },
    { phase: 'approach', length: 1.3, speed: 0, change: 0.3, turn: -1.1, blockedAt: 0.6 },
    WINDUP,
    STRIKE,
    RECOVER,
    { phase: 'approach', length: 1.6, speed: 1.5, change: 0.4, turn: 0.6 },
    swung(2.9),
    { phase: 'approach', length: 1.6, speed: 0, turn: 0.9, exposed: true },
    { phase: 'approach', length: 1.8, speed: 1.5, change: 0.4, turn: 0.5 },
    WINDUP,
    STRIKE,
    RECOVER,
    { phase: 'approach', length: 0.9, speed: 0.75, change: 0.3 },
    { ...WINDUP, length: 0.6 },
    swung(-2.2),
    { phase: 'approach', length: 1, speed: 0, exposed: true },
    { phase: 'dead', length: 1.6 },
  ],
};

/** The state at a time, worked out step by step like the rules do. */
export class Play {
  state: SentinelState = { phase: 'idle', seconds: 0, length: 1, speed: 0, yaw: 0 };
  time = 0;
  readonly #parts: readonly Part[];
  #index = 0;
  #started = 0;
  /** The speed before this part. */
  #from = 0;

  constructor({ parts }: Pick<Scene, 'parts'>) {
    this.#parts = parts;
    this.#show(0);
  }

  get over(): boolean {
    return this.#index >= this.#parts.length;
  }

  advance(seconds: number): void {
    this.time += seconds;
    const part = this.#parts[this.#index];
    const lasts = part?.cut ?? part?.length ?? 0;
    if (part && this.time - this.#started >= lasts - 1e-6) {
      this.#started += lasts;
      this.#from = this.state.speed;
      this.#index += 1;
    }
    this.#show(seconds);
  }

  #show(seconds: number): void {
    const part = this.#parts[this.#index];
    if (!part) return;
    const passed = Math.max(0, this.time - this.#started);
    const { phase, length, speed = 0, change = 0, turn = 0, turnFor = Infinity } = part;
    const share = change > 0 ? Math.min(1, passed / change) : 1;
    const { exposed = false, blockedAt = Infinity } = part;
    this.state = {
      ...{ phase, length, exposed },
      seconds: passed,
      speed: this.#from + (speed - this.#from) * share,
      yaw: this.state.yaw + (passed <= turnFor + 1e-6 ? turn * seconds : 0),
      ...(passed >= blockedAt ? { blocked: passed - blockedAt } : {}),
    };
  }
}
