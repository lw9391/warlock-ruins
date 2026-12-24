/** Things that happen once per press, as opposed to being held. */
export type Action =
  'cast' | 'sight' | 'roll' | 'use' | 'heal' | 'spell-1' | 'spell-2' | 'spell-3' | 'spell-previous';

/** What the player wants during one tick. Keyboard, gamepad and test scripts all produce this. */
export interface Intent {
  /** -1 (left) to 1 (right), seen from the aim direction. */
  readonly moveRight: number;
  /** -1 (back) to 1 (forward), seen from the aim direction. */
  readonly moveForward: number;
  readonly sprint: boolean;
  /** Radians around the vertical axis. 0 looks along -Z; positive turns left. */
  readonly aimYaw: number;
  /** Radians, positive upwards. */
  readonly aimPitch: number;
  /** In the order they were pressed. Each press is in the intent of exactly one tick. */
  readonly pressed: readonly Action[];
}

export const IDLE: Intent = {
  moveRight: 0,
  moveForward: 0,
  sprint: false,
  aimYaw: 0,
  aimPitch: 0,
  pressed: [],
};
