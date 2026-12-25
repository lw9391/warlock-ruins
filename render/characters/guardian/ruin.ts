import { Quaternion, Vector3 } from 'three';
import { heave, within } from './pose.ts';

/** Seconds that a fall from a hovering hand takes until everything lies still. */
const TAKES = 2.6;
const GRAVITY = 11;
/** The stones come to rest as far apart as at rest in a whole hand, times this. */
const SCATTER = { apart: 1.34, about: 0.13, turns: 1.1, drifts: 0.25 };
/** A stone hops twice: shares of the height it fell from, with a most, and metres to slide after. */
const HOPS = { high: 0.13, most: 0.3, second: 0.3, slides: 0.45 };

/** Seconds in which a claw that was in the floor gets out of it. */
const RISES = 0.35;

interface Fallen {
  readonly from: Vector3;
  readonly fromTurn: Quaternion;
  readonly to: Vector3;
  readonly toTurn: Quaternion;
  readonly spin: Vector3;
  /** How deep it was in the floor when it began to fall: metres, never above 0. */
  sunk: number;
}
/** A stone of the ruin: where it lies in the whole thing, and its outermost points. */
export interface Rubble {
  readonly rest: Vector3;
  /** How it comes to lie, if not flat like a stone of the hand. */
  readonly lies?: Quaternion;
  readonly outline: readonly Vector3[];
}
interface Placed {
  readonly place: Vector3;
  readonly turn: Quaternion;
}

const UP = new Vector3(0, 1, 0);
const [ahead, corner, middle] = [new Vector3(), new Vector3(), new Vector3()];
const turn = new Quaternion();

/** Stones that nothing holds together any more: each falls, hops and lies on its own. */
export class Ruin {
  readonly #stones: readonly Rubble[];
  readonly #fallen: readonly Fallen[];
  readonly #seed: number;
  #share = 0;
  #time = 0;

  constructor(stones: readonly Rubble[], seed: number) {
    this.#stones = stones;
    this.#seed = seed;
    this.#fallen = stones.map(() => ({
      from: new Vector3(),
      fromTurn: new Quaternion(),
      to: new Vector3(),
      toTurn: new Quaternion(),
      spin: new Vector3(),
      sunk: 0,
    }));
  }

  /** The same chance for the same stone every time, from -1 to 1. */
  #chance(stone: number, what: number): number {
    const x = Math.sin(stone * 127.1 + what * 311.7 + this.#seed * 74.7) * 43758.5453;
    return 2 * (x - Math.floor(x)) - 1;
  }

  /** They fall from where they are now. `speed` is that of the whole. */
  begin(stones: readonly Placed[], speed: Vector3): void {
    const first = stones[0];
    const start = this.#stones[0];
    if (!first || !start) return;
    ahead.set(0, 0, 1).applyQuaternion(first.turn);
    const yaw = Math.hypot(ahead.x, ahead.z) > 0.2 ? Math.atan2(ahead.x, ahead.z) : 0;
    middle.copy(speed).clampLength(0, 5).multiplyScalar(SCATTER.drifts).add(first.place);
    const palmDown = corner.set(0, 1, 0).applyQuaternion(first.turn).y >= 0;
    stones.forEach(({ place, turn: now }, i) => {
      const [fallen, stone] = [this.#fallen[i], this.#stones[i]];
      if (!fallen || !stone) return;
      fallen.from.copy(place);
      fallen.fromTurn.copy(now);
      fallen.sunk = Math.min(0, this.#lowest(stone, place, now));
      const { to, toTurn, spin } = fallen;
      // Laid out like the hand it was, but pulled apart.
      to.copy(stone.rest).sub(start.rest).multiplyScalar(SCATTER.apart);
      if (!palmDown) to.x = -to.x;
      to.applyAxisAngle(UP, yaw).add(middle);
      const about = i === 0 ? 0 : SCATTER.about;
      to.x += about * this.#chance(i, 1);
      to.z += about * this.#chance(i, 2);
      toTurn.setFromAxisAngle(ahead.set(0, 0, 1), palmDown ? 0 : Math.PI);
      if (i > 2 && this.#chance(i, 3) > 0.3) {
        // Some roll onto their side.
        toTurn.multiply(
          turn.setFromAxisAngle(ahead, (Math.PI / 2) * Math.sign(this.#chance(i, 4))),
        );
      }
      if (stone.lies) toTurn.copy(stone.lies);
      const turned = yaw + (i === 0 ? 0.1 : 0.45) * this.#chance(i, 5);
      toTurn.premultiply(turn.setFromAxisAngle(UP, turned));
      to.y = 0;
      to.y = -this.#lowest(stone, to, toTurn);
      spin.set(this.#chance(i, 6), 0.3 * this.#chance(i, 7), this.#chance(i, 8));
      spin.multiplyScalar(i === 0 ? 0.3 : SCATTER.turns);
    });
  }

  /** Where everything is, `seconds` after the start of a fall that may take `length` seconds. */
  pose(seconds: number, length: number): void {
    const faster = length > 0 ? Math.max(1, TAKES / (length * 0.8)) : 1;
    this.#time = seconds * faster;
    this.#share = Math.min(1, this.#time / TAKES);
  }

  place(stone: number, place: Vector3, turned: Quaternion): void {
    const [fallen, rubble] = [this.#fallen[stone], this.#stones[stone]];
    if (!fallen || !rubble) return;
    const { from, fromTurn, to, toTurn, spin } = fallen;
    // The will lets go of the stones one after the other, the palm first.
    const time = Math.max(0, this.#time - 0.012 * stone);
    const high = Math.max(0, from.y - to.y);
    const lands = Math.sqrt((2 * high) / GRAVITY);
    const slid = within(0, lands + HOPS.slides, time);
    place.lerpVectors(from, to, 1 - (1 - slid) ** 2);
    const hop = Math.min(HOPS.most, HOPS.high * high + 0.03) * (1 + 0.4 * this.#chance(stone, 9));
    place.y = to.y + this.#height(time, lands, high, hop);
    if (from.y < to.y) place.y = from.y + (to.y - from.y) * heave(within(0, 0.4, time));
    const settles = heave(within(0, lands + 0.55, time));
    turned.slerpQuaternions(fromTurn, toTurn, settles);
    const wild = Math.sin(Math.PI * Math.min(1, settles)) * Math.min(1, high);
    const size = spin.length() * wild;
    if (size > 1e-4) {
      turned.premultiply(turn.setFromAxisAngle(ahead.copy(spin).normalize(), size));
    }
    // Whatever way it turns, no corner goes into the floor.
    const low = this.#lowest(rubble, place, turned);
    const may = fallen.sunk * (1 - heave(time / RISES));
    if (low < may) place.y += may - low;
  }

  #height(time: number, lands: number, high: number, hop: number): number {
    if (time < lands) return high - (GRAVITY / 2) * time ** 2;
    let since = time - lands;
    for (const size of [hop, hop * HOPS.second]) {
      const flight = 2 * Math.sqrt((2 * size) / GRAVITY);
      if (since < flight) return 4 * size * (since / flight) * (1 - since / flight);
      since -= flight;
    }
    return 0;
  }

  #lowest({ outline }: Rubble, place: Vector3, turned: Quaternion): number {
    let low = Infinity;
    for (const point of outline) low = Math.min(low, corner.copy(point).applyQuaternion(turned).y);
    return low + place.y;
  }

  /** How much of the fall is over. */
  get share(): number {
    return this.#share;
  }
}
