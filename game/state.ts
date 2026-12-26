import type { Who } from './events.ts';
import type { Action } from './intent.ts';
import type { Element } from './reactions.ts';
import type { Lane, Point, Standing } from './shapes.ts';
import type { Spell } from './spells.ts';

/**
 * Everything that can change while playing. It is plain data that can be sent as JSON, and it is
 * never changed after the tick that made it, so two states can be blended.
 *
 * Everything ending in `Ticks` counts down, and 0 means that it is over.
 *
 * Dying and resting put everything back to its start, except `tick`, `shrine`, the two chosen spells
 * and what has `burnt`. What else is kept, such as found secrets, comes with milestone 2.
 */
export interface GameState {
  /** Ticks played. Time that stands still, in a pause or in hit-stop, is not counted. */
  readonly tick: number;
  /** Steps left during which the world stands still after a hit. */
  readonly hitStop: number;
  /**
   * Presses that could not be used yet: made during hit-stop, or a moment before what is being done
   * is over.
   */
  readonly waiting: readonly Action[];
  readonly player: Player;
  readonly camera: Camera;
  readonly aim: Aim;
  readonly projectiles: readonly Projectile[];
  /** The ring of Spirit Sight while it grows, or null. */
  readonly pulse: Pulse | null;
  /** As many as in the level, and in the same order. So are objects and traps. */
  readonly monsters: readonly MonsterState[];
  readonly objects: readonly ObjectState[];
  readonly traps: readonly TrapState[];
  /** The shrine where the player rested last, or null for the start of the game. */
  readonly shrine: string | null;
}

/** Something that takes time. */
export interface Timed {
  /** 1 in the state of the tick that began it, and `length` in the last one that has it. */
  readonly tick: number;
  /** In ticks. 0 when it lasts until something happens. */
  readonly length: number;
}

/** `x`, `y` and `z` are those of the middle of the soles. */
export interface Player extends Standing {
  /**
   * Height at which to draw the feet. The body is a cylinder that rests on the highest thing under
   * it, so on a ramp `y` lies above the floor under its middle. This is that floor.
   */
  readonly feetY: number;
  /** Metres per second that were really covered over the ground, so 0 against a wall. */
  readonly speed: number;
  /** Metres per second downwards. */
  readonly fallSpeed: number;
  readonly onGround: boolean;
  /** Where a fall leads back to. */
  readonly safe: Standing;

  readonly doing: PlayerAction | null;
  readonly spell: Spell;
  readonly previousSpell: Spell;
  /** Ticks left until each may be used again, and until mana begins to refill. */
  readonly waits: Waits;
  /** How long each of those waits was when it began, or 0 when there was none yet. */
  readonly waitLengths: Waits;

  readonly health: number;
  readonly maxHealth: number;
  readonly mana: number;
  readonly maxMana: number;
  readonly healCharges: number;
  readonly maxHealCharges: number;
  /** True in exactly the ticks in which a roll lets attacks pass. */
  readonly rollInvulnerable: boolean;
  /** Ticks left of being safe after a hit. */
  readonly hitInvulnerableTicks: number;
}

export interface Waits {
  readonly cast: number;
  readonly roll: number;
  readonly sight: number;
  readonly mana: number;
}

export interface PlayerAction extends Timed {
  /** `return` is a moment without control after a fall, so that nobody runs into the pit again. */
  readonly kind: 'cast' | 'sight' | 'roll' | 'heal' | 'die' | 'return';
  /** The way it goes, for a roll, or is aimed. */
  readonly yaw: number;
  /** What is cast. The chosen spell may change before the cast is over. */
  readonly spell: Spell | null;
}

/**
 * Where the camera really is. The picture may be smoother, but the rules never see that. Moving the
 * camera along its own line of sight never moves what is under the reticle.
 */
export interface Camera extends Standing {
  readonly pitch: number;
  /** From the camera to the point beside the player's head that it turns about, in metres. */
  readonly distance: number;
  /** The height that it takes the feet to be at. It follows them softly, so stairs do not shake it. */
  readonly feetY: number;
}

/** The first thing under the reticle. */
export interface Aim extends Point {
  /** Its `id`, or null for plain stone, thin air and everything hidden. */
  readonly on: string | null;
  /**
   * What it reacts to, even if there is nothing left to do, for the shape of the reticle and the
   * carvings. Empty for plain stone and for everything hidden, which must not be told apart.
   */
  readonly affectedBy: readonly Element[];
  /** Whether the chosen spell, cast now, would touch what is there. */
  readonly inReach: boolean;
}

export interface Projectile extends Point {
  readonly id: number;
  readonly spell: Spell;
  /** Metres per second. */
  readonly velocity: Point;
  /** Metres left before it goes out. */
  readonly reach: number;
  /** How far it may still turn towards a monster, in radians. */
  readonly bend: number;
}

/** The ring round its middle is `reach * tick / length` metres wide. */
export interface Pulse extends Point, Timed {
  readonly reach: number;
}

export type MonsterKind = 'jaguar';

export type MonsterPhase =
  | 'idle'
  | 'notice'
  | 'approach'
  /** A hop to one side, out of the way of a spell. */
  | 'dodge'
  | 'windup'
  | 'strike'
  | 'recover'
  | 'stagger'
  | 'dead';

/** `pounce`: from where it circles. `rush`: it comes running from afar and leaps out of the run. */
export type AttackName = 'pounce' | 'rush';

/** `tick` and `length` are those of the phase. */
export interface MonsterState extends Standing, Timed {
  readonly id: string;
  readonly kind: MonsterKind;
  readonly phase: MonsterPhase;
  /**
   * Metres per second that it really walks or pounces, the way it faces. Of a dodge only the
   * part that goes ahead counts.
   */
  readonly speed: number;
  /** Metres per second downwards, after it went over an edge. */
  readonly fallSpeed: number;
  readonly onGround: boolean;
  /**
   * What the attack hits, from the start of the wind-up until the strike is over. It turns after the
   * player at first, and stays where it is from then on.
   */
  readonly lane: Lane | null;
  /** Which attack that is, or the last one. */
  readonly attack: AttackName;
  /** It runs straight at the player and leaps, instead of circling first. */
  readonly rushes: boolean;
  /** Whom this attack has reached, so that it reaches nobody twice. */
  readonly met: readonly Who[];
  /** Ticks left that it circles around the player before it attacks. */
  readonly circleTicks: number;
  /** Ticks left that it hunts whoever hurt it, outside of its region, too. */
  readonly angryTicks: number;
  /** Ticks left in which it dodges nothing, and the last projectile that it has thought about. */
  readonly dodgeWait: number;
  readonly judged: number;
  /** The direction of its last dodge. The body does not turn while it hops. */
  readonly dodgeYaw: number;
  /** The way round: 1 has the player on its right. */
  readonly side: 1 | -1;
  readonly health: number;
  readonly maxHealth: number;
  readonly slowTicks: number;
  /** How fast time goes for it: 1, or less while it is slow. Its `tick` grows by this much. */
  readonly pace: number;
  /**
   * It is being pushed, whatever else it does: which way and how far in all, in metres. It does not
   * walk then, so this is no part of `speed`.
   */
  readonly shove: (Timed & { readonly yaw: number; readonly metres: number }) | null;
}

/** One shape for every kind. What a kind does not use stays as it was at the start. */
export interface ObjectState extends Point {
  readonly id: string;
  /** Nobody can see it now. */
  readonly hidden: boolean;
  /** Ticks left until a revealed thing hides again. */
  readonly shownTicks: number;
  readonly lit: boolean;
  /** Gone for good. */
  readonly burnt: boolean;
  readonly frozenTicks: number;
  /** Where along its groove it is sliding to, or null when it stands still. */
  readonly slidesTo: number | null;
  /** Nothing passes through it now. */
  readonly solid: boolean;
}

export type TrapKind = 'darts';
export type TrapPhase = 'ready' | 'warning' | 'strike' | 'rest';

/** `tick` and `length` are those of the phase. What it hits is the lane in the level. */
export interface TrapState extends Timed {
  readonly id: string;
  readonly phase: TrapPhase;
  /** Whom these darts have hit already. */
  readonly met: readonly Who[];
  readonly frozenTicks: number;
}
