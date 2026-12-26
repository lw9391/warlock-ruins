import type { Intent } from './intent.ts';
import { MONSTERS } from './monsters.ts';
import type { Physics } from './physics.ts';
import { along, distance, forwards, yawTo, type Point, type Standing } from './shapes.ts';
import type { MonsterState, Player, Waits } from './state.ts';
import {
  CAST_SPEED,
  GRAVITY,
  HEAL_SPEED,
  MAX_HEAL_CHARGES,
  MAX_HEALTH,
  MAX_MANA,
  PLAYER_HEIGHT,
  PLAYER_RADIUS,
  PUSH_OUT_SPEED,
  ROLL_SPEED,
  RUN_SPEED,
  SAFE_MARGIN,
  SPRINT_SPEED,
  STEP_HEIGHT,
  STILL_SPEED,
  TICKS_PER_SECOND,
} from './tuning.ts';
import type { Turn } from './turn.ts';
import type { Moved } from './walker.ts';

/** Lengths that only come from rounding, in metres. */
const NOTHING = 1e-9;

/** Rested, and standing still. */
export function startPlayer(at: Standing): Player {
  return {
    ...standAt(at),
    doing: null,
    spell: 'ember',
    previousSpell: 'ember',
    waits: { cast: 0, roll: 0, sight: 0, mana: 0 },
    waitLengths: { cast: 0, roll: 0, sight: 0, mana: 0 },
    health: MAX_HEALTH,
    maxHealth: MAX_HEALTH,
    mana: MAX_MANA,
    maxMana: MAX_MANA,
    healCharges: MAX_HEAL_CHARGES,
    maxHealCharges: MAX_HEAL_CHARGES,
    rollInvulnerable: false,
    hitInvulnerableTicks: 0,
  };
}

/** Begins some of the waits. */
export const waitFor = (
  { waits, waitLengths }: Player,
  begun: Partial<Waits>,
): Pick<Player, 'waits' | 'waitLengths'> => ({
  waits: { ...waits, ...begun },
  waitLengths: { ...waitLengths, ...begun },
});

type Body = Pick<
  Player,
  'x' | 'y' | 'z' | 'yaw' | 'feetY' | 'speed' | 'fallSpeed' | 'onGround' | 'safe'
>;

/** The part of a player that is somewhere, for one who appears at a place. */
export function standAt({ x, y, z, yaw }: Standing): Body {
  const safe = { x, y, z, yaw };
  return { ...safe, feetY: y, speed: 0, fallSpeed: 0, onGround: true, safe };
}

/** Walks, rolls or falls. There is no gravity on the ground: the body follows the floor by itself. */
export function movePlayer(
  { physics, level, walkers }: Turn,
  player: Player,
  intent: Intent,
  monsters: readonly MonsterState[],
): Player {
  const walker = walkers.player;
  const { x, z, yaw } = wish(player, intent);
  const fallSpeed = player.onGround ? 0 : player.fallSpeed + GRAVITY / TICKS_PER_SECOND;
  const go = (from: Point, dx: number, dz: number): Moved =>
    player.onGround
      ? walker.walk(from, dx, dz)
      : walker.fall(from, dx, dz, fallSpeed / TICKS_PER_SECOND);

  const [dx, dz] = [x / TICKS_PER_SECOND, z / TICKS_PER_SECOND];
  const isPit = (at: Point): boolean => physics.isPit(at, level.fallBelow);
  let moved = go(player, dx, dz);
  const rolls = player.doing?.kind === 'roll';
  if (rolls) {
    // A roll never leads into a pit. It goes on along the edge instead, or stops there.
    const ahead = forwards(player.doing.yaw);
    const leadsOut = (to: Moved): boolean =>
      isPit(to) &&
      isPit(along(to, ahead, PLAYER_RADIUS)) &&
      (!to.onGround || walker.overhang(to) > walker.overhang(player) + NOTHING);
    const ways = [moved, go(player, dx, 0), go(player, 0, dz)].filter((to) => !leadsOut(to));
    const [first = go(player, 0, 0), ...others] = ways;
    moved = others.reduce(
      (best, to) => (distance(player, to) > distance(player, best) + NOTHING ? to : best),
      first,
    );
  }
  // It passes through monsters, but nobody else does.
  const out = rolls || !moved.onGround ? null : wayOut(moved, monsters);
  if (out) {
    const pushed = walker.walk(moved, out.x, out.z);
    if (!isPit(pushed)) moved = pushed;
  }

  const at = { x: moved.x, y: moved.y, z: moved.z, yaw };
  const covered = distance(at, player) * TICKS_PER_SECOND;
  return {
    ...player,
    ...at,
    feetY: moved.onGround ? (floorUnder(at, physics)?.y ?? at.y) : at.y,
    speed: covered < STILL_SPEED ? 0 : covered,
    fallSpeed: moved.onGround ? 0 : fallSpeed,
    onGround: moved.onGround,
    safe: moved.onGround && isSafe(at, physics) ? at : player.safe,
  };
}

/** Where the player wants to go, in metres per second, and the way the body faces meanwhile. */
function wish(
  player: Player,
  intent: Intent,
): { readonly x: number; readonly z: number; readonly yaw: number } {
  const { doing, yaw } = player;
  const run = (speed: number, way: number, facing: number) => {
    const { x, z } = forwards(way);
    return { x: x * speed, z: z * speed, yaw: facing };
  };
  if (doing?.kind === 'die' || doing?.kind === 'return') return run(0, yaw, yaw);
  if (doing?.kind === 'roll') {
    const done = (doing.tick - 1) / (doing.length - 1);
    return run(ROLL_SPEED.first + (ROLL_SPEED.last - ROLL_SPEED.first) * done, doing.yaw, yaw);
  }
  const casts = doing?.kind === 'cast';
  const slowed = casts ? CAST_SPEED : doing?.kind === 'heal' ? HEAL_SPEED : null;
  const fastest = slowed ?? (intent.sprint ? SPRINT_SPEED : RUN_SPEED);
  const way = wishedWay(intent);
  // Half-pressed sticks walk slower, but diagonals are not faster.
  const speed = fastest * Math.min(Math.hypot(intent.moveRight, intent.moveForward), 1);
  return run(speed, way ?? yaw, casts ? doing.yaw : (way ?? yaw));
}

/** The way the player wants to go, or null for standing still. */
export function wishedWay({ moveRight, moveForward, aimYaw }: Intent): number | null {
  if (moveRight === 0 && moveForward === 0) return null;
  return aimYaw - Math.atan2(moveRight, moveForward);
}

/** The next bit of the way out of the monsters that a body stands in, or null when it is free. */
function wayOut(
  at: Point,
  monsters: readonly MonsterState[],
): { readonly x: number; readonly z: number } | null {
  let [x, z] = [0, 0];
  for (const monster of monsters) {
    const { radius, height } = MONSTERS[monster.kind];
    const apart = distance(at, monster);
    const deep = PLAYER_RADIUS + radius - apart;
    // One that pounces reaches the player instead of pushing them along.
    if (monster.phase === 'dead' || monster.phase === 'strike' || deep <= 0) continue;
    if (at.y > monster.y + height || monster.y > at.y + PLAYER_HEIGHT) continue;
    const step = Math.min(deep, PUSH_OUT_SPEED / TICKS_PER_SECOND);
    // Exactly in the middle there is no way that leads out: take the monster's left side.
    const way = apart > 0 ? forwards(yawTo(monster, at)) : forwards(monster.yaw + Math.PI / 2);
    x += way.x * step;
    z += way.z * step;
  }
  return x === 0 && z === 0 ? null : { x, z };
}

/** The floor under a point, when it is within one step of the feet. */
function floorUnder(feet: Point, physics: Physics): ReturnType<Physics['floorUnder']> {
  return physics.floorUnder({ ...feet, y: feet.y + STEP_HEIGHT }, STEP_HEIGHT * 2);
}

/** DESIGN, section 2: only permanent floor without traps, and not at the very edge of it. */
function isSafe(feet: Point, physics: Physics): boolean {
  return [
    [0, 0],
    [SAFE_MARGIN, 0],
    [-SAFE_MARGIN, 0],
    [0, SAFE_MARGIN],
    [0, -SAFE_MARGIN],
  ].every(
    ([x = 0, z = 0]) => floorUnder({ x: feet.x + x, y: feet.y, z: feet.z + z }, physics)?.safe,
  );
}
