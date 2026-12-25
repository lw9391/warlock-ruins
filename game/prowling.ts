import type { Who } from './events.ts';
import { isOnGround } from './ground.ts';
import { strikePlayer } from './hurt.ts';
import type { Level } from './level.ts';
import { MONSTERS, startMonster } from './monsters.ts';
import type { MonsterReaction, Touch } from './reactions.ts';
import {
  along,
  alongLane,
  distance,
  forwards,
  inArea,
  outside,
  turnTo,
  yawTo,
  type Area,
  type Lane,
  type Point,
} from './shapes.ts';
import type { Spell } from './spells.ts';
import type { GameState, MonsterPhase, MonsterState, Player } from './state.ts';
import {
  CAST_HEIGHT,
  GRAVITY,
  HIT_STOP,
  MOST_ATTACKERS,
  PLAYER_HEIGHT,
  REGION_MARGIN,
  SHOVE_TICKS,
  STEERING,
  STEP_HEIGHT,
  TICKS_PER_SECOND,
} from './tuning.ts';
import type { Turn } from './turn.ts';

/** What one row does to a monster. */
export function touchMonster(
  turn: Turn,
  state: GameState,
  on: Who,
  row: MonsterReaction,
  { damage, spell, yaw, at }: Touch,
): GameState {
  if (row.do === 'hurt') {
    return hurtMonster(turn, state, on, { by: 'player', damage, spell, at });
  }
  return {
    ...state,
    monsters: state.monsters.map((monster) => {
      if (monster.id !== on || monster.phase === 'dead') return monster;
      const tell = (): void => {
        turn.tell({ type: 'reacted', who: on, did: row.do, at });
      };
      switch (row.do) {
        case 'stagger':
          tell();
          return enter(turn, monster, 'stagger');
        case 'shove':
          tell();
          return { ...monster, shove: { yaw, metres: row.metres, tick: 1, length: SHOVE_TICKS } };
        case 'slow':
          tell();
          return { ...monster, slowTicks: row.ticks, pace: row.factor };
      }
    }),
  };
}

export function hurtMonster(
  turn: Turn,
  state: GameState,
  who: Who,
  hit: {
    readonly by: Who;
    readonly damage: number;
    readonly spell: Spell | null;
    readonly at: Point;
  },
): GameState {
  const monster = state.monsters.find(({ id }) => id === who);
  if (!monster || monster.phase === 'dead') return state;
  turn.tell({ type: 'hit', who, ...hit });
  const health = Math.max(0, monster.health - hit.damage);
  const hurt = hit.by === 'player' ? angered(turn, { ...monster, health }) : { ...monster, health };
  const after = health === 0 ? enter(turn, hurt, 'dead') : hurt;
  return {
    ...state,
    hitStop: Math.max(state.hitStop, HIT_STOP.monster),
    monsters: state.monsters.map((one) => (one.id === who ? after : one)),
  };
}

/** Whoever is hurt wastes no time with looking or circling. */
function angered(turn: Turn, monster: MonsterState): MonsterState {
  const angry = { ...monster, angryTicks: MONSTERS[monster.kind].anger.ticks, circleTicks: 0 };
  return monster.phase === 'notice' ? enter(turn, angry, 'approach') : angry;
}

function enter(turn: Turn, monster: MonsterState, phase: MonsterPhase): MonsterState {
  turn.tell({ type: 'monster-phase', who: monster.id, phase });
  const length = MONSTERS[monster.kind].lasts[phase] ?? 0;
  return {
    ...monster,
    phase,
    tick: 1,
    length,
    // Only what walks on keeps its speed.
    speed: phase === 'approach' || phase === 'idle' ? monster.speed : 0,
    lane: phase === 'strike' ? monster.lane : null,
    // After these it circles for a while, unless it is hurt before that.
    circleTicks:
      phase === 'notice' || phase === 'recover'
        ? circleTicksOf(turn, monster)
        : monster.circleTicks,
    met: [],
  };
}

/** What a phase that is over leads to. The others last until something happens. */
const AFTER: Readonly<Partial<Record<MonsterPhase, MonsterPhase>>> = {
  notice: 'approach',
  windup: 'strike',
  strike: 'recover',
  recover: 'approach',
  stagger: 'approach',
};

/** Time passes: slowness wears off, and a phase goes on or is over. */
export function passMonsters(turn: Turn, state: GameState): GameState {
  const monsters = state.monsters.map((before) => {
    const { id, x, y, z } = before;
    if (before.slowTicks === 1) {
      turn.tell({ type: 'wore-off', who: id, did: 'slow', at: { x, y, z } });
    }
    const slowTicks = Math.max(0, before.slowTicks - 1);
    const { shove, angryTicks } = before;
    const monster = {
      ...before,
      slowTicks,
      angryTicks: Math.max(0, angryTicks - 1),
      pace: slowTicks > 0 ? before.pace : 1,
      shove: shove && shove.tick < shove.length ? { ...shove, tick: shove.tick + 1 } : null,
    };
    const { phase, tick, length, pace } = monster;
    if (length === 0 || tick < length)
      return { ...monster, tick: Math.min(length || Infinity, tick + pace) };
    // The dead stay where they are.
    const after = AFTER[phase];
    if (!after) return monster;
    const next = enter(turn, monster, after);
    if (after === 'approach') return { ...next, side: sideOf(next, state.player) };
    return next;
  });
  return { ...state, monsters };
}

/** The way round that needs the least turning. */
const sideOf = (monster: MonsterState, player: Player): 1 | -1 =>
  turnTo(yawTo(monster, player), monster.yaw) < 0 ? -1 : 1;

function circleTicksOf({ tick }: Turn, { kind }: MonsterState): number {
  const { least, most } = MONSTERS[kind].circle;
  return least + Math.floor(scatter(tick) * (most - least));
}

/** From 0 to 1, different in every tick but always the same in the same one. */
const scatter = (tick: number): number => (Math.imul(tick, 0x9e3779b1) >>> 0) / 2 ** 32;

export function moveMonsters(turn: Turn, state: GameState): GameState {
  let next = state;
  for (const { id } of state.monsters) {
    const monster = next.monsters.find((one) => one.id === id);
    if (!monster) continue;
    const acts = monster.onGround ? move(turn, next, monster) : fallOn(turn, monster);
    const moved = backHome(turn, breakOff(turn, settle(turn, pushOn(turn, acts))));
    next = { ...next, monsters: next.monsters.map((one) => (one.id === id ? moved : one)) };
    if (moved.phase === 'strike') next = strike(turn, next, monster, moved);
  }
  return next;
}

/** Whoever has no ground under them any more, because ice has melted, is at home again. */
function backHome(turn: Turn, monster: MonsterState): MonsterState {
  const { level, physics, tell } = turn;
  const spawn = level.monsters.find(({ id }) => id === monster.id);
  if (!spawn || monster.phase === 'dead' || !physics.isPit(monster, level.fallBelow)) {
    return monster;
  }
  tell({ type: 'monster-phase', who: monster.id, phase: 'idle' });
  return startMonster(spawn);
}

/** On in the direction in which it went over the edge. It decides nothing in the air. */
function fallOn(turn: Turn, monster: MonsterState): MonsterState {
  const fallSpeed = monster.fallSpeed + GRAVITY / TICKS_PER_SECOND;
  const way = monster.speed / TICKS_PER_SECOND;
  const moved = drift(turn, monster, monster.yaw, way, fallSpeed / TICKS_PER_SECOND);
  const speed = distance(moved, monster) * TICKS_PER_SECOND;
  return { ...moved, speed, fallSpeed: moved.onGround ? 0 : fallSpeed };
}

/** Some way through the air and `down`, but straight down where it must not land. */
function drift(
  turn: Turn,
  monster: MonsterState,
  yaw: number,
  way: number,
  down: number,
): MonsterState {
  const { x, z } = forwards(yaw);
  const walker = turn.walkers[monster.kind];
  const on = walker.fall(monster, x * way, z * way, down);
  const to = isGround(turn, monster, on) ? on : walker.fall(monster, 0, 0, down);
  return { ...monster, x: to.x, y: to.y, z: to.z, onGround: to.onGround };
}

/** Whoever has lost the floor begins to fall, the dead too. They stay at the bottom of a pit. */
function settle({ level, walkers }: Turn, monster: MonsterState): MonsterState {
  if (!monster.onGround || monster.y <= level.fallBelow) return monster;
  const { y, onGround } = walkers[monster.kind].walk(monster, 0, 0);
  return onGround ? { ...monster, y } : { ...monster, onGround };
}

/** Nobody attacks in the air. */
function breakOff(turn: Turn, monster: MonsterState): MonsterState {
  const attacks = monster.phase === 'windup' || monster.phase === 'strike';
  return attacks && !monster.onGround ? enter(turn, monster, 'recover') : monster;
}

function move(turn: Turn, state: GameState, before: MonsterState): MonsterState {
  const { player } = state;
  const monster = before.angryTicks > 0 && sees(turn, before, player) ? remind(before) : before;
  switch (monster.phase) {
    case 'idle':
      if (monster.angryTicks > 0 && isInRange(turn, monster, player)) {
        return prowl(turn, state, enter(turn, monster, 'approach'));
      }
      return notices(turn, monster, player)
        ? head(turn, enter(turn, monster, 'notice'), yawTo(monster, player), 0)
        : goHome(turn, state, monster);
    case 'notice':
      return head(turn, monster, yawTo(monster, player), 0);
    case 'approach':
      return isInRange(turn, monster, player)
        ? prowl(turn, state, monster)
        : goHome(turn, state, enter(turn, monster, 'idle'));
    case 'windup':
      return windUp(turn, monster, player);
    case 'strike':
      return pounce(turn, monster);
    case 'stagger':
    case 'recover':
    case 'dead':
      return monster;
  }
}

const remind = (monster: MonsterState): MonsterState => ({
  ...monster,
  angryTicks: MONSTERS[monster.kind].anger.ticks,
});

/** Whether it goes for the player there. */
function isInRange({ level }: Turn, monster: MonsterState, player: Player): boolean {
  const region = regionOf(level, monster);
  if (!region || player.doing?.kind === 'die') return false;
  return outside(player, region) <= rangeOf(monster);
}

/** How far it goes out of its region. */
const rangeOf = ({ kind, angryTicks }: MonsterState): number =>
  angryTicks > 0 ? MONSTERS[kind].anger.leash : REGION_MARGIN;

/** Whether it becomes aware of a player who has done nothing to it. */
function notices(turn: Turn, monster: MonsterState, player: Player): boolean {
  const region = regionOf(turn.level, monster);
  if (!region || player.doing?.kind === 'die' || !inArea(player, region)) return false;
  return distance(monster, player) <= MONSTERS[monster.kind].notices && sees(turn, monster, player);
}

const sees = ({ physics }: Turn, monster: MonsterState, player: Player): boolean =>
  physics.isClear(raised(monster, MONSTERS[monster.kind].height), raised(player, CAST_HEIGHT));

const raised = ({ x, y, z }: Point, by: number): Point => ({ x, y: y + by, z });

const regionOf = ({ monsters }: Level, { id }: MonsterState): Area | undefined =>
  monsters.find((spawn) => spawn.id === id)?.region;

/** Back at home it is healthy again. */
function goHome(turn: Turn, state: GameState, monster: MonsterState): MonsterState {
  const spawn = turn.level.monsters.find(({ id }) => id === monster.id);
  if (!spawn) return monster;
  if (distance(monster, spawn) < STEERING.arrived) {
    const rested = { ...monster, health: monster.maxHealth, angryTicks: 0 };
    return head(turn, rested, spawn.yaw, 0);
  }
  return steer(turn, state, monster, yawTo(monster, spawn), MONSTERS[monster.kind].walking);
}

/** Runs at the player, circles around them for a while, and turns in to attack. */
function prowl(turn: Turn, state: GameState, monster: MonsterState): MonsterState {
  const { player, monsters } = state;
  const { speed, circling, circle, attack } = MONSTERS[monster.kind];
  const far = distance(monster, player);
  const there = yawTo(monster, player);
  if (far > circle.chases) return steer(turn, state, monster, there, speed);

  const attackers = monsters.filter(({ phase }) => phase === 'windup' || phase === 'strike');
  // With something in the way it goes on round until the way is free.
  if (
    monster.circleTicks === 0 &&
    attackers.length < MOST_ATTACKERS &&
    isFreeFor(turn, monster, player)
  ) {
    if (far > attack.distance) return steer(turn, state, monster, there, speed);
    const faces = head(turn, monster, there, 0);
    if (faces.speed > 0 || Math.abs(turnTo(faces.yaw, there)) > attack.facing) {
      return faces;
    }
    return { ...enter(turn, faces, 'windup'), lane: laneFor(turn, faces, there) };
  }

  // Straight round at the right distance, and leaning in or out at any other.
  const most = STEERING.lean;
  const lean = Math.max(-most, Math.min(most, (far - circle.radius) / (circle.radius / 2)));
  const round = (side: 1 | -1): number => there + side * (Math.PI / 2 - lean);
  const other = monster.side === 1 ? -1 : 1;
  const isBlocked = !isFree(turn, state, monster, round(monster.side));
  const side = isBlocked && isFree(turn, state, monster, round(other)) ? other : monster.side;
  const circleTicks = Math.max(0, monster.circleTicks - monster.pace);
  return steer(turn, state, { ...monster, side, circleTicks }, round(side), circling);
}

/** Goes somewhere, around whatever is in the way. */
function steer(
  turn: Turn,
  state: GameState,
  monster: MonsterState,
  yaw: number,
  speed: number,
): MonsterState {
  const detour = STEERING.detours.find((by) =>
    isFree(turn, state, monster, yaw + by * monster.side),
  );
  if (detour === undefined) return head(turn, monster, yaw, 0);
  return head(turn, monster, yaw + detour * monster.side, speed);
}

/** Whether it could go on this way for a moment. */
function isFree(turn: Turn, state: GameState, monster: MonsterState, yaw: number): boolean {
  const { radius } = MONSTERS[monster.kind];
  const ahead = forwards(yaw);
  const way = radius + monster.speed * STEERING.seconds;
  const from = raised(monster, STEP_HEIGHT + radius);
  if (turn.physics.castBall(from, ahead, radius * STEERING.body, way) < way) return false;
  // The very first step counts as well, or it would stand in front of it for ever.
  const rest = MONSTERS[monster.kind].acceleration / TICKS_PER_SECOND ** 2;
  for (const by of [rest, STEERING.step]) {
    const next = turn.walkers[monster.kind].walk(monster, ahead.x * by, ahead.z * by);
    if (distance(monster, next) < by * STEERING.moves) return false;
    if (!isGround(turn, monster, next)) return false;
    if (!next.onGround && !isDrop(turn, monster, next)) return false;
  }
  const there = along(monster, ahead, way);
  const crowded = state.monsters.some(
    (one) =>
      one.id !== monster.id &&
      one.phase !== 'dead' &&
      distance(one, there) < radius + MONSTERS[one.kind].radius,
  );
  return !crowded && isGround(turn, monster, there) && isDrop(turn, monster, there);
}

/** Whether there is floor under that place, not too far below to jump down. */
function isDrop({ physics }: Turn, { kind }: MonsterState, at: Point): boolean {
  return physics.floorUnder(raised(at, STEP_HEIGHT), STEP_HEIGHT + MONSTERS[kind].drops) !== null;
}

/** Turns towards a direction and moves the way it faces, both only as fast as a body can. */
function head(turn: Turn, monster: MonsterState, yaw: number, wanted: number): MonsterState {
  const { turning, acceleration, braking } = MONSTERS[monster.kind];
  const { pace } = monster;
  const left = turnTo(monster.yaw, yaw);
  const most = (turning * pace) / TICKS_PER_SECOND;
  const turned = monster.yaw + Math.max(-most, Math.min(most, left));
  // Slower round a sharp corner.
  const goal = wanted * pace * Math.max(STEERING.slowest, Math.cos(left));
  const speed =
    monster.speed < goal
      ? Math.min(goal, monster.speed + acceleration / TICKS_PER_SECOND)
      : Math.max(goal, monster.speed - braking / TICKS_PER_SECOND);
  if (speed === 0) return { ...monster, yaw: turned, speed };
  return go(turn, { ...monster, yaw: turned }, turned, speed / TICKS_PER_SECOND);
}

/** As much of an attack's strip as there is ground for, without walls, pits or strangers' ground. */
function laneFor(turn: Turn, monster: MonsterState, yaw: number): Lane {
  const { lane, radius } = MONSTERS[monster.kind];
  const { x, y, z } = monster;
  const length = wayFor(turn, monster, yaw, lane.length - radius) + radius;
  const strip = { x, y, z, yaw, width: lane.width, length };
  return { ...strip, ground: turn.physics.groundOf(strip) };
}

/**
 * Whether nothing keeps an attack from the player, who is so far away. From where it would attack,
 * they have to stand on the floor that it covers, too.
 */
function isFreeFor(turn: Turn, monster: MonsterState, player: Player): boolean {
  const { lane, radius, attack } = MONSTERS[monster.kind];
  const [far, yaw] = [distance(monster, player), yawTo(monster, player)];
  const needed = Math.min(far, lane.length) - radius;
  if (needed > 0 && wayFor(turn, monster, yaw, needed) < needed) return false;
  return far > attack.distance || isOnGround(laneFor(turn, monster, yaw), player);
}

/** How far it could go straight on, at most `most` metres. */
function wayFor(turn: Turn, monster: MonsterState, yaw: number, most: number): number {
  const ahead = forwards(yaw);
  let [at, covered]: [Point, number] = [monster, 0];
  while (covered < most) {
    const by = Math.min(STEERING.step, most - covered);
    const moved = turn.walkers[monster.kind].walk(at, ahead.x * by, ahead.z * by);
    // Where it would slide along something, the way is not straight any more.
    if (distance(at, moved) < by * STEERING.straight) break;
    if (!moved.onGround || !isGround(turn, monster, moved)) break;
    at = moved;
    covered += by;
  }
  return covered;
}

/** The strip turns after the player, but only at first and only so fast. */
function windUp(turn: Turn, monster: MonsterState, player: Player): MonsterState {
  const { lane, tick, kind, pace } = monster;
  if (!lane) return monster;
  const { follows } = MONSTERS[kind].lane;
  if (tick > follows.ticks) return head(turn, monster, lane.yaw, 0);
  const most = (follows.turning * pace) / TICKS_PER_SECOND;
  const left = turnTo(lane.yaw, yawTo(monster, player));
  const yaw = lane.yaw + Math.max(-most, Math.min(most, left));
  return head(turn, { ...monster, lane: laneFor(turn, monster, yaw) }, yaw, 0);
}

/** Along the strip, with its nose at the end of it when the strike is over. */
function pounce(turn: Turn, monster: MonsterState): MonsterState {
  const { lane, tick, length, kind } = monster;
  if (!lane) return monster;
  const { radius, lane: row } = MONSTERS[kind];
  const done = tick / length;
  const covered = row.first * done + ((row.last - row.first) * done * done) / 2;
  const ahead = forwards(lane.yaw);
  const goal = along(lane, ahead, (lane.length - radius) * covered);
  const yaw = monster.yaw + turnTo(monster.yaw, lane.yaw);
  return go(turn, { ...monster, yaw }, yawTo(monster, goal), distance(monster, goal));
}

/** Reaches the player where its body is in this tick, but only inside the strip. */
function strike(
  turn: Turn,
  state: GameState,
  before: MonsterState,
  { id, kind, lane, met, x, y, z }: MonsterState,
): GameState {
  const { player } = state;
  const { radius, height, damage } = MONSTERS[kind];
  const at = lane && alongLane(lane, player);
  if (!lane || at === null || met.includes('player') || !isOnGround(lane, player)) return state;
  const [tail, nose] = [distance(lane, before) - radius, distance(lane, { x, y, z }) + radius];
  if (at < tail || at > nose) return state;
  if (player.y >= y + height || y >= player.y + PLAYER_HEIGHT) return state;
  const after = strikePlayer(turn, state, { by: id, damage });
  if (!after.done) return after.state;
  const monsters = after.state.monsters.map((one) =>
    one.id === id ? { ...one, met: [...met, 'player'] } : one,
  );
  return { ...after.state, monsters };
}

/** Pushed away fast at first, and slower and slower until it stands. */
function pushOn(turn: Turn, monster: MonsterState): MonsterState {
  const { shove, speed } = monster;
  if (!shove || monster.phase === 'dead') return monster;
  const { tick, length, yaw, metres } = shove;
  // The parts of all ticks together make 1.
  const part = (2 * (length - tick + 1)) / (length * (length + 1));
  return { ...go(turn, monster, yaw, metres * part), speed };
}

/**
 * Moves a monster some way over the ground, or over an edge that it can jump down from. It never
 * leaves its region or goes into a pit. The lane of an attack ends at every edge.
 */
function go(turn: Turn, monster: MonsterState, yaw: number, way: number): MonsterState {
  if (!monster.onGround) return drift(turn, monster, yaw, way, 0);
  const { x, z } = forwards(yaw);
  const moved = turn.walkers[monster.kind].walk(monster, x * way, z * way);
  const goes = moved.onGround || isDrop(turn, monster, moved);
  if (!goes || !isGround(turn, monster, moved)) return { ...monster, speed: 0 };
  const speed = distance(moved, monster) * TICKS_PER_SECOND;
  const { onGround } = moved;
  return { ...monster, x: moved.x, y: moved.y, z: moved.z, speed, onGround };
}

/** Whether a monster may stand there: near enough to its region, or on the way back to it. */
function isGround({ level, physics }: Turn, monster: MonsterState, at: Point): boolean {
  const region = regionOf(level, monster);
  if (!region || physics.isPit(at, level.fallBelow)) return false;
  return outside(at, region) <= Math.max(rangeOf(monster), outside(monster, region));
}
