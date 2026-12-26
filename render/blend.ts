import type { Lane, Point, Standing } from '../game/shapes.ts';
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

/**
 * How much time has passed in the game between two pictures. None in hit-stop, and then bodies and
 * effects stand still with the rest.
 */
export class WorldClock {
  /** The moment of the game that was drawn last, in ticks. */
  #tick = 0;

  /**
   * One state by itself is a made-up moment, for which `seconds`, the time of whoever plays the
   * game, have to do.
   */
  pass({ previous, current, blend }: Moment, seconds: number): number {
    const tick = mix(previous.tick, current.tick, blend);
    const passed = Math.max(0, tick - this.#tick) * TICK_SECONDS;
    this.#tick = tick;
    return previous === current ? seconds : passed;
  }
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

/**
 * The camera hangs on a line through a point beside the head. That point, the direction and the
 * distance are blended, and not the camera's own place: a quick turn of the mouse takes that place
 * several metres along an arc.
 */
export function blendCamera({ previous, current, blend }: Moment): Camera {
  const amount = isJump(previous.player, current.player) ? 1 : blend;
  const [from, to] = [previous.camera, current.camera];
  const yaw = blendYaw(from, to, amount);
  const pitch = mix(from.pitch, to.pitch, amount);
  const distance = mix(from.distance, to.distance, amount);
  const [start, end] = [along(from, from.distance), along(to, to.distance)];
  const pivot = {
    x: mix(start.x, end.x, amount),
    y: mix(start.y, end.y, amount),
    z: mix(start.z, end.z, amount),
  };
  return { ...to, ...along({ ...pivot, yaw, pitch }, -distance), yaw, pitch, distance };
}

/** The point so many metres ahead of a camera. */
function along({ x, y, z, yaw, pitch }: Omit<Camera, 'distance' | 'feetY'>, metres: number): Point {
  const level = Math.cos(pitch) * metres;
  return {
    x: x - Math.sin(yaw) * level,
    y: y + Math.sin(pitch) * metres,
    z: z - Math.cos(yaw) * level,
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
  /** The direction in which it hops when it dodges. */
  readonly dodgeYaw?: number;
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
    dodgeYaw: to.dodgeYaw,
  };
}

/**
 * What an attack covers. While the wind-up still follows the player it turns smoothly, but only on
 * flat floor: turned between two ticks, it would dip into the steps of a stair.
 */
export function blendLane(from: MonsterState, to: MonsterState, amount: number): Lane | null {
  if (!to.lane || !from.lane || from.phase !== to.phase) return to.lane;
  // The same shape as in the tick before does not have to be drawn anew.
  if (from.lane.yaw === to.lane.yaw) return to.lane;
  const { lane } = to;
  const { ground } = lane;
  const yaw = blendYaw(from.lane, lane, amount);
  if (!ground) return { ...lane, yaw };
  if (ground.some((piece) => piece.some(({ y }) => y !== ground[0]?.[0]?.y))) return lane;
  const [sin, cos] = [Math.sin(yaw - lane.yaw), Math.cos(yaw - lane.yaw)];
  const turned = ({ x, y, z }: Point): Point => {
    const [toX, toZ] = [x - lane.x, z - lane.z];
    return { x: lane.x + toX * cos + toZ * sin, y, z: lane.z + toZ * cos - toX * sin };
  };
  return { ...lane, yaw, ground: ground.map((piece) => piece.map(turned)) };
}
