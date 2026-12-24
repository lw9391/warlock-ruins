import type { Who } from './events.ts';
import { MONSTERS } from './monsters.ts';
import type { Moved } from './physics.ts';
import type { Reaction, Touch } from './reactions.ts';
import { distance, forwards, inArea, type Point } from './shapes.ts';
import type { Spell } from './spells.ts';
import type { GameState, MonsterPhase, MonsterState } from './state.ts';
import { HIT_STOP, TICKS_PER_SECOND } from './tuning.ts';
import type { Turn } from './turn.ts';

/** What one row does to a monster. */
export function touchMonster(
  turn: Turn,
  state: GameState,
  on: Who,
  row: Reaction,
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
          return { ...enter(turn, monster, 'stagger'), pushed: { yaw, metres: row.metres } };
        case 'slow':
          tell();
          return { ...monster, slowTicks: row.ticks, pace: row.factor };
        default:
          return monster;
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
  const after = { ...(health === 0 ? enter(turn, monster, 'dead') : monster), health };
  return {
    ...state,
    hitStop: Math.max(state.hitStop, HIT_STOP.monster),
    monsters: state.monsters.map((one) => (one.id === who ? after : one)),
  };
}

function enter(turn: Turn, monster: MonsterState, phase: MonsterPhase): MonsterState {
  turn.tell({ type: 'monster-phase', who: monster.id, phase });
  const length = MONSTERS[monster.kind].lasts[phase] ?? 0;
  return { ...monster, phase, tick: 1, length, speed: 0, lane: null, pushed: null };
}

/** Time passes: slowness wears off, and a phase goes on or is over. */
export function passMonsters(turn: Turn, state: GameState): GameState {
  const monsters = state.monsters.map((before) => {
    const { id, x, y, z } = before;
    if (before.slowTicks === 1) {
      turn.tell({ type: 'wore-off', who: id, did: 'slow', at: { x, y, z } });
    }
    const slowTicks = Math.max(0, before.slowTicks - 1);
    const monster = { ...before, slowTicks, pace: slowTicks > 0 ? before.pace : 1 };
    const { phase, tick, length, pace } = monster;
    if (length === 0 || tick < length) return { ...monster, tick: tick + pace };
    // The dead stay where they are.
    return phase === 'dead' ? monster : enter(turn, monster, 'idle');
  });
  return { ...state, monsters };
}

export function moveMonsters(turn: Turn, state: GameState): GameState {
  return { ...state, monsters: state.monsters.map((monster) => pushOn(turn, monster)) };
}

/** Pushed away fast at first, and slower and slower until it stands. */
function pushOn(turn: Turn, monster: MonsterState): MonsterState {
  const { pushed, tick, length, pace } = monster;
  if (!pushed) return monster;
  const way = ((2 * pushed.metres * (1 - (tick - 1) / length)) / length) * pace;
  return go(turn, monster, pushed.yaw, way);
}

/** Moves a monster some way over the ground. It never leaves its region or walks into a pit. */
function go(turn: Turn, monster: MonsterState, yaw: number, way: number): MonsterState {
  const { x, z } = forwards(yaw);
  const moved = turn.walkers[monster.kind].walk(monster, x * way, z * way);
  if (!isGround(turn, monster, moved)) return { ...monster, speed: 0 };
  const speed = distance(moved, monster) * TICKS_PER_SECOND;
  return { ...monster, x: moved.x, y: moved.y, z: moved.z, speed };
}

/** Whether a monster may stand there. */
function isGround({ level, physics }: Turn, { id }: MonsterState, at: Moved): boolean {
  const region = level.monsters.find((spawn) => spawn.id === id)?.region;
  return at.onGround && !!region && inArea(at, region) && !physics.isPit(at, level.fallBelow);
}
