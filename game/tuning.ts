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
/** From the last hit to standing at the shrine: within 2 s (DESIGN, section 3). */
export const DEATH_TICKS = 90;

/** Spells leave the staff at this height above the feet, in metres. */
export const CAST_HEIGHT = 1.4;

export const ROLL_TICKS = 36;
export const SIGHT_TICKS = 36;
export const SIGHT_REACH = 14;
export const HEAL_TICKS = 48;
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
} as const;
/** How far the reticle finds something, in metres. */
export const AIM_REACH = 30;
