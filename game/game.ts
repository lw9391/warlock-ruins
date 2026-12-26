import { breakOffCast, goOn, isLast, press, putOff } from './acting.ts';
import { checkLevel } from './check-level.ts';
import { follow, look } from './camera.ts';
import { fly, goOnCasting, grow, isInReach, reveal } from './casting.ts';
import type { GameEvent, NewEvent } from './events.ts';
import { breakOffDrink, loseHealth } from './hurt.ts';
import type { Intent } from './intent.ts';
import type { Level, Shrine } from './level.ts';
import { MONSTERS, startMonster } from './monsters.ts';
import { startObject } from './objects.ts';
import { Physics } from './physics.ts';
import { moveMonsters, passMonsters } from './prowling.ts';
import { movePlayer, standAt, startPlayer } from './player.ts';
import { directionTo, distance, type Point } from './shapes.ts';
import type { GameState, MonsterKind, Player } from './state.ts';
import { makeRoom, passObjects, settleObjects } from './things.ts';
import { affectedBy } from './touching.ts';
import { passTraps, springTraps } from './trapping.ts';
import { startTrap } from './traps.ts';
import {
  CAMERA,
  CAST_HEIGHT,
  FALL_DAMAGE,
  HIT_INVULNERABLE_TICKS,
  PLAYER_HEIGHT,
  PLAYER_RADIUS,
  RETURN_TICKS,
  SHRINE_REACH,
} from './tuning.ts';
import type { Turn } from './turn.ts';
import type { Walker } from './walker.ts';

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
    checkLevel(level);
    return new Game(level, await Physics.create(level));
  }

  private constructor(level: Level, physics: Physics) {
    this.#level = level;
    this.#physics = physics;
    const monsters = Object.entries(MONSTERS).map(([kind, { radius, height }]) => [
      kind,
      physics.createWalker(radius, height),
    ]);
    this.#walkers = {
      ...(Object.fromEntries(monsters) as Record<MonsterKind, Walker>),
      player: physics.createWalker(PLAYER_RADIUS, PLAYER_HEIGHT),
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
          state.camera.feetY,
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
      const begun = keep(state, this.#begin(tick, state.shrine));
      // What was pressed in this tick is not lost.
      return { state: this.#look({ ...begun, waiting: intent.pressed }, intent), events };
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
      next = action === 'use' ? this.#rest(turn, next) : press(turn, next, action, intent);
    }
    next = goOnCasting(turn, next, intent);
    next = { ...next, player: this.#move(turn, next, intent) };
    // Last what can turn solid, when everybody is where they will be.
    for (const rule of [reveal, fly, moveMonsters, springTraps, settleObjects]) {
      next = rule(turn, next);
    }
    const { player, camera } = state;
    const jumped = distance(player, next.player) > CAMERA.jump;
    const feetY = jumped ? next.player.y : follow(camera.feetY, next.player.y);
    return { state: this.#look(next, intent, feetY), events };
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
    feetY = state.player.y,
  ): GameState {
    this.#physics.arrange(state);
    const { camera, aim } = look(this.#physics, state.player, aimYaw, aimPitch, feetY);
    return {
      ...state,
      camera,
      aim: {
        ...aim,
        affectedBy: affectedBy(this.#level, state, aim.on),
        // Of the chosen spell, which the reticle shows, also while another is on its way.
        inReach: isInReach(this.#physics, state.player.spell, state, camera, aim),
      },
    };
  }

  /** Resting refills everything and brings the monsters back. */
  #rest(turn: Turn, state: GameState): GameState {
    const { player, tick } = state;
    const later = putOff(turn, state, 'use');
    if (later) return later;
    const shrine = this.#level.shrines.find((one) => this.#isInReach(player, one));
    if (!shrine || !player.onGround) return state;
    turn.tell({ type: 'rested', shrine: shrine.id });
    const rested = keep(state, this.#begin(tick, shrine.id));
    const stands = { ...rested.player, ...standAt(player), safe: shrine.stand };
    const next = { ...rested, player: stands };
    // A block that is back in its place may be right here.
    return { ...next, objects: makeRoom(this.#level, next) };
  }

  /** Near enough, and with nothing in between. */
  #isInReach(player: Player, { id, x, y, z, height }: Shrine): boolean {
    if (distance(player, { x, y, z }) > SHRINE_REACH) return false;
    const hand = { ...point(player), y: player.y + CAST_HEIGHT };
    const middle = { x, y: y + height / 2, z };
    return this.#physics.castRay(hand, directionTo(hand, middle), SHRINE_REACH * 2)?.id === id;
  }

  /** Whoever falls into a pit pays for it and stands on safe ground again. */
  #move(turn: Turn, { player, monsters }: GameState, intent: Intent): Player {
    const moved = movePlayer(turn, player, intent, monsters);
    if (moved.y >= this.#level.fallBelow) return moved;
    // Whoever died there sinks no deeper, and the camera stays with them.
    if (moved.doing?.kind === 'die') return player;

    turn.tell({ type: 'fell', at: point(moved), damage: FALL_DAMAGE });
    const hurt = loseHealth(turn, breakOffDrink(turn, breakOffCast(turn, moved)), FALL_DAMAGE);
    if (hurt.doing?.kind === 'die') return hurt;
    turn.tell({ type: 'returned', to: 'safe ground' });
    return {
      ...hurt,
      ...standAt(moved.safe),
      doing: { kind: 'return', tick: 1, length: RETURN_TICKS, yaw: moved.safe.yaw, spell: null },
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
