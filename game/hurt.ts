import type { Who } from './events.ts';
import type { GameState, Player } from './state.ts';
import {
  CAST_HEIGHT,
  DEATH_TICKS,
  HEAL_SIP_TICK,
  HIT_INVULNERABLE_TICKS,
  HIT_STOP,
} from './tuning.ts';
import type { Turn } from './turn.ts';

/**
 * An attack or a trap reaches the player. Returns whether that is the end of it, because it hurt or
 * was dodged. While the player blinks after another hit it is not.
 */
export function strikePlayer(
  turn: Turn,
  state: GameState,
  { by, damage }: { readonly by: Who; readonly damage: number },
): { readonly state: GameState; readonly done: boolean } {
  const { player } = state;
  if (player.doing?.kind === 'die') return { state, done: true };
  if (player.rollInvulnerable) {
    turn.tell({ type: 'roll-dodged', by });
    return { state, done: true };
  }
  if (player.hitInvulnerableTicks > 0) return { state, done: false };

  const { x, y, z } = player;
  const at = { x, y: y + CAST_HEIGHT, z };
  turn.tell({ type: 'hit', who: 'player', by, damage, at, spell: null });
  return {
    state: {
      ...state,
      hitStop: Math.max(state.hitStop, HIT_STOP.player),
      player: {
        ...loseHealth(turn, breakOffDrink(turn, player), damage),
        hitInvulnerableTicks: HIT_INVULNERABLE_TICKS,
      },
    },
    done: true,
  };
}

/** Dies when nothing is left. */
export function loseHealth(turn: Turn, player: Player, damage: number): Player {
  const health = Math.max(0, player.health - damage);
  if (health > 0) return { ...player, health };
  turn.tell({ type: 'died' });
  const doing = {
    kind: 'die',
    tick: 1,
    length: DEATH_TICKS,
    yaw: player.yaw,
    spell: null,
  } as const;
  return { ...player, health, doing, rollInvulnerable: false };
}

/** The charge is only spent by the sip. After it there is nothing to break off. */
export function breakOffDrink(turn: Turn, player: Player): Player {
  if (player.doing?.kind !== 'heal' || player.doing.tick >= HEAL_SIP_TICK) return player;
  turn.tell({ type: 'heal-interrupted' });
  return { ...player, doing: null };
}
