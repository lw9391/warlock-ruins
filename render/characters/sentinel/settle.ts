import { Quaternion, Vector3 } from 'three';
import { swing, type Spring } from '../../heroes/spring.ts';
import type { BoneName } from './rig.ts';

/** Stones that lie loosely on the body, and how far each gives way, as a share. */
const LOOSE = {
  crest: 1.1,
  slab_l: 1,
  slab_r: 1,
  ribs_l: 0.8,
  ribs_r: 0.8,
  shoulder_l: 1.2,
  shoulder_r: 1.2,
  tasset_l: 1.6,
  tasset_r: 1.6,
  core: 0.5,
  head: 0.5,
} as const satisfies Partial<Record<BoneName, number>>;
type Loose = keyof typeof LOOSE;

/** Metres a second that a stone jumps when the body is hit with full strength. */
const JUMPS = 0.62;
const MOST = 0.028;
/** Radians that it turns for each metre that it moves. */
const TURNS = 2.6;
const DAMPING = 0.24;
/** Every stone rings in its own pace, in radians per second. */
const PACE = { least: 27, spread: 16 };
/** Now and then one of a sleeping statue slips a little and stays there: seconds, metres. */
const SLIPS = { least: 5.5, spread: 6, by: 0.009 };

/** A number from 0 to 1 that always is the same for the same `n`. */
const chance = (n: number): number => {
  const x = Math.sin(n * 127.1 + 11.7) * 43758.5453;
  return x - Math.floor(x);
};

interface Stone {
  readonly name: Loose;
  readonly gives: number;
  readonly pace: number;
  /** Where it moves to and around what it turns, seen from the bone that it lies on. */
  readonly way: Vector3;
  readonly axis: Vector3;
  readonly spring: Spring;
  /** Where it has come to rest. */
  rests: number;
}

const small = new Quaternion();

/** The stones grind and rattle against each other whenever the body is struck or strikes. */
export class Settling {
  readonly #stones: ReadonlyMap<string, Stone>;
  #slips = 0;
  #next = 3;

  constructor() {
    this.#stones = new Map(
      Object.entries(LOOSE).map(([name, gives], i) => {
        const [a, b] = [chance(i) * 2 - 1, chance(i + 40) * 2 - 1];
        const stone: Stone = {
          name: name as Loose,
          gives,
          pace: PACE.least + PACE.spread * chance(i + 80),
          way: new Vector3(a * 0.6, -0.8, b * 0.6).normalize(),
          axis: new Vector3(b, a * 0.5, a).normalize(),
          spring: { value: 0, speed: 0 },
          rests: 0,
        };
        return [name, stone];
      }),
    );
  }

  jolt(strength: number): void {
    for (const { spring, gives } of this.#stones.values()) spring.speed += JUMPS * strength * gives;
  }

  /** `asleep` is 1 for a statue that stands and waits. */
  advance(seconds: number, asleep: number): void {
    if (seconds <= 0) return;
    if (asleep > 0.98) this.#next -= seconds;
    if (this.#next <= 0) this.#slip();
    for (const { spring, pace, rests } of this.#stones.values()) {
      swing(spring, rests, pace, DAMPING, seconds);
      spring.value = Math.max(-MOST, Math.min(MOST, spring.value));
    }
  }

  #slip(): void {
    const n = this.#slips++;
    this.#next = SLIPS.least + SLIPS.spread * chance(n + 200);
    const stones = [...this.#stones.values()];
    const first = Math.floor(chance(n + 300) * stones.length);
    for (const i of [first, (first + 3) % stones.length]) {
      const stone = stones[i];
      if (!stone) continue;
      stone.rests = stone.rests > 0 ? 0 : SLIPS.by * stone.gives;
      stone.spring.speed += i === first ? 0.12 : 0.05;
    }
  }

  /** Moves a stone that is about to be posed. `under` is the turn of the bone that it lies on. */
  shake(name: Loose, under: Quaternion, turn: Quaternion, slide: Vector3): void {
    const stone = this.#stones.get(name);
    if (!stone) return;
    slide.copy(stone.way).multiplyScalar(stone.spring.value).applyQuaternion(under);
    turn.multiply(small.setFromAxisAngle(stone.axis, stone.spring.value * TURNS));
  }
}
