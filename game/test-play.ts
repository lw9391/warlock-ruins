import type { GameEvent } from './events.ts';
import type { Game } from './game.ts';
import { IDLE, type Action, type Intent } from './intent.ts';
import { distance, forwards, yawTo, type Point } from './shapes.ts';
import { SPELLS, type Spell } from './spells.ts';
import type { GameState, Player } from './state.ts';
import { CAMERA } from './tuning.ts';

/** Plays one intent for each tick. `states` begins with the one it starts from. */
export function play(game: Game, from: GameState, intents: readonly Partial<Intent>[]) {
  const events: GameEvent[] = [];
  const states = [from];
  let state = from;
  for (const intent of intents) {
    const result = game.step(state, { ...IDLE, ...intent });
    state = result.state;
    states.push(state);
    events.push(...result.events);
  }
  return { state, states, events, types: events.map(({ type }) => type) };
}

export const hold = (ticks: number, intent: Partial<Intent>): Partial<Intent>[] =>
  Array.from({ length: ticks }, () => intent);

export const still = (ticks: number): Partial<Intent>[] => hold(ticks, {});

export const press = (...pressed: Action[]): Partial<Intent> => ({ pressed });

export const withPlayer = (state: GameState, change: Partial<Player>): GameState => ({
  ...state,
  player: { ...state.player, ...change },
});

/** With the staff raised, so that the spell leaves in the next tick, to where that tick aims. */
export const raised = (state: GameState, spell: Spell = 'ember'): GameState => {
  const { windup, ticks } = SPELLS[spell];
  const { waits, waitLengths } = state.player;
  return withPlayer(state, {
    spell,
    doing: { kind: 'cast', tick: windup, length: ticks, yaw: state.player.yaw, spell },
    waits: { ...waits, cast: ticks - windup + 1 },
    waitLengths: { ...waitLengths, cast: ticks },
  });
};

/** Where to look for the reticle to be on a point, if nothing is in the way. */
export function aimAt({ player }: GameState, to: Point): Pick<Intent, 'aimYaw' | 'aimPitch'> {
  let aimYaw = yawTo(player, to);
  let shoulder: Point = player;
  // Turning also moves the shoulder that is looked over.
  for (let i = 0; i < 20; i++) {
    const right = forwards(aimYaw - Math.PI / 2);
    shoulder = {
      x: player.x + right.x * CAMERA.right,
      y: player.y + CAMERA.pivotHeight,
      z: player.z + right.z * CAMERA.right,
    };
    aimYaw = yawTo(shoulder, to);
  }
  return { aimYaw, aimPitch: Math.atan2(to.y - shoulder.y, distance(shoulder, to)) };
}
