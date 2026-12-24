import { goOn, isLast, press } from './acting.ts';
import { look } from './camera.ts';
import { fly, grow, reveal } from './casting.ts';
import type { GameEvent, NewEvent } from './events.ts';
import { breakOffDrink, loseHealth } from './hurt.ts';
import type { Intent } from './intent.ts';
import type { Level } from './level.ts';
import { MONSTERS, startMonster } from './monsters.ts';
import { startObject } from './objects.ts';
import { Physics } from './physics.ts';
import { moveMonsters, passMonsters } from './prowling.ts';
import { movePlayer, standAt, startPlayer } from './player.ts';
import type { Point } from './shapes.ts';
import type { GameState, Player } from './state.ts';
import { passObjects, settleObjects } from './things.ts';
import { passTraps, springTraps } from './trapping.ts';
import { startTrap } from './traps.ts';
import {
  FALL_DAMAGE,
  HIT_INVULNERABLE_TICKS,
  PLAYER_HEIGHT,
  PLAYER_RADIUS,
  SHRINE_REACH,
} from './tuning.ts';
import type { Turn } from './turn.ts';

export interface StepResult {
  readonly state: GameState;
  readonly events: readonly GameEvent[];
}

/** The rules of one level. All that changes while playing is in the state, never in here. */
export class Game {
  readonly start: GameState;
  readonly #level: Level;
  readonly #physics: Physics;
  readonly #walkers: Turn['walkers'];

  static async create(level: Level): Promise<Game> {
    return new Game(level, await Physics.create(level));
  }

  private constructor(level: Level, physics: Physics) {
    this.#level = level;
    this.#physics = physics;
    const { radius, height } = MONSTERS.jaguar;
    this.#walkers = {
      player: physics.createWalker(PLAYER_RADIUS, PLAYER_HEIGHT),
      jaguar: physics.createWalker(radius, height),
    };
    this.start = this.#begin(0, null);
  }

  /**
   * Advances the rules by one fixed tick. The same state and intent always give the same result.
   *
   * The order within a tick: time passes for everything that lasts, presses are used, the player
   * moves, the world moves, and last the camera looks at what all of that led to.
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
    const turn: Turn = {
      tick,
      tell,
      level: this.#level,
      physics: this.#physics,
      walkers: this.#walkers,
    };

    if (state.player.doing?.kind === 'die' && isLast(state.player.doing)) {
      tell({ type: 'returned', to: 'shrine' });
      return { state: this.#look(keep(state, this.#begin(tick, state.shrine)), intent), events };
    }

    let next: GameState = {
      ...state,
      tick,
      waiting: [],
      player: goOn(turn, state.player),
      pulse: grow(state.pulse),
    };
    for (const rule of [passMonsters, passTraps, passObjects]) next = rule(turn, next);
    for (const action of [...state.waiting, ...intent.pressed]) {
      next = action === 'use' ? this.#rest(next, tell) : press(turn, next, action, intent);
    }
    next = { ...next, player: this.#move(turn, next, intent) };
    // Last what can turn solid, when everybody is where they will be.
    for (const rule of [reveal, fly, moveMonsters, springTraps, settleObjects]) {
      next = rule(turn, next);
    }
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
        pulse: null,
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

  /** Resting refills everything and brings the monsters back. */
  #rest(state: GameState, tell: (event: NewEvent) => void): GameState {
    const { player, tick } = state;
    if (player.doing) return state;
    const shrine = this.#level.shrines.find(
      ({ x, z }) => Math.hypot(x - player.x, z - player.z) <= SHRINE_REACH,
    );
    if (!shrine || !player.onGround) return state;
    tell({ type: 'rested', shrine: shrine.id });
    const rested = keep(state, this.#begin(tick, shrine.id));
    return { ...rested, player: { ...rested.player, ...standAt(player) } };
  }

  /** Whoever falls into a pit pays for it and stands on safe ground again. */
  #move(turn: Turn, { player, monsters }: GameState, intent: Intent): Player {
    const moved = movePlayer(turn, player, intent, monsters);
    if (moved.y >= this.#level.fallBelow) return moved;
    // Whoever died there sinks no deeper, and the camera stays with them.
    if (moved.doing?.kind === 'die') return player;

    turn.tell({ type: 'fell', at: point(moved), damage: FALL_DAMAGE });
    const hurt = loseHealth(turn, breakOffDrink(turn, moved), FALL_DAMAGE);
    if (hurt.doing?.kind === 'die') return hurt;
    turn.tell({ type: 'returned', to: 'safe ground' });
    return {
      ...hurt,
      ...standAt(moved.safe),
      doing: null,
      rollInvulnerable: false,
      hitInvulnerableTicks: HIT_INVULNERABLE_TICKS,
    };
  }
}

/** What a new beginning leaves as it was: the chosen spells, and the ways that were opened. */
function keep({ player, objects }: GameState, begun: GameState): GameState {
  const { spell, previousSpell } = player;
  return {
    ...begun,
    player: { ...begun.player, spell, previousSpell },
    objects: begun.objects.map((object, i) => {
      const burnt = objects[i]?.burnt ?? false;
      return { ...object, burnt, solid: object.solid && !burnt };
    }),
  };
}

const point = ({ x, y, z }: Point): Point => ({ x, y, z });
