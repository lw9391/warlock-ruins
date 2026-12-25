import type { MonsterSpawn } from './level.ts';
import type { MonsterReaction } from './reactions.ts';
import type { MonsterKind, MonsterPhase, MonsterState } from './state.ts';

interface MonsterRow {
  readonly health: number;
  /** Metres per second while it runs at the player, circles around them and walks home. */
  readonly speed: number;
  readonly circling: number;
  readonly walking: number;
  /** Metres per second, gained or lost in every second. */
  readonly acceleration: number;
  readonly braking: number;
  /** Radians per second. */
  readonly turning: number;
  /** From how high up it still jumps down, in metres. It goes round anything deeper. */
  readonly drops: number;
  /** How far away it notices the player, in metres. */
  readonly notices: number;
  /**
   * Hurt by the player, it hunts them up to `leash` metres outside its region, until it has neither
   * been hurt nor seen them for so many ticks.
   */
  readonly anger: { readonly ticks: number; readonly leash: number };
  /**
   * How far from the player it circles, and how long before it attacks, in ticks. Beyond `chases`
   * metres it runs after them instead.
   */
  readonly circle: {
    readonly radius: number;
    readonly chases: number;
    readonly least: number;
    readonly most: number;
  };
  /** It attacks from at most this far away, and only when it nearly faces the player. */
  readonly attack: { readonly distance: number; readonly facing: number };
  readonly damage: number;
  /** The upright cylinder that spells and the reticle find. */
  readonly radius: number;
  readonly height: number;
  /** Ticks. The phases that are not here last until something happens. */
  readonly lasts: Readonly<Partial<Record<MonsterPhase, number>>>;
  /**
   * The strip that the attack covers. The wind-up shows it, and the strike runs along it: `first`
   * and `last` are how fast at its two ends, where 1 is the average. Together they make 2.
   * During the first ticks of the wind-up it `follows` the player, by so many radians per second.
   */
  readonly lane: {
    readonly length: number;
    readonly width: number;
    readonly first: number;
    readonly last: number;
    readonly follows: { readonly ticks: number; readonly turning: number };
  };
  readonly reactions: readonly MonsterReaction[];
}

/** DESIGN, section 6. All are starting values, to be tuned by playing. */
export const MONSTERS: Readonly<Record<MonsterKind, MonsterRow>> = {
  jaguar: {
    health: 70,
    speed: 5.5,
    circling: 2.2,
    walking: 1.4,
    acceleration: 20,
    braking: 24,
    turning: 4,
    drops: 2,
    notices: 10,
    anger: { ticks: 360, leash: 12 },
    circle: { radius: 3.8, chases: 5.7, least: 50, most: 130 },
    attack: { distance: 4.2, facing: 0.15 },
    damage: 1,
    radius: 0.5,
    height: 1.2,
    lasts: { notice: 36, windup: 30, strike: 20, recover: 42, stagger: 48, dead: 96 },
    lane: {
      ...{ length: 5, width: 1.4, first: 1.9, last: 0.1 },
      follows: { ticks: 15, turning: 2 },
    },
    reactions: [
      { on: 'burn', do: 'hurt' },
      { on: 'push', do: 'hurt' },
      { on: 'push', do: 'stagger' },
      { on: 'push', do: 'shove', metres: 2 },
      { on: 'freeze', do: 'slow', ticks: 240, factor: 0.5 },
    ],
  },
};

export function startMonster({ id, kind, x, y, z, yaw }: MonsterSpawn): MonsterState {
  const { health } = MONSTERS[kind];
  return {
    id,
    kind,
    x,
    y,
    z,
    yaw,
    speed: 0,
    fallSpeed: 0,
    onGround: true,
    phase: 'idle',
    tick: 1,
    length: MONSTERS[kind].lasts.idle ?? 0,
    lane: null,
    met: [],
    circleTicks: 0,
    angryTicks: 0,
    side: 1,
    health,
    maxHealth: health,
    slowTicks: 0,
    pace: 1,
    shove: null,
  };
}
