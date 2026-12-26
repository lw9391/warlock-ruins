import { look, type Seen } from './camera.ts';
import type { Who } from './events.ts';
import type { Intent } from './intent.ts';
import { MONSTERS } from './monsters.ts';
import {
  angleBetween,
  along,
  directionTo,
  distance,
  forwards,
  howFar,
  turnTo,
  yawTo,
  type Point,
} from './shapes.ts';
import { SPELLS, type Cone, type Spell } from './spells.ts';
import type {
  Camera,
  GameState,
  MonsterState,
  Player,
  PlayerAction,
  Projectile,
  Pulse,
} from './state.ts';
import { waitFor } from './player.ts';
import type { Physics } from './physics.ts';
import { reactsTo, touch } from './touching.ts';
import {
  BEND,
  CAST_HEIGHT,
  MANA_WAIT_TICKS,
  MOST_ASIDE,
  SIGHT_REACH,
  SIGHT_TICKS,
  SIGHT_WAIT_TICKS,
  TICKS_PER_SECOND,
} from './tuning.ts';
import type { Turn } from './turn.ts';

/** Two rays that end so near to each other, in metres, have found the same spot of a wall. */
const SAME_PLACE = 0.05;
const NOWHERE: Point = { x: 0, y: 0, z: 0 };

/** Raises the staff for the chosen spell. It costs nothing until the spell leaves. */
export function cast(turn: Turn, state: GameState, { aimYaw }: Intent): GameState {
  const { player } = state;
  const { spell } = player;
  const { ticks, mana } = SPELLS[spell];
  if (player.mana < mana) {
    turn.tell({ type: 'spell-refused', why: 'mana' });
    return state;
  }
  turn.tell({ type: 'cast-started', spell });
  return {
    ...state,
    player: {
      ...player,
      doing: { kind: 'cast', tick: 1, length: ticks, yaw: aimYaw, spell },
      ...waitFor(player, { cast: ticks }),
    },
  };
}

/** Whether the spell has not left yet. In the tick in which it does, that comes after the presses. */
export const windsUp = (doing: PlayerAction | null): doing is PlayerAction & { spell: Spell } =>
  doing?.kind === 'cast' && doing.spell !== null && doing.tick <= SPELLS[doing.spell].windup + 1;

/** Until the spell leaves, the player goes on aiming. */
export function goOnCasting(turn: Turn, state: GameState, intent: Intent): GameState {
  const { player } = state;
  const { doing } = player;
  if (!windsUp(doing)) return state;
  const aimed = { ...doing, yaw: intent.aimYaw };
  const next = { ...state, player: { ...player, doing: aimed } };
  const { spell, tick } = doing;
  return tick > SPELLS[spell].windup ? release(turn, next, spell, intent) : next;
}

/**
 * The spell goes to what is under the reticle now. A cone touches every monster in it, but of the
 * things that stand still only the one under the reticle, so that a puzzle is never changed by
 * accident.
 */
function release(
  turn: Turn,
  state: GameState,
  spell: Spell,
  { aimYaw, aimPitch }: Intent,
): GameState {
  const { player } = state;
  const { mana, flight, cone } = SPELLS[spell];
  const { aim, camera } = look(turn.physics, player, aimYaw, aimPitch, state.camera.feetY);
  const { on, ...to } = aim;
  const from = handOf(player);
  turn.tell({ type: 'spell-cast', spell, from, to, cone });
  let next: GameState = {
    ...state,
    player: {
      ...player,
      mana: player.mana - mana,
      ...waitFor(player, { mana: MANA_WAIT_TICKS }),
    },
  };
  if (flight) {
    const direction = wayOf(from, to, camera);
    const isMonster = state.monsters.some(({ id }) => id === on);
    const bolt: Projectile = {
      ...from,
      id: turn.tick,
      spell,
      velocity: along(NOWHERE, direction, flight.speed),
      reach: flight.reach,
      // Whoever aims at a thing means that thing.
      bend: on === null || isMonster ? BEND.most : 0,
    };
    return { ...next, projectiles: [...next.projectiles, bolt] };
  }
  if (!cone) return next;

  const caught = state.monsters.filter((one) => isInCone(turn.physics, from, aimYaw, cone, one));
  for (const monster of caught) {
    next = land(turn, next, spell, middleOf(monster), monster.id, yawTo(from, monster));
  }
  const isMonster = state.monsters.some(({ id }) => id === on);
  if (isMonster || !isInReach(turn.physics, state, camera, aim)) return next;
  return land(turn, next, spell, to, on, aimYaw);
}

const handOf = ({ x, y, z }: Player): Point => ({ x, y: y + CAST_HEIGHT, z });

/** The way a bolt flies: to the reticle, unless that lies almost sideways. */
function wayOf(from: Point, to: Point, { yaw, pitch }: Camera): Point {
  const ahead = forwards(yaw, pitch);
  const straight = directionTo(from, to);
  return angleBetween(straight, ahead) > MOST_ASIDE ? ahead : straight;
}

function isInCone(
  physics: Physics,
  from: Point,
  aimYaw: number,
  { reach, angle }: Cone,
  monster: MonsterState,
): boolean {
  const { radius } = MONSTERS[monster.kind];
  const apart = distance(from, monster);
  const aside = Math.abs(turnTo(aimYaw, yawTo(from, monster)));
  return (
    monster.phase !== 'dead' &&
    apart - radius <= reach &&
    aside <= angle / 2 + Math.atan2(radius, apart) &&
    physics.isClear(from, middleOf(monster))
  );
}

/** Whether the spell that is being cast, or else the chosen one, touches what is under the reticle. */
export function isInReach(
  physics: Physics,
  { player, monsters }: Pick<GameState, 'player' | 'monsters'>,
  camera: Camera,
  { on, ...to }: Seen,
): boolean {
  const { doing } = player;
  const { flight, cone } = SPELLS[windsUp(doing) ? doing.spell : player.spell];
  const from = handOf(player);
  if (cone) {
    const monster = monsters.find(({ id }) => id === on);
    if (monster) return isInCone(physics, from, camera.yaw, cone, monster);
    return howFar(from, to) <= cone.reach;
  }
  if (!flight) return false;
  const hit = physics.castRay(from, wayOf(from, to, camera), flight.reach);
  // Stone has no name, so there the place has to be the right one.
  return hit !== null && hit.id === on && (on !== null || howFar(hit, to) < SAME_PLACE);
}

/** Everything that flies goes on for a tick. */
export function fly(turn: Turn, state: GameState): GameState {
  let next: GameState = { ...state, projectiles: [] };
  for (const before of state.projectiles) {
    const bolt = bend(turn, next, before);
    const speed = Math.hypot(bolt.velocity.x, bolt.velocity.y, bolt.velocity.z);
    const direction = along(NOWHERE, bolt.velocity, 1 / speed);
    const way = Math.min(speed / TICKS_PER_SECOND, bolt.reach);
    const hit = turn.physics.castRay(bolt, direction, way);
    if (hit) {
      const { x, y, z, id } = hit;
      next = land(turn, next, bolt.spell, { x, y, z }, id, yawTo(NOWHERE, bolt.velocity));
    } else if (bolt.reach > way) {
      const moved = { ...bolt, ...along(bolt, direction, way), reach: bolt.reach - way };
      next = { ...next, projectiles: [...next.projectiles, moved] };
    }
  }
  return next;
}

/** Turns a projectile a little towards the monster that it nearly flies at, if there is one. */
function bend(turn: Turn, { monsters }: GameState, bolt: Projectile): Projectile {
  const { x, y, z } = bolt.velocity;
  const speed = Math.hypot(x, y, z);
  const flies = along(NOWHERE, bolt.velocity, 1 / speed);
  let best: { readonly to: Point; readonly angle: number } | null = null;
  for (const monster of monsters) {
    if (monster.phase === 'dead') continue;
    const middle = middleOf(monster);
    const to = directionTo(bolt, middle);
    const angle = angleBetween(flies, to);
    if (angle > bolt.bend || (best && angle >= best.angle)) continue;
    if (howFar(bolt, middle) > bolt.reach || !turn.physics.isClear(bolt, middle)) continue;
    best = { to, angle };
  }
  if (!best || best.angle === 0) return bolt;
  const angle = Math.min(best.angle, BEND.perTick);
  // Towards it along the shortest arc.
  const [a, b] = [Math.sin(best.angle - angle), Math.sin(angle)];
  const arc = Math.sin(best.angle);
  const velocity = {
    x: ((flies.x * a + best.to.x * b) / arc) * speed,
    y: ((flies.y * a + best.to.y * b) / arc) * speed,
    z: ((flies.z * a + best.to.z * b) / arc) * speed,
  };
  return { ...bolt, velocity, bend: bolt.bend - angle };
}

/** A spell reaches something: a thing with a name, or plain stone. */
function land(
  turn: Turn,
  state: GameState,
  spell: Spell,
  at: Point,
  on: Who | null,
  yaw: number,
): GameState {
  const { element, damage } = SPELLS[spell];
  const reacted = on !== null && reactsTo(turn, state, on, element);
  turn.tell({ type: 'spell-landed', spell, at, on, reacted });
  return on === null ? state : touch(turn, state, on, { element, damage, yaw, spell, at });
}

const middleOf = ({ kind, x, y, z }: MonsterState): Point => ({
  x,
  y: y + MONSTERS[kind].height / 2,
  z,
});

/** Spirit Sight: a ring that grows round the place where it began. */
export function pulse(turn: Turn, state: GameState, { aimYaw }: Intent): GameState {
  const { player } = state;
  const { x, y, z } = player;
  const at = { x, y, z };
  turn.tell({ type: 'sight-pulse', at, reach: SIGHT_REACH });
  return {
    ...state,
    pulse: { ...at, tick: 1, length: SIGHT_TICKS, reach: SIGHT_REACH },
    player: {
      ...player,
      doing: { kind: 'sight', tick: 1, length: SIGHT_TICKS, yaw: aimYaw, spell: null },
      ...waitFor(player, { sight: SIGHT_WAIT_TICKS }),
    },
  };
}

export function grow(pulse: Pulse | null): Pulse | null {
  return pulse && pulse.tick < pulse.length ? { ...pulse, tick: pulse.tick + 1 } : null;
}

/** Touches what the ring of Spirit Sight passes in this tick. */
export function reveal(turn: Turn, state: GameState): GameState {
  const { pulse } = state;
  if (!pulse) return state;
  const ring = (tick: number): number => (pulse.reach * tick) / pulse.length;
  const [inner, outer] = [pulse.tick === 1 ? -1 : ring(pulse.tick - 1), ring(pulse.tick)];
  let next = state;
  for (const { id, x, y, z } of [...state.objects, ...state.monsters, ...turn.level.traps]) {
    const at = { x, y, z };
    const apart = howFar(pulse, at);
    if (apart <= inner || apart > outer) continue;
    next = touch(turn, next, id, {
      element: 'reveal',
      damage: 0,
      yaw: yawTo(pulse, at),
      at,
      spell: null,
    });
  }
  return next;
}
