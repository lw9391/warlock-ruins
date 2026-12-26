/** Every number that can be tuned in the rules. Timings are in ticks, speeds in metres per second. */

export const TICKS_PER_SECOND = 60;

/** One frame runs at most this many ticks. Beyond that the game slows down. */
export const MAX_TICKS_PER_FRAME = 5;

export const RUN_SPEED = 5;
export const SPRINT_SPEED = 7;

/** The body is a standing cylinder: its flat underside climbs a step of exactly this height. */
export const PLAYER_RADIUS = 0.3;
export const PLAYER_HEIGHT = 1.8;
export const STEP_HEIGHT = 0.38;
/** Radians. Steeper slopes are walls. */
export const STEEPEST_SLOPE = (45 * Math.PI) / 180;
/** Metres per second, gained in every second of falling. */
export const GRAVITY = 20;
/** Slower than this counts as standing: pushing into a corner still creeps a little. */
export const STILL_SPEED = 0.1;
/** Falling only returns the player to places with floor this far around them, in metres. */
export const SAFE_MARGIN = 0.5;

export const MAX_HEALTH = 5;
export const MAX_MANA = 100;
export const MAX_HEAL_CHARGES = 2;
export const FALL_DAMAGE = 1;
/** How long the player has no control after a fall, and nothing can hurt them. */
export const RETURN_TICKS = 30;
/** From the last hit to standing at the shrine: within 2 s (DESIGN, section 3). */
export const DEATH_TICKS = 90;

/** Spells leave the staff at this height above the feet, in metres. */
export const CAST_HEIGHT = 1.4;
/** Walking while casting. */
export const CAST_SPEED = 2.5;

/** The first tick of Spirit Sight in which something else may break it off. See SPELLS, too. */
export const SIGHT_CANCEL_TICK = 9;
/**
 * A press that comes this much too early waits until it can be used, so that the next cast or roll
 * is not lost.
 */
export const PATIENCE_TICKS = 12;

/** Mana that comes back in a second, and how long after a cast that begins. */
export const MANA_PER_SECOND = 20;
export const MANA_WAIT_TICKS = 48;

/** How far a projectile turns towards a monster in all and in one tick, in radians. */
export const BEND = { most: (4 * Math.PI) / 180, perTick: (0.4 * Math.PI) / 180 } as const;

/** How long a block slides to the next cell, and how long a cell is, in metres. */
export const SLIDE_TICKS = 18;
export const CELL = 1;
/**
 * A push at an angle still moves a block, but not when it goes more across the groove than along
 * it: the cosine of the widest angle.
 */
export const SLIDE_ALONG = 0.5;

export const ROLL_TICKS = 36;
/** The first and the last tick of a roll in which attacks pass through. */
export const ROLL_SAFE = { first: 3, last: 20 } as const;
/** From the end of a roll to the next one. */
export const ROLL_WAIT_TICKS = 12;
/** A roll starts fast and slows down. Together with its length this makes 4.5 m. */
export const ROLL_SPEED = { first: 9, last: 6 } as const;
export const SIGHT_TICKS = 36;
export const SIGHT_REACH = 14;
export const SIGHT_WAIT_TICKS = 360;
export const HEAL_TICKS = 96;
/** The tick of a drink in which it helps. A hit before it wastes the time, but not the charge. */
export const HEAL_SIP_TICK = 67;
export const HEAL_AMOUNT = 2;
/** Walking while drinking. */
export const HEAL_SPEED = 2;
/**
 * Standing in a monster, the player is moved out of it at this speed. It is more than they can
 * sprint, so nobody walks through one.
 */
export const PUSH_OUT_SPEED = 9;

/** How monsters find their way. Angles are in radians. */
export const STEERING = {
  /** What it tries, one after the other, when something is in the way. */
  detours: [0, 0.5, -0.5, 1, -1, 1.6, -1.6, 2.2, -2.2, Math.PI],
  /** How far it looks ahead, as the time until it is there. */
  seconds: 0.25,
  /** How much a circle bends in or out at most when it is too wide or too narrow. */
  lean: 0.8,
  /** The part of its speed that is left in the sharpest turn. */
  slowest: 0.2,
  /** Near enough to its place at home, in metres. */
  arrived: 0.3,
  /** How finely it looks at the ground in the way of an attack, in metres. */
  step: 0.25,
  /** Where it gets less far than this part of a step, something is in the way. */
  straight: 0.99,
  /** Where it gets less far than this part of the way ahead, it looks for another. */
  moves: 0.5,
  /** The part of its width that has to fit through where it looks ahead. */
  body: 0.9,
} as const;
/** More monsters than this never attack at the same moment. The others circle. */
export const MOST_ATTACKERS = 2;
/** How far out of its region a monster goes for a player whom it has noticed, in metres. */
export const REGION_MARGIN = 1;

/** How long a monster that is pushed away moves. */
export const SHOVE_TICKS = 24;

/** How long the world stands still when the player or a monster is hurt. */
export const HIT_STOP = { player: 5, monster: 2 } as const;
/** How long nothing else can hurt the player after a hit. */
export const HIT_INVULNERABLE_TICKS = 48;
/** How near a shrine has to be to use it, in metres from its middle. */
export const SHRINE_REACH = 2;

/** DESIGN, section 9. Metres, and radians for the tilt. */
export const CAMERA = {
  pivotHeight: 1.5,
  right: 0.6,
  behind: 4.5,
  highestPitch: (35 * Math.PI) / 180,
  lowestPitch: (-60 * Math.PI) / 180,
  /**
   * No wall comes nearer to the camera than this. Everything within 0.1 m ahead is cut off, and at
   * 80° in a window of 21:9 the corners of that cut lie 0.24 m away. Less than PLAYER_RADIUS, so
   * that the camera always has room where the body does.
   */
  radius: 0.25,
  /** The part of the way to the height of the feet that it makes in each tick, and its most lag. */
  following: 0.2,
  mostBehind: 0.45,
  /** Whoever covers more metres than this in a tick was put there, and it does not fly after them. */
  jump: 1,
} as const;
/**
 * A spell leaves the staff, but the reticle is seen from beside the head. Near a wall the two may
 * point in different directions. Beyond this angle, in radians, a spell goes the way of the look.
 */
export const MOST_ASIDE = (40 * Math.PI) / 180;
/** How far the reticle finds something, in metres. */
export const AIM_REACH = 30;
