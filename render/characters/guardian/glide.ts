import { Quaternion, Vector3 } from 'three';
import { copyPose, nearest, newPose, type HandPose } from './pose.ts';

/**
 * Lets a hand glide from one act into the next. When the act changes, the hand is somewhere else and
 * moves otherwise than the new act wants. That difference is kept, and shrinks to nothing within a
 * given time without a jerk, so that nothing jumps and the hand is exactly on its new way from then
 * on. The curve is known beforehand, so it is the same at any frame rate.
 */
export class Glide {
  /** Difference and its speed at the start: place, turn, fingers. */
  readonly #start = new Float64Array(6 + 20);
  readonly #speed = new Float64Array(6 + 20);
  #time = 1;
  #passed = 1;

  stop(): void {
    this.#passed = this.#time;
  }

  /**
   * From now on `now` with the speed that led from `before` to it in `seconds` turns into `wanted`,
   * which has come from `wantedBefore` in the same time.
   */
  begin(
    [before, now]: readonly [HandPose, HandPose],
    [wantedBefore, wanted]: readonly [HandPose, HandPose],
    seconds: number,
    time: number,
  ): void {
    this.#time = Math.max(1e-3, time);
    this.#passed = 0;
    difference(now, wanted, this.#start);
    difference(before, wantedBefore, this.#speed);
    // The short way round for both of them.
    for (let i = 0; i < this.#start.length; i++) {
      const [at, was] = [this.#start[i] ?? 0, this.#speed[i] ?? 0];
      this.#speed[i] = seconds > 0 ? (at - was) / seconds : 0;
    }
    for (let i = 0; i < 6; i++) {
      const most = i === 0 ? FASTEST.around : i < 3 ? FASTEST.place : FASTEST.turn;
      this.#speed[i] = Math.max(-most, Math.min(most, this.#speed[i] ?? 0));
    }
  }

  /** Adds what is left of the difference to a pose. */
  add(seconds: number, pose: HandPose): void {
    this.#passed = Math.min(this.#time, this.#passed + seconds);
    if (this.#passed >= this.#time) return;
    const [T, t] = [this.#time, this.#passed];
    const left = (i: number): number => {
      const [x, v] = [this.#start[i] ?? 0, this.#speed[i] ?? 0];
      const a = -(6 * v * T + 12 * x) / (2 * T ** 5);
      const b = (16 * v * T + 30 * x) / (2 * T ** 4);
      const c = -(12 * v * T + 20 * x) / (2 * T ** 3);
      return a * t ** 5 + b * t ** 4 + c * t ** 3 + v * t + x;
    };
    pose.place.x += left(0);
    pose.place.y += left(1);
    pose.place.z += left(2);
    axis.set(left(3), left(4), left(5));
    const angle = axis.length();
    if (angle > 1e-6) pose.turn.premultiply(turn.setFromAxisAngle(axis.divideScalar(angle), angle));
    for (let i = 0; i < 20; i++) pose.fingers[i] = (pose.fingers[i] ?? 0) + left(6 + i);
  }
}

/** Faster than this nothing goes on by itself: metres and radians in a second. */
const FASTEST = { around: 1.8, place: 9, turn: 7 };
const axis = new Vector3();
const turn = new Quaternion();

/** What has to be added to `b` to get `a`. Turns are given as an axis times an angle. */
function difference(a: HandPose, b: HandPose, to: Float64Array): void {
  axis.copy(a.place).sub(b.place);
  axis.setX(nearest(axis.x, 0)).toArray(to, 0);
  turn.copy(b.turn).invert().premultiply(a.turn);
  if (turn.w < 0) turn.set(-turn.x, -turn.y, -turn.z, -turn.w);
  const sin = Math.hypot(turn.x, turn.y, turn.z);
  const angle = 2 * Math.atan2(sin, turn.w);
  axis.set(turn.x, turn.y, turn.z).multiplyScalar(sin > 1e-9 ? angle / sin : 2);
  axis.toArray(to, 3);
  a.fingers.forEach((value, i) => (to[6 + i] = value - (b.fingers[i] ?? 0)));
}

/** Two poses that take turns: the present one and the one before. */
export class Two {
  now = newPose();
  before = newPose();

  push(pose: HandPose): void {
    [this.now, this.before] = [this.before, this.now];
    copyPose(pose, this.now);
  }
}
