import type { WraithState } from '../../render/characters/wraith/state.ts';
import { Play, type Part, type Scene } from '../beast-strips/scenes.ts';

/** The jaguar's scenes, and what only the wraith knows. */
export interface WraithScene extends Scene {
  /** Pairs of a second and how much of it is revealed then, with straight lines between them. */
  readonly revealed?: readonly (readonly [number, number])[];
  /** Metres per second to its left, for circling: seconds and speed. */
  readonly slides?: readonly (readonly [number, number])[];
}

/** The starting values of the rules, in seconds. */
export const NOTICE = { phase: 'notice', length: 0.6 } as const;
export const WINDUP = { phase: 'windup', length: 0.7 } as const;
export const STRIKE = { phase: 'strike', length: 0.25 } as const;
export const RECOVER = { phase: 'recover', length: 0.6 } as const;
export const STAGGER = { phase: 'stagger', length: 0.8 } as const;
export const DEAD = { phase: 'dead', length: 1.6 } as const;
export const go = (speed: number, length = 6): Part => ({ phase: 'approach', length, speed });
const calm: Part = { phase: 'idle', length: 2 };

const UNSEEN = [[0, 0]] as const;

export const SCENES: readonly WraithScene[] = [
  { name: 'idle', parts: [{ phase: 'idle', length: 30 }], from: 3, every: 1.1 },
  {
    name: 'notice',
    parts: [{ ...calm, length: 4.2 }, { ...NOTICE, turn: 2.2 }, go(1.5)],
    from: 4.15,
    every: 0.11,
  },
  { name: 'glide', parts: [go(3)], from: 3, every: 0.14 },
  { name: 'start', parts: [calm, { ...go(3), change: 0.25 }], from: 1.98, every: 0.12 },
  {
    name: 'stop',
    parts: [go(3, 2), { phase: 'approach', length: 3, speed: 0, change: 0.12 }],
    from: 1.98,
    every: 0.1,
  },
  {
    name: 'circle',
    parts: [{ ...go(0), turn: -0.5 }],
    slides: [
      [0, 0],
      [0.5, 2],
    ],
    from: 3,
    every: 0.2,
  },
  { name: 'curve', parts: [{ ...go(3), turn: 1.4 }], from: 3, every: 0.15 },
  { name: 'spin', parts: [{ phase: 'idle', length: 5, turn: 2.5 }], from: 2, every: 0.15 },
  { name: 'windup', parts: [go(1, 2), WINDUP, STRIKE], from: 1.99, every: 0.14 },
  { name: 'strike', parts: [go(0, 1), WINDUP, STRIKE, RECOVER], from: 1.62, every: 0.05 },
  { name: 'recover', parts: [go(0, 1), WINDUP, STRIKE, RECOVER, go(1.5)], from: 1.93, every: 0.13 },
  {
    name: 'stagger',
    parts: [go(0, 1), { ...WINDUP, length: 0.4 }, STAGGER, go(1)],
    from: 1.4,
    every: 0.13,
  },
  { name: 'dead', parts: [go(0, 1), DEAD], from: 1.02, every: 0.2 },
  { name: 'dead-long', parts: [go(3, 1), { ...DEAD, length: 9 }], from: 1.02, every: 0.25 },
  {
    name: 'unseen',
    parts: [{ phase: 'idle', length: 20 }],
    revealed: UNSEEN,
    from: 2,
    every: 0.25,
  },
  { name: 'unseen-glide', parts: [go(2.5)], revealed: UNSEEN, from: 2, every: 0.12 },
  {
    name: 'unseen-windup',
    parts: [go(0, 1), WINDUP, STRIKE, RECOVER],
    revealed: UNSEEN,
    from: 1.02,
    every: 0.15,
  },
  {
    name: 'appears',
    parts: [{ phase: 'idle', length: 20 }],
    revealed: [
      [2, 0],
      [2.4, 1],
    ],
    from: 2,
    every: 0.08,
  },
];

/** Every phase in one go, as in a fight. */
export const FIGHT: WraithScene = {
  name: 'fight',
  every: 1 / 30,
  parts: [
    { phase: 'idle', length: 3.6 },
    { ...NOTICE, turn: 0.9 },
    { phase: 'approach', length: 2.2, speed: 2.6, change: 0.35, turn: 0.15 },
    { phase: 'approach', length: 1.0, speed: 0, change: 0.12, turn: -0.3 },
    WINDUP,
    STRIKE,
    RECOVER,
    { phase: 'approach', length: 2.4, speed: 0, turn: -0.45 },
    { phase: 'approach', length: 0.7, speed: 0 },
    WINDUP,
    STRIKE,
    RECOVER,
    { phase: 'approach', length: 1.6, speed: 3, change: 0.25, turn: 0.9 },
    { ...WINDUP, length: 0.45 },
    STAGGER,
    { phase: 'approach', length: 1.4, speed: 1.4, change: 0.3, turn: -0.6 },
    WINDUP,
    STRIKE,
    { ...RECOVER, length: 0.35 },
    DEAD,
  ],
  slides: [
    [9.0, 0],
    [9.3, 2.2],
    [11.2, 2.2],
    [11.35, 0],
  ],
  revealed: [
    [0, 0],
    [9.9, 0],
    [10.2, 1],
  ],
};

const read = (points: readonly (readonly [number, number])[], x: number): number => {
  let [fromX, fromY] = points[0] ?? [0, 0];
  for (const [toX, toY] of points) {
    if (x <= toX)
      return toX === fromX ? toY : fromY + ((toY - fromY) * (x - fromX)) / (toX - fromX);
    [fromX, fromY] = [toX, toY];
  }
  return fromY;
};

/** The state at a time, and where the rules would have put it. */
export class WraithPlay extends Play {
  readonly #scene: WraithScene;

  constructor(scene: WraithScene) {
    super(scene);
    this.#scene = scene;
  }

  get shown(): WraithState {
    const { revealed } = this.#scene;
    return { ...this.state, ...(revealed && { revealed: read(revealed, this.time) }) };
  }

  /** Moves a place as the rules do, `seconds` further. */
  carry(position: { x: number; z: number }, seconds: number): void {
    const { speed, yaw } = this.state;
    const slides = read(this.#scene.slides ?? [[0, 0]], this.time);
    position.x -= (Math.sin(yaw) * speed + Math.cos(yaw) * slides) * seconds;
    position.z -= (Math.cos(yaw) * speed - Math.sin(yaw) * slides) * seconds;
  }
}
