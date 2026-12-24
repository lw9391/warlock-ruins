import { Vector3, type Object3D } from 'three';
import { left } from './spring.ts';

/** All in seconds. The body is shown this much later than the rules have it. */
const CATCH_UP = 0.05;
const TURN = 0.07;
const LEAN = 0.1;
/** Radians of lean for each metre per second squared, sideways and forwards, and the most. */
const LEAN_SIDE = 0.0045;
const LEAN_AHEAD = 0.004;
const MOST_LEAN = 0.16;
/** Farther than this in one picture is no walk: the player was put somewhere else. */
const JUMP = 1.5;

const clamp = (x: number, most: number): number => Math.min(most, Math.max(-most, x));
const shortest = (angle: number): number => Math.atan2(Math.sin(angle), Math.cos(angle));

/**
 * Gives the body weight. The rules start, stop and turn the player at once; the picture follows
 * within a tenth of a second, and leans into turns and starts. Nothing of it reaches the rules.
 */
export class Carriage {
  /** Speed over the ground as shown, in metres per second. */
  speed = 0;
  readonly #root: Object3D;
  readonly #body: Object3D;
  readonly #last = new Vector3();
  readonly #behind = new Vector3();
  readonly #up = new Vector3(0, 1, 0);
  #yaw = 0;
  #placed = false;
  #side = 0;
  #ahead = 0;

  /** The view moves `root`; `body` hangs in it. */
  constructor(root: Object3D, body: Object3D) {
    this.#root = root;
    this.#body = body;
  }

  /** Puts the body exactly where the rules have it. */
  reset(): void {
    this.#placed = false;
  }

  /** Returns whether the player was put somewhere else. */
  update(seconds: number, speed: number): boolean {
    const { position, rotation } = this.#root;
    const jumped = this.#placed && position.distanceTo(this.#last) > JUMP;
    if (!this.#placed || jumped) {
      this.#behind.set(0, 0, 0);
      this.#yaw = rotation.y;
      this.speed = speed;
      this.#side = this.#ahead = 0;
    } else if (seconds > 0) {
      const kept = left(seconds, CATCH_UP);
      const moved = position.clone().sub(this.#last);
      // The exact answer for a player who moved evenly since the last picture.
      const share = ((1 - kept) * CATCH_UP) / seconds;
      this.#behind.multiplyScalar(kept).addScaledVector(moved, -share);
      const before = this.speed;
      this.speed = speed + (before - speed) * kept;
      if (this.speed < 0.02 && speed === 0) this.speed = 0;

      const turn = shortest(rotation.y - this.#yaw) * (1 - left(seconds, TURN));
      this.#yaw += turn;
      const settle = 1 - left(seconds, LEAN);
      const side = clamp((turn / seconds) * this.speed * LEAN_SIDE, MOST_LEAN);
      const ahead = clamp(((this.speed - before) / seconds) * LEAN_AHEAD, MOST_LEAN);
      this.#side += (side - this.#side) * settle;
      this.#ahead += (ahead - this.#ahead) * settle;
    }
    this.#placed = true;
    this.#last.copy(position);

    this.#body.position.copy(this.#behind).applyAxisAngle(this.#up, -rotation.y);
    // The body faces +Z, so its left is +X, and leaning left turns it backwards around Z.
    this.#body.rotation.set(this.#ahead, shortest(this.#yaw - rotation.y), -this.#side, 'YXZ');
    return jumped;
  }
}
