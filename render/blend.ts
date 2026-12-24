import type { Point, Standing } from '../game/shapes.ts';
import type { Camera, GameState, MonsterState, Player } from '../game/state.ts';

/** Seconds in a tick of the rules. `render/` may not load their number; a test compares the two. */
export const TICK_SECONDS = 1 / 60;

/** Nothing moves this far in one tick, in metres. It was put there: after a fall, at the shrine. */
const JUMP = 1;

/** The two states that a picture lies between, and how far it is from the first to the second. */
export interface Moment {
  readonly previous: GameState;
  readonly current: GameState;
  /** From 0 to 1. */
  readonly blend: number;
}

const mix = (a: number, b: number, amount: number): number => a + (b - a) * amount;

/** Whether something did not move from one place to the other but was put there. */
export function isJump(from: Point, to: Point): boolean {
  return Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z) > JUMP;
}

export function blendPoint(from: Point, to: Point, amount: number): Point {
  if (isJump(from, to)) amount = 1;
  return {
    x: mix(from.x, to.x, amount),
    y: mix(from.y, to.y, amount),
    z: mix(from.z, to.z, amount),
  };
}

/** Turns the short way round. */
function blendYaw(from: Standing, to: Standing, amount: number): number {
  const turn = Math.atan2(Math.sin(to.yaw - from.yaw), Math.cos(to.yaw - from.yaw));
  return from.yaw + turn * amount;
}

/** The player as drawn: somewhere between the last two ticks. `amount` goes from 0 to 1. */
export function blendPlayer(from: Player, to: Player, amount: number): Player {
  const feet = blendPoint({ ...from, y: from.feetY }, { ...to, y: to.feetY }, amount);
  return { ...to, ...blendPoint(from, to, amount), feetY: feet.y, yaw: blendYaw(from, to, amount) };
}

export function blendCamera(from: Camera, to: Camera, amount: number): Camera {
  return {
    ...blendPoint(from, to, amount),
    yaw: blendYaw(from, to, amount),
    pitch: mix(from.pitch, to.pitch, amount),
    distance: mix(from.distance, to.distance, amount),
  };
}

/** What a monster's body needs to know to be drawn. */
export interface ShownMonster extends Standing {
  readonly phase: MonsterState['phase'];
  /** Seconds since the phase began. */
  readonly seconds: number;
  /** Seconds that the phase lasts, or 0 when it lasts until something happens. */
  readonly length: number;
  readonly speed: number;
}

export function blendMonster(from: MonsterState, to: MonsterState, amount: number): ShownMonster {
  // In hit-stop both ticks are the same, and the body stands still with the rest of the world.
  const goesOn = from.phase === to.phase && from.tick <= to.tick;
  return {
    ...blendPoint(from, to, amount),
    yaw: blendYaw(from, to, amount),
    phase: to.phase,
    seconds: mix(goesOn ? from.tick : 0, to.tick, amount) * TICK_SECONDS,
    length: to.length * TICK_SECONDS,
    speed: to.speed,
  };
}
