import type { Intent } from './intent.ts';
import type { Physics, Walker } from './physics.ts';
import type { Point, Standing } from './shapes.ts';
import type { Player } from './state.ts';
import {
  GRAVITY,
  MAX_HEAL_CHARGES,
  MAX_HEALTH,
  MAX_MANA,
  RUN_SPEED,
  SAFE_MARGIN,
  SPRINT_SPEED,
  STEP_HEIGHT,
  STILL_SPEED,
  TICKS_PER_SECOND,
} from './tuning.ts';

/** Rested, and standing still. */
export function startPlayer(at: Standing): Player {
  return {
    ...standAt(at),
    doing: null,
    spell: 'ember',
    previousSpell: 'ember',
    waits: { cast: 0, roll: 0, sight: 0, mana: 0 },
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

type Body = Pick<
  Player,
  'x' | 'y' | 'z' | 'yaw' | 'feetY' | 'speed' | 'fallSpeed' | 'onGround' | 'safe'
>;

/** The part of a player that is somewhere, for one who appears at a place. */
export function standAt({ x, y, z, yaw }: Standing): Body {
  const safe = { x, y, z, yaw };
  return { ...safe, feetY: y, speed: 0, fallSpeed: 0, onGround: true, safe };
}

/** Walks, or falls. There is no gravity on the ground: the body follows the floor by itself. */
export function movePlayer(
  player: Player,
  intent: Pick<Intent, 'moveRight' | 'moveForward' | 'sprint' | 'aimYaw'>,
  physics: Physics,
  walker: Walker,
): Player {
  const wish = Math.hypot(intent.moveRight, intent.moveForward);
  // Half-pressed sticks walk slower, but diagonals are not faster.
  const wanted = (intent.sprint ? SPRINT_SPEED : RUN_SPEED) * Math.min(wish, 1);
  const yaw =
    wish === 0 ? player.yaw : intent.aimYaw - Math.atan2(intent.moveRight, intent.moveForward);
  const x = (-Math.sin(yaw) * wanted) / TICKS_PER_SECOND;
  const z = (-Math.cos(yaw) * wanted) / TICKS_PER_SECOND;

  const fallSpeed = player.onGround ? 0 : player.fallSpeed + GRAVITY / TICKS_PER_SECOND;
  const moved = player.onGround
    ? walker.walk(player, x, z)
    : walker.fall(player, x, z, fallSpeed / TICKS_PER_SECOND);

  const at = { x: moved.x, y: moved.y, z: moved.z, yaw };
  const covered = Math.hypot(at.x - player.x, at.z - player.z) * TICKS_PER_SECOND;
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
