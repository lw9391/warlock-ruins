import type { Physics } from './physics.ts';
import { along, forwards, type Point } from './shapes.ts';
import type { Aim, Camera } from './state.ts';
import { AIM_REACH, CAMERA } from './tuning.ts';

/** What a ray finds, before anybody asks what it means for a spell. */
export type Seen = Omit<Aim, 'affectedBy' | 'inReach'>;

const UP: Point = { x: 0, y: 1, z: 0 };
const DOWN: Point = { x: 0, y: -1, z: 0 };

/** The height of the feet as the camera follows it: softly, because stairs would shake it. */
export function follow(before: number, y: number): number {
  const behind = (before - y) * (1 - CAMERA.following);
  if (Math.abs(behind) < 1e-4) return y;
  return y + Math.max(-CAMERA.mostBehind, Math.min(CAMERA.mostBehind, behind));
}

/**
 * Where the camera is for a player at `feet` who looks this way, and what is under the reticle.
 *
 * The camera hangs on a line through a point beside the head. Whatever is in the way moves that
 * point towards the head, or the camera along its line, which leaves the reticle where it is.
 *
 * `feetY` is the height that the camera takes the feet to be at (see `follow`).
 */
export function look(
  physics: Physics,
  feet: Point,
  yaw: number,
  aimPitch: number,
  feetY = feet.y,
): { readonly camera: Camera; readonly aim: Seen } {
  const pitch = Math.min(CAMERA.highestPitch, Math.max(CAMERA.lowestPitch, aimPitch));
  const above = { ...feet, y: feet.y + CAMERA.pivotHeight };
  const lag = feetY - feet.y;
  const free = physics.castBall(above, lag < 0 ? DOWN : UP, CAMERA.radius, Math.abs(lag));
  const head = { ...above, y: above.y + Math.sign(lag) * free };
  const ahead = forwards(yaw, pitch);
  const right = forwards(yaw - Math.PI / 2);

  const aside = physics.castBall(head, right, CAMERA.radius, CAMERA.right);
  const shoulder = along(head, right, aside);
  const back = { x: -ahead.x, y: -ahead.y, z: -ahead.z };
  const distance = physics.castBall(shoulder, back, CAMERA.radius, CAMERA.behind);
  const { x, y, z } = along(shoulder, back, distance);

  // From the shoulder, not from the camera: what is behind the player is not aimed at.
  const hit = physics.castRay(shoulder, ahead, AIM_REACH);
  const end = hit ?? along(shoulder, ahead, AIM_REACH);
  return {
    camera: { x, y, z, yaw, pitch, distance, feetY },
    aim: { x: end.x, y: end.y, z: end.z, on: hit?.id ?? null },
  };
}
