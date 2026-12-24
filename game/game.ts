import { look } from './camera.ts';
import type { GameEvent, NewEvent } from './events.ts';
import type { Action, Intent } from './intent.ts';
import type { Level } from './level.ts';
import { startMonster } from './monsters.ts';
import { startObject } from './objects.ts';
import { Physics, type Walker } from './physics.ts';
import { movePlayer, standAt, startPlayer } from './player.ts';
import type { Point } from './shapes.ts';
import { SPELLS, type Spell } from './spells.ts';
import type { GameState, Player, PlayerAction } from './state.ts';
import { startTrap } from './traps.ts';
import {
  CAST_HEIGHT,
  DEATH_TICKS,
  FALL_DAMAGE,
  HEAL_TICKS,
  PLAYER_HEIGHT,
  PLAYER_RADIUS,
  ROLL_TICKS,
  SHRINE_REACH,
  SIGHT_REACH,
  SIGHT_TICKS,
} from './tuning.ts';

export interface StepResult {
  readonly state: GameState;
  readonly events: readonly GameEvent[];
}

const SPELL_OF: Partial<Record<Action, Spell>> = {
  'spell-1': 'ember',
  'spell-2': 'force',
  'spell-3': 'frost',
};

/** The rules of one level. All that changes while playing is in the state, never in here. */
export class Game {
  readonly start: GameState;
  readonly #level: Level;
  readonly #physics: Physics;
  readonly #body: Walker;

  static async create(level: Level): Promise<Game> {
    return new Game(level, await Physics.create(level));
  }

  private constructor(level: Level, physics: Physics) {
    this.#level = level;
    this.#physics = physics;
    this.#body = physics.createWalker(PLAYER_RADIUS, PLAYER_HEIGHT);
    this.start = this.#begin(0, null);
  }

  /**
   * Advances the rules by one fixed tick. The same state and intent always give the same result.
   *
   * The order within a tick: what is being done goes on, presses are used, the player moves, the
   * world moves, and last the camera looks at what all of that led to.
   */
  step(state: GameState, intent: Intent): StepResult {
    if (state.hitStop > 0) {
      // The world stands still, but looking around does not.
      return {
        state: this.#look(
          {
            ...state,
            hitStop: state.hitStop - 1,
            waiting: [...state.waiting, ...intent.pressed],
          },
          intent,
        ),
        events: [],
      };
    }

    const tick = state.tick + 1;
    const events: GameEvent[] = [];
    const tell = (event: NewEvent): void => {
      events.push({ ...event, tick });
    };
    this.#physics.arrange(state);

    if (state.player.doing?.kind === 'die' && isLast(state.player.doing)) {
      tell({ type: 'returned', to: 'shrine' });
      return { state: this.#look(this.#begin(tick, state.shrine), intent), events };
    }

    let next: GameState = { ...state, tick, waiting: [], player: passTime(state.player) };
    for (const action of [...state.waiting, ...intent.pressed]) {
      next = this.#press(next, action, intent, tell);
    }
    if (next.player.doing?.kind !== 'die') {
      next = { ...next, player: this.#move(next.player, intent, tell) };
    }
    next = {
      ...next,
      // Tasks 1.4 and 1.6 let these do something. Until then they only grow older.
      monsters: next.monsters.map((monster) => ({ ...monster, tick: monster.tick + 1 })),
      traps: next.traps.map((trap) => ({ ...trap, tick: trap.tick + 1 })),
    };
    return { state: this.#look(next, intent), events };
  }

  /** The level as it is after resting at a shrine, or at the start when there is none. */
  #begin(tick: number, shrine: string | null): GameState {
    const { objects, monsters, traps, shrines, start } = this.#level;
    const stand = shrines.find(({ id }) => id === shrine)?.stand ?? start;
    return this.#look(
      {
        tick,
        hitStop: 0,
        waiting: [],
        player: startPlayer(stand),
        projectiles: [],
        monsters: monsters.map(startMonster),
        objects: objects.map(startObject),
        traps: traps.map(startTrap),
        shrine,
      },
      { aimYaw: stand.yaw, aimPitch: 0 },
    );
  }

  /** Completes a state with what the player sees in it. */
  #look(
    state: Omit<GameState, 'camera' | 'aim'>,
    { aimYaw, aimPitch }: Pick<Intent, 'aimYaw' | 'aimPitch'>,
  ): GameState {
    this.#physics.arrange(state);
    return { ...state, ...look(this.#physics, state.player, aimYaw, aimPitch) };
  }

  /**
   * One press. What takes time is ignored while something else is being done, and has no effect yet
   * besides its event: tasks 1.3 to 1.5 give it one.
   */
  #press(
    state: GameState,
    action: Action,
    intent: Intent,
    tell: (event: NewEvent) => void,
  ): GameState {
    const { player } = state;
    const spell = action === 'spell-previous' ? player.previousSpell : SPELL_OF[action];
    if (spell !== undefined) {
      if (spell === player.spell) return state;
      tell({ type: 'spell-chosen', spell });
      return { ...state, player: { ...player, spell, previousSpell: player.spell } };
    }
    if (player.doing) return state;
    if (action === 'use') return this.#rest(state, tell);

    const begin = (kind: PlayerAction['kind'], length: number, yaw = intent.aimYaw): GameState => ({
      ...state,
      player: { ...player, doing: { kind, tick: 1, length, yaw } },
    });
    const { x, y, z } = player;
    switch (action) {
      case 'cast': {
        const { ticks, cone } = SPELLS[player.spell];
        const from = { x, y: y + CAST_HEIGHT, z };
        tell({ type: 'spell-cast', spell: player.spell, from, to: point(state.aim), cone });
        return begin('cast', ticks);
      }
      case 'sight':
        tell({ type: 'sight-pulse', at: { x, y, z }, reach: SIGHT_REACH });
        return begin('sight', SIGHT_TICKS);
      case 'roll':
        tell({ type: 'rolled', yaw: player.yaw });
        return begin('roll', ROLL_TICKS, player.yaw);
      case 'heal':
        tell({ type: 'heal-started' });
        return begin('heal', HEAL_TICKS);
      default:
        return state;
    }
  }

  /** Resting refills everything and brings the monsters back. */
  #rest(state: GameState, tell: (event: NewEvent) => void): GameState {
    const { player, tick } = state;
    const shrine = this.#level.shrines.find(
      ({ x, z }) => Math.hypot(x - player.x, z - player.z) <= SHRINE_REACH,
    );
    if (!shrine || !player.onGround) return state;
    tell({ type: 'rested', shrine: shrine.id });
    const rested = this.#begin(tick, shrine.id);
    const { spell, previousSpell } = player;
    return {
      ...rested,
      player: { ...rested.player, ...standAt(player), spell, previousSpell },
    };
  }

  #move(player: Player, intent: Intent, tell: (event: NewEvent) => void): Player {
    const moved = movePlayer(player, intent, this.#physics, this.#body);
    if (moved.y >= this.#level.fallBelow) return moved;

    tell({ type: 'fell', at: point(moved), damage: FALL_DAMAGE });
    const health = moved.health - FALL_DAMAGE;
    if (health <= 0) {
      tell({ type: 'died' });
      const doing = { kind: 'die', tick: 1, length: DEATH_TICKS, yaw: moved.yaw } as const;
      return { ...moved, health: 0, doing };
    }
    tell({ type: 'returned', to: 'safe ground' });
    return { ...moved, ...standAt(moved.safe), health, doing: null };
  }
}

const point = ({ x, y, z }: Point): Point => ({ x, y, z });

const isLast = ({ tick, length }: PlayerAction): boolean => tick >= length;

/** What is being done goes on for a tick, or is over. */
function passTime(player: Player): Player {
  const { doing } = player;
  if (!doing) return player;
  return { ...player, doing: isLast(doing) ? null : { ...doing, tick: doing.tick + 1 } };
}
