import { Vector3, type PerspectiveCamera } from 'three';
import type { Camera } from '../game/state.ts';

/** Seconds in which the camera is nearly back after something was in its way (DESIGN, section 9). */
const WAY_BACK = 0.4;
/** Seconds in which a step is nearly forgotten. Any longer and the figure trails on stairs. */
const STEP_FADE = 0.18;
/** Metres between two pictures. More is no step of a stair: the player was put there. */
const HIGHEST_STEP = 0.6;
/** Metres that something may be drawn above or below its true height. */
const MOST_LIFT = 0.35;

/** What is left of 1 after some seconds, when nothing is left (a twentieth) after `length`. */
export const fade = (seconds: number, length: number): number => Math.exp((-3 * seconds) / length);

/** Hides the edges of single steps: takes them back at once, and lets that go within a moment. */
export class StepSmoother {
  /** Metres to add to the true height. */
  lift = 0;
  #last: number | undefined;

  update(height: number, seconds: number, onGround: boolean): number {
    const step = height - (this.#last ?? height);
    this.#last = height;
    if (Math.abs(step) > HIGHEST_STEP) this.lift = 0;
    // A fall is smooth by itself.
    else if (onGround) this.lift -= step;
    this.lift = Math.max(-MOST_LIFT, Math.min(MOST_LIFT, this.lift * fade(seconds, STEP_FADE)));
    return this.lift;
  }
}

/** What moves the picture and is no part of the rules. */
export interface Unrest {
  /** Metres towards what is under the reticle. */
  readonly push: number;
  /** Radians around the line of sight. */
  readonly roll: number;
}

/**
 * Turns the camera of the rules into the one that draws. Turning is never delayed, and whatever
 * the rules have under the reticle is under it here too: on its way back after a wall, and when
 * it is shaken, the camera only slides along its own line of sight and turns around it.
 */
export class CameraRig {
  #distance = Infinity;
  readonly #ahead = new Vector3();

  /** Metres from the point beside the head to the camera as drawn. */
  get distance(): number {
    return this.#distance;
  }

  /** The player was put somewhere else, so there is no way back. */
  reset(): void {
    this.#distance = Infinity;
  }

  place(
    camera: PerspectiveCamera,
    { x, y, z, yaw, pitch, distance }: Camera,
    seconds: number,
    { push, roll }: Unrest,
  ): void {
    // Something in the way counts at once, or the picture would show its inside.
    this.#distance =
      distance < this.#distance
        ? distance
        : distance + (this.#distance - distance) * fade(seconds, WAY_BACK);

    camera.rotation.set(pitch, yaw, 0, 'YXZ');
    const ahead = camera.getWorldDirection(this.#ahead);
    camera.position.set(x, y, z).addScaledVector(ahead, distance - this.#distance + push);
    if (roll !== 0) camera.rotateZ(roll);
  }
}
