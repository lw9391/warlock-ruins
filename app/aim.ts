import type { Game } from '../game/game.ts';
import { IDLE } from '../game/intent.ts';
import type { Level } from '../game/level.ts';
import { MONSTERS } from '../game/monsters.ts';
import { OBJECTS } from '../game/objects.ts';
import type { Reaction } from '../game/reactions.ts';
import { SPELLS, type Spell } from '../game/spells.ts';
import type { GameState } from '../game/state.ts';
import { TRAPS } from '../game/traps.ts';
import { AIM_REACH } from '../game/tuning.ts';

/** Where the player looks, in radians. */
export interface Look {
  readonly yaw: number;
  readonly pitch: number;
}

/**
 * Two states with the camera and the aim of someone who looks this way right now. The rules turn
 * the view once in a tick; the picture must not wait for that. It is still the rules' own camera
 * with its collision, so the next tick finds exactly what the reticle shows.
 */
export function lookNow(
  game: Pick<Game, 'step'>,
  [previous, current]: readonly [GameState, GameState],
  { yaw, pitch }: Look,
): readonly [GameState, GameState] {
  const intent = { ...IDLE, aimYaw: yaw, aimPitch: pitch };
  // While the world stands still a step only looks around. Both see the world as it is now, since
  // the difference is too small to matter and moving it twice costs time.
  const { objects, monsters } = current;
  const seen = (state: GameState): GameState => {
    const { camera, aim } = game.step({ ...state, objects, monsters, hitStop: 1 }, intent).state;
    return { ...state, camera, aim };
  };
  const now = seen(current);
  return [previous === current ? now : seen(previous), now];
}

/**
 * The chosen spell when it does something to what is under the reticle, and reaches it. Otherwise
 * null, also for everything hidden: the reticle must not give it away.
 */
export function reticleOf(level: Level, { player, aim, objects }: GameState): Spell | null {
  const { on } = aim;
  if (on === null || objects.some(({ id, hidden }) => id === on && hidden)) return null;
  const { element, cone } = SPELLS[player.spell];
  if (!reactionsOf(level, on).some((reaction) => reaction.on === element)) return null;
  const away = Math.hypot(aim.x - player.x, aim.z - player.z);
  return away <= (cone?.reach ?? AIM_REACH) ? player.spell : null;
}

function reactionsOf(level: Level, id: string): readonly Reaction[] {
  const named = <T extends { readonly id: string }>(list: readonly T[]): T | undefined =>
    list.find((one) => one.id === id);
  const object = named(level.objects);
  if (object) return OBJECTS[object.kind].reactions;
  const monster = named(level.monsters);
  if (monster) return MONSTERS[monster.kind].reactions;
  const trap = named(level.traps);
  return trap ? TRAPS[trap.kind].reactions : [];
}
