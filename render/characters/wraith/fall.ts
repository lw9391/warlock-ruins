import { Vector3, type Quaternion } from 'three';

/** Seconds that the mask still hangs in the air after the cloth has let go of it. */
const HANGS = 0.2;
const WEIGHT = 9.8;
/** How much of its speed the mask keeps when it hits the floor, and when its back does. */
const BOUNCE = 0.12;
const BACK_BOUNCE = 0.28;
/** It tips over backwards, chin on the floor: 1/s² at a right angle. */
const TIPS = 60;
/**
 * Radians where it comes to lie at first. It then settles, between two limits, until its chin and
 * its crown are as far from what is under them: radians per second for each metre of difference.
 */
const LIES = { first: -1.16, flat: -1.4, steep: -0.75, settles: 9 } as const;
/** Metres per second with which it leaves the heap of cloth. */
const AHEAD = 0.42;
/** The highest heap that carries it, in metres, and in how many seconds the cloth gives way. */
const HEAP = { most: 0.3, gives: 0.07 } as const;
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
const CROWN = CORNERS.slice(1, 4);

/** Metres between the middle of its plates and what it lies on. */
const THICK = 0.006;

const corner = new Vector3();

interface Lying {
  readonly place: Vector3;
  readonly turn: Quaternion;
}
type Heap = (x: number, z: number) => number;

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
  /** Metres that what it lies on is high. */
  #under = 0;
  #lies: number = LIES.first;

  /**
   * `height` is how high the mask hung, `mask` its place and its turn now, with the nod, and `heap`
   * says how high the cloth lies somewhere. Returns the height at which it is.
   */
  step(seconds: number, since: number, height: number, mask: Lying, heap: Heap): number {
    let [onFloor, onHeap] = [0, 0];
    // How high the bone would be if only the chin carried it, or only the crown.
    let [onChin, onCrown] = [0, 0];
    for (const point of CORNERS) {
      corner.copy(point).applyQuaternion(mask.turn);
      onFloor = Math.max(onFloor, THICK - corner.y);
      const under = Math.min(HEAP.most, heap(mask.place.x + corner.x, mask.place.z + corner.z));
      onHeap = Math.max(onHeap, under - corner.y);
      const carried = Math.max(THICK, under) - corner.y;
      if (point === CHIN) onChin = carried;
      else if (CROWN.includes(point)) onCrown = Math.max(onCrown, carried);
    }
    // Cloth gives way, so the mask neither jumps when a fold comes under it nor lies hard.
    const under = Math.max(0, onHeap - onFloor);
    this.#under += (under - this.#under) * (1 - Math.exp(-seconds / HEAP.gives));
    const lowest = onFloor + this.#under;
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
      const settled = this.#lies + (onCrown - onChin) * LIES.settles * seconds;
      this.#lies = Math.min(LIES.steep, Math.max(LIES.flat, settled));
      // Like a pencil put on its tip: slowly at first.
      this.#tips -= TIPS * (0.25 + Math.sin(Math.min(1.4, Math.abs(this.nod)))) * seconds;
      this.nod += this.#tips * seconds;
      if (this.nod < this.#lies) {
        this.nod = this.#lies;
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
