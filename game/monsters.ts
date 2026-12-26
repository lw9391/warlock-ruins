import type { MonsterSpawn } from './level.ts';
import type { Element, MonsterReaction } from './reactions.ts';
import type { AttackName, MonsterKind, MonsterPhase, MonsterState } from './state.ts';

interface AttackRow {
  /** It attacks from at most this far away, and only when it nearly faces the player. */
  readonly distance: number;
  readonly facing: number;
  /** Ticks of warning, and of the attack itself. */
  readonly windup: number;
  readonly strike: number;
  /** Ticks in which it still slides on when it comes running. The attack starts where that ends. */
  readonly slides: number;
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
}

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
   * metres it runs after them instead. Hurt by them, it waits at most `hurt` ticks more.
   */
  readonly circle: {
    readonly radius: number;
    readonly chases: number;
    readonly least: number;
    readonly most: number;
    readonly hurt: number;
  };
  readonly attacks: Readonly<Record<AttackName, AttackRow>>;
  /**
   * How fast it runs when it rushes, and from how far away at least. The chances are for when it
   * has just found the player, for every time after that, and for each second in which it has to run
   * after somebody.
   */
  readonly rush: {
    readonly speed: number;
    readonly least: number;
    readonly chance: { readonly first: number; readonly later: number; readonly chasing: number };
  };
  /**
   * A hop out of the way of what flies at it with this element, while it runs or circles: so many
   * `metres` aside, once it is at most `sees` ticks away. The chance grows from `near` to `far`
   * with the distance of the player. Then it dodges nothing for `waits` ticks.
   */
  readonly dodge: {
    readonly from: Element;
    readonly metres: number;
    readonly least: number;
    /** The cosine of the widest angle between its body and the way that it hops. */
    readonly backwards: number;
    /** How fast at its two ends, as for the lane of an attack. */
    readonly first: number;
    readonly last: number;
    readonly sees: number;
    readonly waits: number;
    readonly near: { readonly metres: number; readonly chance: number };
    readonly far: { readonly metres: number; readonly chance: number };
  };
  readonly damage: number;
  /** The upright cylinder that spells and the reticle find. */
  readonly radius: number;
  readonly height: number;
  /** Ticks. Attacks have their own, and the other phases last until something happens. */
  readonly lasts: Readonly<Partial<Record<MonsterPhase, number>>>;
  readonly reactions: readonly MonsterReaction[];
}

/** DESIGN, section 6. All are starting values, to be tuned by playing. */
export const MONSTERS: Readonly<Record<MonsterKind, MonsterRow>> = {
  jaguar: {
    health: 70,
    speed: 6.5,
    circling: 3,
    walking: 1.4,
    acceleration: 20,
    braking: 24,
    turning: 4,
    drops: 2,
    notices: 10,
    anger: { ticks: 360, leash: 12 },
    circle: { radius: 3.8, chases: 5.7, least: 60, most: 150, hurt: 45 },
    attacks: {
      pounce: {
        ...{ distance: 4.2, facing: 0.15, windup: 25, strike: 16, slides: 0 },
        lane: {
          ...{ length: 5, width: 1.4, first: 1.9, last: 0.1 },
          follows: { ticks: 12, turning: 2 },
        },
      },
      rush: {
        ...{ distance: 6.6, facing: 0.15, windup: 25, strike: 20, slides: 15 },
        lane: {
          ...{ length: 7, width: 1.4, first: 1.7, last: 0.3 },
          follows: { ticks: 12, turning: 2 },
        },
      },
    },
    rush: { speed: 8.5, least: 5, chance: { first: 0.8, later: 0.4, chasing: 0.7 } },
    dodge: {
      ...{
        from: 'burn',
        metres: 2.4,
        least: 1.6,
        backwards: -0.3,
        first: 1.7,
        last: 0.3,
        sees: 18,
        waits: 100,
      },
      near: { metres: 4, chance: 0.15 },
      far: { metres: 11, chance: 0.75 },
    },
    damage: 1,
    radius: 0.5,
    height: 1.2,
    lasts: { notice: 36, dodge: 20, recover: 42, stagger: 48, dead: 96 },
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
    attack: 'pounce',
    rushes: false,
    met: [],
    circleTicks: 0,
    angryTicks: 0,
    dodgeWait: 0,
    judged: 0,
    dodgeYaw: 0,
    side: 1,
    health,
    maxHealth: health,
    slowTicks: 0,
    pace: 1,
    shove: null,
  };
}
