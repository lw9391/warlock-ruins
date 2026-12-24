import { look } from './camera.ts';
import type { Intent } from './intent.ts';
import type { Point } from './shapes.ts';
import { SPELLS } from './spells.ts';
import type { GameState } from './state.ts';
import { CAST_HEIGHT, SIGHT_REACH, SIGHT_TICKS } from './tuning.ts';
import type { Turn } from './turn.ts';

/** Casts the chosen spell at what is under the reticle. */
export function cast(turn: Turn, state: GameState, { aimYaw, aimPitch }: Intent): GameState {
  const { player } = state;
  const { ticks, cone } = SPELLS[player.spell];
  const { x, y, z } = look(turn.physics, player, aimYaw, aimPitch).aim;
  const from: Point = { x: player.x, y: player.y + CAST_HEIGHT, z: player.z };
  turn.tell({ type: 'spell-cast', spell: player.spell, from, to: { x, y, z }, cone });
  return {
    ...state,
    player: {
      ...player,
      doing: { kind: 'cast', tick: 1, length: ticks, yaw: aimYaw },
      waits: { ...player.waits, cast: ticks },
    },
  };
}

/** Spirit Sight. */
export function pulse(turn: Turn, state: GameState, { aimYaw }: Intent): GameState {
  const { player } = state;
  const { x, y, z } = player;
  turn.tell({ type: 'sight-pulse', at: { x, y, z }, reach: SIGHT_REACH });
  return {
    ...state,
    player: { ...player, doing: { kind: 'sight', tick: 1, length: SIGHT_TICKS, yaw: aimYaw } },
  };
}
