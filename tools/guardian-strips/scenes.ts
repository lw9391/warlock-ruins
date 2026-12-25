import type { Point } from '../../game/shapes.ts';
import type {
  Blow,
  GuardianState,
  HandAct,
  HandState,
} from '../../render/characters/guardian/state.ts';

/** What one hand does in a part of a scene. */
export interface HandPart {
  readonly act: HandAct;
  readonly phase?: HandState['phase'];
  readonly length?: number;
  /** Left out, it is where the player stands when the act begins. */
  readonly target?: Point;
  /** Metres to the left of the head's way to the player at which it aims instead. */
  readonly aside?: number;
  /** Frost: its time passes half as fast. */
  readonly slowed?: boolean;
}

/** A stretch of time as the rules would give it. A hand that does the same as before goes on. */
export interface Part {
  readonly length: number;
  readonly phase?: GuardianState['phase'];
  readonly left?: HandPart;
  readonly right?: HandPart;
  readonly exposed?: boolean;
  readonly worn?: boolean;
  /** It is hit at so many seconds. */
  readonly hits?: readonly number[];
  /** Metres that the player walks, to the right and away from the head. */
  readonly walks?: readonly [number, number];
}

export interface Scene {
  readonly name: string;
  readonly parts: readonly Part[];
  /** Seconds that pass before the first picture. */
  readonly from?: number;
  /** Seconds between two pictures of a strip. */
  readonly every: number;
  readonly player?: Point;
}

const HOVER: HandPart = { act: 'hover' };
const PLAYER: Point = { x: 0.6, y: 0, z: -6 };
/** The starting values of the rules, in seconds: DESIGN, section 6. */
export const LENGTHS = {
  slam: { windup: 1.2, strike: 0.3, recover: 1.3 },
  sweep: { windup: 1.0, strike: 0.75, recover: 1.4 },
  volley: { windup: 1.0, strike: 1.1, recover: 0.8 },
} as const;
const WAKING = 3;
const STUCK = 4;
const THROWN = 4;

const float = (length: number, more: Omit<Part, 'length'> = {}): Part => ({ length, ...more });

const APART = 0.95;

type Hands = 'left' | 'right' | 'both';
/** A blow from its wind-up until the hand is back. */
function blow(act: Blow, hand: Hands, more: Omit<Part, 'length'> = {}, target?: Point): Part[] {
  return (['windup', 'strike', 'recover'] as const).map((phase) => {
    const own: HandPart = { act, phase, ...(target && { target }) };
    // Two hands need room beside each other.
    const apart = hand === 'both' && act === 'slam' ? APART : 0;
    return {
      length: LENGTHS[act][phase],
      phase,
      ...(hand !== 'right' && { left: { ...own, aside: apart } }),
      ...(hand !== 'left' && { right: { ...own, aside: -apart } }),
      ...more,
    };
  });
}
/** A slowed slam: it sticks, Force knocks it away, and the head is open for as long as it flies. */
function opening(hand: 'left' | 'right', more: Omit<Part, 'length'> = {}): Part[] {
  const on = (own: HandPart): Partial<Part> => ({ [hand]: own });
  return [
    { length: 0.5, phase: 'windup', ...on({ act: 'slam', phase: 'windup', length: 1.2 }), ...more },
    {
      ...{ length: 1.4, phase: 'windup' },
      ...on({ act: 'slam', phase: 'windup', length: 1.2, slowed: true }),
      ...more,
    },
    { length: 2.4, ...on({ act: 'stuck', length: STUCK }), ...more },
    {
      ...{ length: THROWN, exposed: true, hits: [1.3, 1.85, 2.4] },
      ...on({ act: 'thrown', length: THROWN }),
      ...more,
    },
  ];
}
const SLEEP: Part = { length: 2, phase: 'idle', left: { act: 'lie' }, right: { act: 'lie' } };
const WAKE: Part = {
  length: WAKING,
  phase: 'notice',
  left: { act: 'wake' },
  right: { act: 'wake' },
};
const DIES: Part = { length: 4, phase: 'dead', left: { act: 'dead' }, right: { act: 'dead' } };

export const SCENES: readonly Scene[] = [
  { name: 'idle', parts: [SLEEP], every: 0.3 },
  { name: 'notice', parts: [SLEEP, WAKE, float(2)], from: 2.2, every: 0.52 },
  { name: 'hover', parts: [float(9)], from: 2, every: 1.1 },
  { name: 'angry', parts: [float(9, { worn: true })], from: 3, every: 0.5 },
  { name: 'look', parts: [float(1), float(3, { walks: [7, 0] }), float(3)], from: 1, every: 0.8 },
  { name: 'slam', parts: [float(1), ...blow('slam', 'left')], from: 1.05, every: 0.225 },
  {
    name: 'slam-lands',
    parts: [float(1), ...blow('slam', 'left')],
    from: 1.94,
    every: 0.065,
  },
  { name: 'slam-back', parts: [float(1), ...blow('slam', 'right')], from: 2.45, every: 0.25 },
  { name: 'slam-both', parts: [float(1), ...blow('slam', 'both')], from: 1.3, every: 0.2 },
  { name: 'sweep', parts: [float(1), ...blow('sweep', 'left')], from: 1.1, every: 0.18 },
  { name: 'sweep-runs', parts: [float(1), ...blow('sweep', 'left')], from: 1.95, every: 0.14 },
  { name: 'sweep-back', parts: [float(1), ...blow('sweep', 'right')], from: 2.7, every: 0.28 },
  { name: 'volley', parts: [float(1), ...blow('volley', 'left')], from: 1.2, every: 0.2 },
  { name: 'volley-shoots', parts: [float(1), ...blow('volley', 'right')], from: 2.0, every: 0.055 },
  {
    name: 'slowed',
    parts: [float(1), ...opening('left')],
    from: 1.4,
    every: 0.35,
  },
  { name: 'stuck', parts: [float(1), ...opening('left')], from: 2.95, every: 0.2 },
  { name: 'thrown', parts: [float(1), ...opening('left'), float(1)], from: 5.3, every: 0.3 },
  { name: 'exposed', parts: [float(1), ...opening('right'), float(1)], from: 5.2, every: 0.55 },
  { name: 'hurt', parts: [float(1), float(2, { hits: [0.1] })], from: 1.05, every: 0.09 },
  { name: 'dead', parts: [float(1), DIES], from: 1, every: 0.33 },
  {
    name: 'dead-slam',
    parts: [
      float(1),
      ...blow('slam', 'left')
        .slice(0, 1)
        .map((part) => ({ ...part, length: 0.9 })),
      DIES,
    ],
    from: 1.8,
    every: 0.3,
  },
];

const walk = (x: number, z: number): { walks: readonly [number, number] } => ({ walks: [x, z] });
/** A fight as the rules might have it, every act in it. */
export const FIGHT: Scene = {
  name: 'fight',
  every: 1 / 30,
  player: { x: 0.4, y: 0, z: -7.5 },
  parts: [
    { ...SLEEP, length: 0.5 },
    { ...WAKE, ...walk(0, 0.8) },
    float(0.3, walk(0.6, 0.4)),
    ...blow('slam', 'left', walk(0.55, 0)),
    ...blow('sweep', 'right', walk(-0.4, 0.1)),
    ...blow('volley', 'left', walk(-0.5, 0)),
    ...opening('right').map((part, i) => (i === 2 ? { ...part, length: 1.3 } : part)),
    ...blow('sweep', 'left', { worn: true }),
    ...blow('slam', 'both', { worn: true, ...walk(0.2, 0) }),
    float(0.2, { worn: true, hits: [0.1] }),
    { ...DIES, length: 3.8, worn: true },
  ],
};

/** The state at a time, worked out step by step like the rules do. */
export class Play {
  state!: GuardianState;
  time = 0;
  player: Point;
  readonly #parts: readonly Part[];
  #index = 0;
  #started = 0;
  #hurtAt = -Infinity;
  #hands: [HandState, HandState];

  constructor(scene: Scene) {
    this.#parts = scene.parts;
    this.player = scene.player ?? PLAYER;
    const none: HandState = {
      act: 'hover',
      phase: 'windup',
      seconds: 0,
      length: 0,
      target: null,
      slowed: false,
    };
    this.#hands = [none, none];
    this.#enter();
    this.#show();
  }

  get over(): boolean {
    return this.#index >= this.#parts.length;
  }

  advance(seconds: number): void {
    this.time += seconds;
    const part = this.#parts[this.#index];
    if (!part) return;
    const before = this.time - seconds - this.#started;
    const [x, z] = part.walks ?? [0, 0];
    this.player = {
      ...this.player,
      x: this.player.x + (x * seconds) / part.length,
      z: this.player.z - (z * seconds) / part.length,
    };
    this.#hands = this.#hands.map((hand) => ({
      ...hand,
      seconds: hand.seconds + seconds * (hand.slowed ? 0.5 : 1),
    })) as [HandState, HandState];
    if (part.hits?.some((at) => at > before - 1e-9 && at <= before + seconds - 1e-9)) {
      this.#hurtAt = this.time;
    }
    if (this.time - this.#started >= part.length - 1e-6) {
      this.#started += part.length;
      this.#index += 1;
      this.#enter();
    }
    this.#show();
  }

  #enter(): void {
    const part = this.#parts[this.#index];
    if (!part) return;
    this.#hands = ([part.left, part.right] as const).map((own = HOVER, i) => {
      const last = this.#hands[i as 0 | 1];
      const { act, phase = 'windup', slowed = false, length = part.length } = own;
      const goesOn = last.act === act && last.phase === phase && last.length === length;
      const same = act === last.act && target(last, own);
      return {
        ...{ act, phase, slowed },
        length: act === 'hover' || act === 'lie' ? 0 : length,
        seconds: goesOn || (act === 'hover' && last.act === 'hover') ? last.seconds : 0,
        target:
          own.target ?? (same || act === 'stuck' ? last.target : besides(this.player, own.aside)),
      };
    }) as [HandState, HandState];
  }

  #show(): void {
    const part = this.#parts[Math.min(this.#index, this.#parts.length - 1)];
    if (!part) return;
    this.state = {
      ...{ x: 0, y: 0, z: 0, yaw: 0, speed: 0 },
      phase: part.phase ?? 'approach',
      seconds: this.time - this.#started,
      length: part.phase === undefined ? 0 : part.length,
      hands: this.#hands,
      look: { ...this.player },
      exposed: part.exposed ?? false,
      worn: part.worn ?? false,
      hurt: this.time - this.#hurtAt,
    };
  }
}
/** A place so far to the left of the head's way to another one. */
function besides({ x, y, z }: Point, aside = 0): Point {
  const far = Math.hypot(x, z);
  return { x: x + (z / far) * aside, y, z: z - (x / far) * aside };
}
/** Whether a blow goes on against the same place. */
const target = (last: HandState, own: HandPart): boolean =>
  last.target !== null && (own.phase ?? 'windup') !== 'windup';
