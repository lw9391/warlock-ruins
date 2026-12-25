import { Vector3 } from 'three';
import type { Gait } from './gait.ts';
import type { PawTarget } from './leg.ts';
import { smooth } from '../curves.ts';

/** What the paws have to know about the body in this moment. */
export interface Ground {
  readonly gait: Gait;
  /** Metres that the body goes ahead in one second. */
  readonly speed: number;
  /** Radians that it turns to the left in one second. */
  readonly turning: number;
  /** Where the tip of each paw would stand under the body, seen from the root. */
  readonly under: readonly Vector3[];
  /** Seconds that a step takes when the body does not go anywhere. */
  readonly stepTime: number;
  /** How many paws may be in the air at once then. */
  readonly stepsAtOnce: number;
  /** While true no paw lifts by itself, because the body holds them (crouch, leap, death). */
  readonly held: boolean;
}

interface Paw extends PawTarget {
  carries: boolean;
  /** From 0 to 1 while it swings. */
  swing: number;
  /** Whether it knows already where it goes. */
  aimed: boolean;
  /** Where in the cycle it was lifted, or undefined when it steps by the clock. */
  liftedAt: number | undefined;
  readonly from: Vector3;
  /** Where it will land, how far it overshoots, and how high it goes, as a share. */
  readonly to: Vector3;
  toYaw: number;
  drift: number;
  high: number;
  fromYaw: number;
  fromRoll: number;
  fromFold: number;
  /** Speed at which it still slides after a leap, in metres per second. */
  slide: number;
  /** Whether it comes down from a leap, and does not step. */
  lands: boolean;
  /** Seconds that a step by the clock takes, when it is not the usual time. */
  time: number | undefined;
  /** Whether its leg hardly reaches it any more. */
  strained: boolean;
  /** 0 in the air, 1 when it carries its full share. */
  load: number;
}

/** Below this speed, in metres per second, the body stands, and steps only to stand well. */
const STANDING = 0.12;
/** Metres from its good place at which a standing paw steps. */
const OUT_OF_PLACE = 0.055;
/** Metres that a paw counts as out of place for each radian that it points astray. */
const YAW_COUNTS = 0.12;
/** Far out of place, as after a hard stop, it steps in this share of the time, two paws at once. */
const HURRY = { from: 0.13, time: 0.6, atOnce: 2 };
/** Hind paws push: they land and lift further behind than evenly around the hip, in metres. */
const PUSHES_BACK = { walk: 0.03, trot: 0.05, gallop: 0.09 };
/** Metres that a carrying paw may trail behind its good place before it has to lift. */
const TRAILS_MOST = 0.42;
/** The same to the side. */
const ASIDE_MOST = 0.32;
/** The furthest that a paw is set ahead of its good place. */
const AHEAD_MOST = 0.36;
/** The share of the swing in which a paw can still be lifted in step with the others. */
const LATEST_LIFT = 0.5;
/** The share of its time on the ground before which it cannot, when it is pulled away. */
const EARLIEST_LIFT = 0.4;
/** Later, or when it was pulled away too early, it catches up in this time, in seconds. */
const CATCH_UP = 0.13;
/** The quickest swing, in seconds, when the gait changes under a paw that is in the air. */
const QUICKEST = 0.07;
/** A paw in the air changes its mind about where to land in this time, in seconds. */
const AIMS_TIME = 0.03;
/** Radians that a paw stands on its toes just before it lifts. */
const PUSH = 0.85;
/** The share of its time on the ground after which the heel rises. */
const HEEL_RISES = 0.72;
/** Radians that the heel opens from the middle of that time on, so that the leg stretches out. */
const HEEL_OPENS = 0.5;
const OPENS_FROM = 0.3;
/** Steps by the clock are lower than those of a walk. */
const LOW_STEP = 0.7;
/** Radians that wrist and heel fold in the middle of a swing. */
const FOLD = { walk: 0.9, trot: 1.15, gallop: 1.5 };
const HEEL_FOLD = { walk: -0.2, trot: -0.35, gallop: -0.95 };
/** Radians that a paw is turned at most when it lands in a curve. */
const TURNED_MOST = 0.8;
/** How far a paw goes on with the ground when it lifts, and comes back with it when it lands: the
 * share of the way that the body makes meanwhile, and metres. */
const WITH_GROUND = { share: 0.45, most: 0.5 };
const LOAD_TIME = 0.035;
const SLIDE_TIME = 0.09;

const isFront = (leg: number): boolean => leg < 2;

/**
 * Where every paw is. A paw that carries is left where it landed while the ground passes below the
 * body; one that swings flies from where it lifted to where it will be needed next. Everything is
 * kept as seen from the root, and moved by hand when the root moves.
 */
export class Paws {
  readonly #paws: readonly Paw[];
  /** Cycles of the gait since the start, of which only the part after the point matters. */
  #cycle = 0;

  constructor(places: readonly Vector3[]) {
    this.#paws = places.map((place) => ({
      tip: place.clone(),
      yaw: 0,
      roll: 0,
      limp: 0,
      fold: 0,
      carries: true,
      swing: 0,
      aimed: false,
      liftedAt: undefined,
      from: new Vector3(),
      to: new Vector3(),
      toYaw: 0,
      drift: 0,
      high: 1,
      fromYaw: 0,
      fromRoll: 0,
      fromFold: 0,
      slide: 0,
      lands: false,
      time: undefined,
      strained: false,
      load: 1,
    }));
  }

  get all(): readonly Readonly<Paw>[] {
    return this.#paws;
  }

  /** The share of its cycle that a leg has done since its paw should have landed. */
  phase(leg: number, gait: Gait): number {
    const phase = (this.#cycle - (gait.lands[leg] ?? 0)) % 1;
    return phase < 0 ? phase + 1 : phase;
  }

  /** The root has turned to the left: the ground turns the other way below it. */
  turnGround(angle: number): void {
    for (const paw of this.#paws) {
      if (!paw.carries) continue;
      paw.tip.applyAxisAngle(UP, -angle);
      paw.yaw -= angle;
    }
  }

  advance(seconds: number, ground: Ground): void {
    const { gait, speed } = ground;
    const moving = Math.abs(speed) > STANDING;
    this.#cycle = (this.#cycle + (moving ? gait.pace * seconds : 0)) % 1;
    let inTheAir = this.#paws.filter((paw) => !paw.carries).length;
    this.#paws.forEach((paw, leg) => {
      if (paw.carries) {
        paw.tip.z += (paw.slide - speed) * seconds;
        paw.slide *= Math.exp(-seconds / SLIDE_TIME);
      }
      const phase = this.phase(leg, gait);
      const duty = isFront(leg) ? gait.duty.front : gait.duty.hind;
      if (paw.carries && !ground.held) {
        if (moving) this.#liftInStep(paw, leg, phase, duty, ground);
        else {
          const away = this.#outOfPlace(paw, leg, ground);
          const hurries = away > HURRY.from;
          const atOnce = hurries ? Math.max(HURRY.atOnce, ground.stepsAtOnce) : ground.stepsAtOnce;
          if (away > OUT_OF_PLACE && inTheAir < atOnce && this.#isFurthest(away, ground)) {
            lift(paw, undefined);
            if (hurries) paw.time = ground.stepTime * HURRY.time;
            inTheAir += 1;
          }
        }
      }
      if (paw.carries)
        this.#stand(paw, isFront(leg) ? 0 : HEEL_OPENS, moving ? phase / duty : 0, seconds);
      else this.#swing(paw, leg, seconds, phase, ground, moving);
      const load = paw.carries ? 1 : 0;
      paw.load = load + (paw.load - load) * Math.exp(-seconds / LOAD_TIME);
    });
  }

  /** Says whether the leg hardly reached its paw in the last picture. */
  strain(leg: number, strained: boolean): void {
    const paw = this.#paws[leg];
    if (paw) paw.strained = strained;
  }

  /** Lifts or drops nothing, but says where the ground is again after the body flew. */
  land(leg: number, tip: Vector3, yaw: number, roll: number, seconds: number, slide: number): void {
    const paw = this.#paws[leg];
    if (!paw) return;
    paw.tip.copy(tip);
    paw.yaw = yaw;
    paw.roll = roll;
    lift(paw, undefined);
    paw.lands = true;
    paw.time = seconds;
    paw.slide = slide;
  }

  #liftInStep(paw: Paw, leg: number, phase: number, duty: number, ground: Ground): void {
    const place = ground.under[leg];
    if (!place) return;
    const due = phase >= duty;
    const trails = (place.z - paw.tip.z) * Math.sign(ground.speed) > TRAILS_MOST;
    const aside = Math.abs(place.x - paw.tip.x) > ASIDE_MOST;
    if (!due && !trails && !aside && !paw.strained) return;
    const inStep = phase > duty * EARLIEST_LIFT && phase < duty + (1 - duty) * LATEST_LIFT;
    lift(paw, inStep ? phase : undefined);
  }

  /** Metres from where a paw would stand well, 0 for one that swings. */
  #outOfPlace(paw: Paw, leg: number, ground: Ground): number {
    const place = ground.under[leg];
    if (!paw.carries || !place) return 0;
    return Math.hypot(paw.tip.x - place.x, paw.tip.z - place.z) + Math.abs(paw.yaw) * YAW_COUNTS;
  }

  #isFurthest(away: number, ground: Ground): boolean {
    return this.#paws.every((paw, leg) => this.#outOfPlace(paw, leg, ground) <= away);
  }

  /** `done` is the share of its time on the ground that has gone. */
  #stand(paw: Paw, opens: number, done: number, seconds: number): void {
    paw.tip.y = 0;
    paw.limp = 0;
    const push = done <= 1 ? smooth(HEEL_RISES, 1.05, done) : undefined;
    const fold = done <= 1 ? opens * smooth(OPENS_FROM, 1, done) : 0;
    paw.fold = fold + (paw.fold - fold) * Math.exp(-seconds / LOAD_TIME);
    if (push !== undefined) paw.roll = PUSH * push;
  }

  #swing(
    paw: Paw,
    leg: number,
    seconds: number,
    phase: number,
    ground: Ground,
    moving: boolean,
  ): void {
    const { gait, speed, turning } = ground;
    const { liftedAt } = paw;
    const inStep = moving && liftedAt !== undefined;
    const time = paw.time ?? (moving ? CATCH_UP : ground.stepTime);
    const share = seconds / time;
    if (inStep) {
      // From where it was lifted to the start of the next cycle.
      const done = phase < liftedAt ? 1 : (phase - liftedAt) / (1 - liftedAt);
      paw.swing = Math.max(paw.swing, Math.min(done, paw.swing + seconds / QUICKEST));
    } else paw.swing = Math.min(1, paw.swing + share);

    const place = ground.under[leg];
    if (!place) return;
    const front = isFront(leg);
    const duty = front ? gait.duty.front : gait.duty.hind;
    // It lands as far ahead as the body moves in half of the time that it will carry.
    const half = moving && gait.pace > 0 ? duty / gait.pace / 2 : 0;
    const ahead = Math.max(-AHEAD_MOST, Math.min(AHEAD_MOST, speed * half));
    const back = front
      ? 0
      : gait.walk * PUSHES_BACK.walk +
        gait.trot * PUSHES_BACK.trot +
        gait.gallop * PUSHES_BACK.gallop;
    const bend = Math.max(-TURNED_MOST, Math.min(TURNED_MOST, turning * half));
    const [sin, cos] = [Math.sin(bend), Math.cos(bend)];
    const toX = place.x * cos + place.z * sin + Math.sin(bend / 2) * ahead;
    const toZ = place.z * cos - place.x * sin + Math.cos(bend / 2) * ahead - (moving ? back : 0);

    const swingTime = inStep ? (1 - duty) / Math.max(gait.pace, 0.01) : 0;
    const { share: goes, most } = WITH_GROUND;
    const drift = Math.max(-most, Math.min(most, speed * swingTime * goes));
    const high = inStep ? 1 : paw.lands ? 0 : LOW_STEP;
    // When the way changes while it is in the air, it does not jump to the new one.
    const aims = paw.aimed ? 1 - Math.exp(-seconds / AIMS_TIME) : 1;
    paw.aimed = true;
    paw.to.x += (toX - paw.to.x) * aims;
    paw.to.z += (toZ - paw.to.z) * aims;
    paw.toYaw += (bend - paw.toYaw) * aims;
    paw.drift += (drift - paw.drift) * aims;
    paw.high += (high - paw.high) * aims;

    const s = paw.swing;
    // At both ends the paw moves with the ground, so that it neither drags nor stamps.
    const [a, b, c, d] = hermite(s);
    paw.tip.x = a * paw.from.x + b * paw.to.x;
    paw.tip.z = a * paw.from.z + b * paw.to.z - (c + d) * paw.drift;
    const height = (front ? gait.lift.front : gait.lift.hind) * paw.high;
    // Up quickly, down gently.
    const arc = Math.sin(Math.PI * Math.pow(s, front ? 0.8 : 0.72));
    paw.tip.y = paw.from.y * (1 - smooth(0, 1, s)) + height * arc;
    paw.yaw = paw.fromYaw * (1 - b) + paw.toYaw * b;
    const folded = Math.sin(Math.PI * Math.pow(s, 0.65));
    const fold = front ? FOLD : HEEL_FOLD;
    paw.fold =
      paw.fromFold * (1 - smooth(0, 0.35, s)) +
      folded *
        paw.high *
        (gait.walk * fold.walk + gait.trot * fold.trot + gait.gallop * fold.gallop);
    paw.roll = paw.fromRoll * (1 - smooth(0, 0.85, s));
    paw.limp = 0.9 * Math.sin(Math.PI * Math.min(1, s * 1.05)) ** 0.7;
    if (s < 1) return;
    paw.carries = true;
    paw.tip.y = 0;
    paw.time = undefined;
    paw.lands = false;
  }
}

const UP = new Vector3(0, 1, 0);

function lift(paw: Paw, phase: number | undefined): void {
  paw.carries = false;
  paw.swing = 0;
  paw.aimed = false;
  paw.liftedAt = phase;
  paw.from.copy(paw.tip);
  paw.fromYaw = paw.yaw;
  paw.fromRoll = paw.roll;
  paw.fromFold = paw.fold;
}

/** Weights of a smooth curve: its start, its end, and its speed at both. */
function hermite(t: number): readonly [number, number, number, number] {
  const [t2, t3] = [t * t, t * t * t];
  return [2 * t3 - 3 * t2 + 1, 3 * t2 - 2 * t3, t3 - 2 * t2 + t, t3 - t2];
}
