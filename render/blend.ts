import type { Player } from '../game/game.ts';

/** The player as drawn: somewhere between the last two ticks. `amount` goes from 0 to 1. */
export function blendPlayer(from: Player, to: Player, amount: number): Player {
  const mix = (a: number, b: number): number => a + (b - a) * amount;
  // Turn the short way round.
  const turn = Math.atan2(Math.sin(to.yaw - from.yaw), Math.cos(to.yaw - from.yaw));
  return {
    x: mix(from.x, to.x),
    y: mix(from.y, to.y),
    z: mix(from.z, to.z),
    yaw: from.yaw + turn * amount,
    speed: to.speed,
  };
}
