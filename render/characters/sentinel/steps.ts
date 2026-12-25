import { Vector3 } from 'three';
import { mixed, read, smooth } from '../beast/gait.ts';

/** What the feet have to know about the body in this moment. */
export interface Ground {
  /** Metres that the body goes ahead in a second, and radians that it turns to the left. */
  readonly speed: number;
  readonly turning: number;
  /** The same without their jumps: with these the steps are planned. */
  readonly pace: number;
  readonly bends: number;
  /** Metres that the hips are ahead of their place. */
  readonly lead: number;
  /** Where each foot would stand under the body, left first, seen from the root. */
  readonly under: readonly [Vector3, Vector3];
  /** Seconds of a step that is not part of walking, and of the wait between two of them. */
  readonly stepTime: number;
  readonly wait: number;
  /** While true no foot is lifted, and one in the air comes down at once. */
  readonly held: boolean;
}

export interface Foot {
  /** The point of the ground below the ankle, or above which the foot swings. */
  readonly spot: Vector3;
  /** Radians that it points to the left. */
  yaw: number;
  /** Radians that it is raised on its toes; less than 0 on its heel. */
  roll: number;
  carries: boolean;
  /** From 0 to 1 while it swings. */
  swing: number;
  /** Seconds that this swing takes in all. */
  time: number;
  /** Where it is going, on the ground. */
  readonly to: Vector3;
  /** From 0 to 1: how much of its way it has done. */
  way: number;
  /** How it was rolled when it was lifted. */
  fromRoll: number;
  /** Metres that it is lifted, and radians that its toes are raised. */
  high: number;
  toes: number;
}

/** Metres that one step covers at a speed in metres per second. Heavy legs take long steps. */
const STEPS = [
  [0, 0.3],
  [0.4, 0.48],
  [0.75, 0.66],
  [1.5, 0.95],
  [2.5, 1.15],
] as const;
/** The share of a step in which the foot is in the air; in the rest the weight goes over. */
const SWINGS = 0.58;
/** How long each foot is in the air against the other, left first. The left leg has the shield to
 * carry and comes slower, so that the walk is not the even beat of a march. */
const HAULS = [1.1, 0.9] as const;
/** The share of a swing after which the body already falls towards the foot that comes down. */
const COMES_OVER = 0.72;
const LONGEST_SWING = 0.55;
const QUICKEST = 0.1;
/** Seconds of a swing that has to come down now. */
const HURRIED = 0.16;
/** Below this speed it does not walk. */
const STANDS = 0.06;
/** Metres that a standing foot may be out of place, and how much a radian of turning counts. */
const OUT_OF_PLACE = 0.085;
const YAW_COUNTS = 0.24;
/** Seconds in which the weight goes over before the first step from standing. */
const GATHERS = 0.13;
/** Metres that a foot is lifted: when walking, and when it stamps on the spot. */
const LIFT = { walk: 0.13, stamp: 0.075 };
/** The furthest from its place that a foot is set down, in metres, and turned, in radians. */
const AHEAD_MOST = 0.55;
const TURNED_MOST = 0.75;
/** Metres from the middle of the body at which it is set down at least. */
const APART_LEAST = 0.25;
/** Seconds in which a foot in the air follows a change of mind. */
const CHANGES = 0.05;
/** Radians that a leg can be twisted in its hip. */
const TWISTED_MOST = 1.15;
/** Of the way that the body goes over a foot, the share that the foot is set down ahead of it. */
const LANDS_AHEAD = 0.4;
/** Metres behind the body at which a foot has to leave the ground whatever the other one does. */
const TRAILS_MOST = 0.86;
/** The first step from standing is quicker: the other foot is not ahead yet. */
const FIRST = 0.75;
/** Radians that the heel is raised before the foot leaves the ground, and between which distances
 * behind the body, in metres; and radians that the toes are raised before it lands. */
const PEELS = { most: 0.78, from: 0.22, until: 0.78, time: 0.03 };
const TOES_UP = 0.16;

const wrap = (angle: number): number => angle - 2 * Math.PI * Math.round(angle / (2 * Math.PI));

/**
 * Both feet. One that carries stays where it was set down while the ground passes below the body;
 * then the weight goes over to it, and only then the other one is hauled to where it will be needed.
 * Never are both in the air. Everything is kept as seen from the root.
 */
export class Steps {
  readonly feet: readonly [Foot, Foot];
  /** Which foot has stepped last. */
  #last: 0 | 1 = 1;
  /** Seconds until the next one may be lifted. */
  #rest = 0;
  /** The next step is the first one from standing. */
  #starts = false;
  /** Seconds since anything stepped. */
  #still = 1;
  readonly #wanted = new Vector3();

  constructor(places: readonly [Vector3, Vector3]) {
    this.feet = [newFoot(places[0]), newFoot(places[1])];
  }

  /** The foot that is in the air, or undefined. */
  get lifted(): Foot | undefined {
    return this.feet.find(({ carries }) => !carries);
  }

  /** From 0 to 1: how far it is from one landing to the next, while it walks. */
  phase({ pace }: Ground): number {
    const { step, swing, wait: waits } = timing(pace);
    const lifted = this.lifted;
    return lifted
      ? (waits + lifted.swing * swing) / step
      : Math.max(0, Math.min(1, 1 - this.#rest / Math.max(waits, 1e-3))) * (waits / step);
  }

  /** Which leg carries or is about to: 1 is the left, -1 the right, 0 both alike. */
  get weight(): number {
    const [left, right] = this.feet;
    if (!left.carries) return left.swing < COMES_OVER ? -1 : 1;
    if (!right.carries) return right.swing < COMES_OVER ? 1 : -1;
    // Between two steps the weight goes over to the foot that has just landed.
    return this.#still < 0.35 ? (this.#last === 0 ? 1 : -1) : 0;
  }

  /** `landed` is told how hard a foot comes down, from 0 to about 1. */
  advance(seconds: number, ground: Ground, landed: (strength: number, foot: number) => void): void {
    const { pace } = ground;
    for (const foot of this.feet) passBelow(foot, seconds, ground.speed, ground.turning);
    this.#rest -= seconds;
    this.#still += seconds;
    const walks = Math.abs(ground.speed) > STANDS;
    // It may have been slower when the last foot came down.
    if (walks) this.#rest = Math.min(this.#rest, timing(pace).wait);
    if (!this.lifted && !ground.held) this.#liftNext(ground, walks);
    this.feet.forEach((foot, i) => {
      if (foot.carries) {
        const peeled = PEELS.most * smooth(PEELS.from, PEELS.until, ground.lead - foot.spot.z);
        foot.roll += (peeled - foot.roll) * (1 - Math.exp(-seconds / PEELS.time));
        return;
      }
      // It may have been lifted when the body was still slower.
      if (walks) foot.time = Math.min(foot.time, timing(pace).swing * HAULS[i as 0 | 1]);
      const late = ground.lead - this.feet[(1 - i) as 0 | 1].spot.z > TRAILS_MOST;
      if (ground.held || late) foot.time = Math.min(foot.time, HURRIED);
      foot.swing += seconds / foot.time;
      const done = foot.swing >= 1;
      this.#fly(seconds, foot, i as 0 | 1, ground, walks);
      if (!done) return;
      foot.carries = true;
      foot.roll = 0;
      foot.spot.y = 0;
      this.#last = i as 0 | 1;
      this.#still = 0;
      this.#rest = walks ? timing(pace).wait : ground.wait;
      landed(foot.high / LIFT.walk, i);
    });
  }

  #liftNext(ground: Ground, walks: boolean): void {
    const [left, right] = [0, 1].map((i) => this.#astray(i as 0 | 1, ground)) as [number, number];
    const other = this.#last === 0 ? 1 : 0;
    const trails = (i: 0 | 1): boolean => ground.lead - this.feet[i].spot.z > TRAILS_MOST;
    const next = walks
      ? trails(this.#last) && !trails(other)
        ? this.#last
        : other
      : left > right
        ? 0
        : 1;
    if (!walks && Math.max(left, right) < OUT_OF_PLACE) return;
    const foot = this.feet[next];
    // From standing the weight has to go over first.
    if (this.#still > GATHERS * 3) {
      this.#still = 0;
      this.#starts = true;
      this.#rest = Math.min(GATHERS, ground.stepTime / 2);
      this.#last = next === 0 ? 1 : 0;
    }
    if (this.#rest > 0 && !(walks && trails(next))) return;
    foot.carries = false;
    foot.swing = 0;
    foot.time = Math.max(
      QUICKEST,
      walks
        ? timing(ground.pace).swing * HAULS[next] * (this.#starts ? FIRST : 1)
        : ground.stepTime,
    );
    this.#starts = false;
    foot.way = 0;
    foot.fromRoll = foot.roll;
    foot.toes = walks ? TOES_UP : TOES_UP / 3;
    foot.high = mixed(
      LIFT.stamp,
      LIFT.walk,
      walks ? smooth(0.1, 1.2, ground.pace) : smooth(0.1, 0.4, Math.max(left, right)),
    );
  }

  /** How badly a foot stands, in metres. */
  #astray(i: 0 | 1, { under }: Ground): number {
    const foot = this.feet[i];
    return (
      Math.hypot(foot.spot.x - under[i].x, foot.spot.z - under[i].z) +
      Math.abs(foot.yaw) * YAW_COUNTS
    );
  }

  #fly(seconds: number, foot: Foot, i: 0 | 1, ground: Ground, walks: boolean): void {
    const s = Math.min(1, foot.swing);
    const { pace: speed, bends: turning, under } = ground;
    const { step, swing } = timing(speed);
    // Where it will be needed: in the middle of the time that it is going to carry.
    const left = (1 - s) * foot.time;
    const carries = walks ? 2 * step - swing * HAULS[i] : foot.time + ground.wait;
    const turned = turning * left;
    const beyond = Math.max(-TURNED_MOST, Math.min(TURNED_MOST, (turning * carries) / 2));
    const ahead = Math.max(-AHEAD_MOST, Math.min(AHEAD_MOST, speed * carries * LANDS_AHEAD));
    const [sin, cos] = [Math.sin(turned + beyond), Math.cos(turned + beyond)];
    const { x, z } = under[i];
    this.#wanted.set(
      x * cos + (z + ahead) * sin + speed * left * Math.sin(turned / 2),
      0,
      (z + ahead) * cos - x * sin + speed * left * Math.cos(turned / 2),
    );
    // In a curve it would be set down before the other one, and both shins would cross.
    const side = i === 0 ? 1 : -1;
    this.#wanted.x = side * Math.max(side * this.#wanted.x, APART_LEAST);
    if (foot.way === 0) foot.to.copy(this.#wanted);
    else foot.to.lerp(this.#wanted, 1 - Math.exp(-seconds / CHANGES));
    // Where it is going may change on the way. It takes that share of what is left which this moment
    // is of the rest of the swing, so it arrives there without a jump.
    const way = smooth(0.06, 0.94, s);
    const share = way >= 1 ? 1 : (way - foot.way) / (1 - foot.way);
    foot.way = way;
    foot.spot.setY(0).lerp(foot.to, share);
    // Slowly off the ground, and down like a stone.
    const falls = Math.max(0, (s - 0.62) / 0.38);
    foot.spot.y = foot.high * smooth(0, 0.5, s) * (1 - falls * falls * falls * 0.55 - falls * 0.45);
    foot.yaw += wrap(turned + beyond - foot.yaw) * share;
    foot.roll =
      foot.fromRoll * (1 - smooth(0.05, 0.45, s)) -
      foot.toes * Math.sin(Math.PI * smooth(0.35, 1, s));
  }
}

/** Seconds from one landing to the next, and of the swing and the wait in it. */
function timing(speed: number): Readonly<Record<'step' | 'swing' | 'wait', number>> {
  const v = Math.max(Math.abs(speed), STANDS);
  const step = read(STEPS, v) / v;
  const swing = Math.min(LONGEST_SWING, step * SWINGS);
  return { step, swing, wait: step - swing };
}

function newFoot(place: Vector3): Foot {
  return {
    spot: place.clone().setY(0),
    ...{ yaw: 0, roll: 0, carries: true, swing: 0, time: 1 },
    to: new Vector3(),
    ...{ way: 0, fromRoll: 0, high: 0, toes: 0 },
  };
}

/** The body goes on and turns; what lies on the ground stays. */
function passBelow(foot: Foot, seconds: number, speed: number, turning: number): void {
  const angle = -turning * seconds;
  const [sin, cos] = [Math.sin(angle), Math.cos(angle)];
  // On average it goes where it points halfway through the turn.
  const [aside, ahead] = [
    Math.sin(angle / 2) * speed * seconds,
    Math.cos(angle / 2) * speed * seconds,
  ];
  for (const place of [foot.spot, foot.to]) {
    const { x, y, z } = place;
    place.set(x * cos + z * sin - aside, y, z * cos - x * sin - ahead);
  }
  // Swung round faster than it can step, it grinds round on the spot.
  foot.yaw = Math.max(-TWISTED_MOST, Math.min(TWISTED_MOST, wrap(foot.yaw + angle)));
}
