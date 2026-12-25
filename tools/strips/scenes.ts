import type { ActName } from '../../render/heroes/acts.ts';
import { ROLL_SPEED, ROLL_TICKS, TICKS_PER_SECOND } from '../../game/tuning.ts';
import { GAIT_SPEED } from '../../render/heroes/gait.ts';

/** What the player does in a strip. Times are in seconds from its first picture. */
export interface Scene {
  readonly name: string;
  /** Seconds between two pictures. */
  readonly every: number;
  /** Metres per second at a time; before 0 as well, to start in full swing. */
  readonly speed: (time: number) => number;
  /** Goes backwards. */
  readonly backwards?: boolean;
  /** Radians to the left. */
  readonly yaw?: (time: number) => number;
  /** What is played, and when. */
  readonly act?: readonly [ActName, number];
  /** Metres behind the player that the camera looks at. */
  readonly behind?: number;
}

const RUN = GAIT_SPEED.run;
const still = (): number => 0;
const running = (): number => RUN;
/** As fast as the rules make a roll. */
const rolling = (time: number): number => {
  const done = (time * TICKS_PER_SECOND) / ROLL_TICKS;
  const { first, last } = ROLL_SPEED;
  return done > 0 && done < 1 ? first + (last - first) * done : 0;
};

export const SCENES: readonly Scene[] = [
  { name: 'idle', every: 0.15, speed: still },
  { name: 'walk', every: 0.13, speed: () => GAIT_SPEED.walk },
  { name: 'run', every: 0.08, speed: running },
  { name: 'sprint', every: 0.07, speed: () => GAIT_SPEED.sprint },
  { name: 'start', every: 0.05, speed: (time) => (time > 0 ? RUN : 0) },
  { name: 'stop', every: 0.05, speed: (time) => (time > 0 ? 0 : RUN) },
  {
    name: 'turn',
    every: 0.05,
    speed: running,
    yaw: (time) => Math.min(Math.PI / 2, Math.max(0, (time - 0.05) * 12)),
  },
  { name: 'roll', every: 0.1, speed: running, act: ['roll', 0] },
  { name: 'roll-back', every: 0.1, speed: rolling, backwards: true, act: ['roll-back', 0] },
  { name: 'cast', every: 0.14, speed: still, act: ['cast', 0] },
  { name: 'run-cast', every: 0.14, speed: running, act: ['cast', 0] },
  { name: 'sight', every: 0.3, speed: still, act: ['sight', 0] },
  { name: 'heal', every: 0.13, speed: still, act: ['heal', 0] },
  { name: 'walk-heal', every: 0.13, speed: () => GAIT_SPEED.walk, act: ['heal', 0] },
  { name: 'hit', every: 0.1, speed: still, act: ['hit', 0] },
  { name: 'death', every: 0.2, speed: still, act: ['death', 0], behind: 0.7 },
];
