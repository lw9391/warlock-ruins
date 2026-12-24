import type { Action, Intent } from './intent.ts';
import { RUN_SPEED, SPRINT_SPEED, TICKS_PER_SECOND } from './tuning.ts';

export interface Player {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** The way the body faces, in radians. 0 faces -Z; positive turns left. */
  readonly yaw: number;
  /** Metres per second over the ground. */
  readonly speed: number;
}

/** Plain data, and never changed after the tick that made it, so two states can be blended. */
export interface GameState {
  /** Ticks played. Time that stands still, in a pause or in hit-stop, is not counted. */
  readonly tick: number;
  /** Steps left during which the world stands still after a hit. */
  readonly hitStop: number;
  /** Presses made during hit-stop, which the first tick after it uses. */
  readonly waiting: readonly Action[];
  readonly player: Player;
}

export type GameEvent = {
  /** A press reached the rules. Spells, roll and the rest replace this in milestone 1. */
  readonly type: 'action';
  readonly tick: number;
  readonly action: Action;
};

export interface StepResult {
  readonly state: GameState;
  readonly events: readonly GameEvent[];
}

export function createState(): GameState {
  return {
    tick: 0,
    hitStop: 0,
    waiting: [],
    player: { x: 0, y: 0, z: 0, yaw: 0, speed: 0 },
  };
}

/** Advances the rules by one fixed tick. The same state and intent always give the same result. */
export function step(state: GameState, intent: Intent): StepResult {
  if (state.hitStop > 0) {
    return {
      state: {
        ...state,
        hitStop: state.hitStop - 1,
        waiting: [...state.waiting, ...intent.pressed],
      },
      events: [],
    };
  }

  const tick = state.tick + 1;
  return {
    state: { tick, hitStop: 0, waiting: [], player: movePlayer(state.player, intent) },
    events: [...state.waiting, ...intent.pressed].map((action) => ({
      type: 'action',
      tick,
      action,
    })),
  };
}

/** Moves over endless flat ground. Task 1.1 replaces this with the character controller. */
function movePlayer(player: Player, intent: Intent): Player {
  const length = Math.hypot(intent.moveRight, intent.moveForward);
  if (length === 0) return { ...player, speed: 0 };

  // Half-pressed sticks walk slower, but diagonals are not faster.
  const speed = (intent.sprint ? SPRINT_SPEED : RUN_SPEED) * Math.min(length, 1);
  const yaw = intent.aimYaw - Math.atan2(intent.moveRight, intent.moveForward);
  const distance = speed / TICKS_PER_SECOND;
  return {
    x: player.x - Math.sin(yaw) * distance,
    y: player.y,
    z: player.z - Math.cos(yaw) * distance,
    yaw,
    speed,
  };
}
