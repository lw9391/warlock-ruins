import type { Physics } from './physics.ts';
import { along, forwards, type Point } from './shapes.ts';
import type { Aim, Camera } from './state.ts';
import { AIM_REACH, CAMERA } from './tuning.ts';

/**
 * Where the camera is for a player at `feet` who looks this way, and what is under the reticle.
 *
 * The camera hangs on a line through a point beside the head. Whatever is in the way moves that
 * point towards the head, or the camera along its line, which leaves the reticle where it is.
 */
export function look(
  physics: Physics,
  feet: Point,
  yaw: number,
  aimPitch: number,
): { readonly camera: Camera; readonly aim: Aim } {
  const pitch = Math.min(CAMERA.highestPitch, Math.max(CAMERA.lowestPitch, aimPitch));
  const head = { ...feet, y: feet.y + CAMERA.pivotHeight };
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
    camera: { x, y, z, yaw, pitch, distance },
    aim: { x: end.x, y: end.y, z: end.z, on: hit?.id ?? null },
  };
}
