import { Vector3, type Quaternion } from 'three';

/** Seconds that the mask still hangs in the air after the cloth has let go of it. */
const HANGS = 0.2;
const WEIGHT = 9.8;
/** How much of its speed the mask keeps when it hits the floor, and when its back does. */
const BOUNCE = 0.22;
const BACK_BOUNCE = 0.28;
/** It tips over backwards, chin on the floor: 1/s² at a right angle, radians where it lies. */
const TIPS = 60;
const LIES = -1.36;
/** Metres per second with which it leaves the heap of cloth. */
const AHEAD = 0.42;
/** Slower than this, in radians per second, it does not bounce any more. */
const STILL = 0.6;
/** The points of the mask that can touch the floor, seen from its bone. */
const CORNERS = [
  [0, -0.28, 0.1],
  [0, 0.42, -0.02],
  [0.1, 0.33, -0.04],
  [-0.1, 0.33, -0.04],
  [0.13, 0.05, 0],
  [-0.13, 0.05, 0],
  [0, -0.03, 0.19],
  [0.1, -0.1, 0.01],
  [-0.1, -0.1, 0.01],
].map(([x = 0, y = 0, z = 0]) => new Vector3(x, y, z));
const CHIN = CORNERS[0] ?? new Vector3();

const corner = new Vector3();

/** How the mask falls: last of all, onto its chin, and then over onto its back. */
export class Fall {
  /** Metres that it has fallen, and gone ahead. */
  drop = 0;
  ahead = 0;
  /** Radians, nose down. */
  nod = 0;
  #speed = 0;
  #tips = 0;
  #touched = false;
  #landed = false;

  /**
   * `height` is how high the mask hung, and `turn` its turn now, with the nod. Returns the height
   * at which it is.
   */
  step(seconds: number, since: number, height: number, turn: Quaternion): number {
    const lowest = heightOn(turn);
    if (since > HANGS && !this.#landed) {
      this.#speed += WEIGHT * seconds;
      this.drop += this.#speed * seconds;
      this.ahead += AHEAD * seconds;
      this.nod += (-0.22 - this.nod) * (1 - Math.exp(-seconds / 0.12));
      if (height - this.drop <= lowest) {
        this.drop = height - lowest;
        this.#touched = true;
        if (this.#speed > 1) this.#speed *= -BOUNCE;
        else this.#landed = true;
      }
    }
    if (this.#touched) {
      // Like a pencil put on its tip: slowly at first.
      this.#tips -= TIPS * (0.25 + Math.sin(Math.min(1.4, Math.abs(this.nod)))) * seconds;
      this.nod += this.#tips * seconds;
      if (this.nod < LIES) {
        this.nod = LIES;
        this.#tips = Math.abs(this.#tips) < STILL ? 0 : -this.#tips * BACK_BOUNCE;
      }
    }
    return this.#landed ? lowest : Math.max(lowest, height - this.drop);
  }

  /** The chin stays where it is while the rest goes over: metres ahead that this moves the bone. */
  get swings(): number {
    const [sin, cos] = [Math.sin(this.nod), Math.cos(this.nod)];
    return this.#touched ? CHIN.z - (CHIN.z * cos + CHIN.y * sin) : 0;
  }
}

/** How high the bone of the mask is when its lowest corner touches the floor. */
function heightOn(turn: Quaternion): number {
  let lowest = 0;
  for (const point of CORNERS)
    lowest = Math.min(lowest, corner.copy(point).applyQuaternion(turn).y);
  return 0.006 - lowest;
}
