import { Color, Group, Vector3, type Object3D, type Texture } from 'three';
import { PALETTE } from '../../palette.ts';
import { swing, type Spring } from '../../heroes/spring.ts';
import { gaitAt, LEGS, type Gait, type PerLeg } from './gait.ts';
import { freePaw, type FreePaw } from './leap.ts';
import { Leg, type PawTarget } from './leg.ts';
import { Paws } from './paws.ts';
import {
  PACE,
  postureOf,
  type BeastPhase,
  type BeastState,
  type Posture,
  type Trait,
} from './posture.ts';
import { Rig, type Side } from './rig.ts';
import { Tail } from './tail.ts';
import { Trunk } from './trunk.ts';
import { smooth, wrapped } from '../curves.ts';

const DANGER = new Color(PALETTE.danger);
/** Brighter than white, so that the glow of the picture catches it. */
const EYES_BRIGHT = 0.5;
/** The longest step in which the movement is worked out, in seconds. */
const STEP = 1 / 60;
/** After a longer pause than this the animal goes on from where it was. */
const LONGEST_PAUSE = 0.25;
const TRAIT_DAMPING = 0.9;
/** The body is heavy: when the speed changes, it goes on for a moment as it did. */
const SURGE = { pace: 9.5, damping: 0.8, most: 0.2 };
/** Seconds after which the gait has mostly followed the speed, and the lean the turning. */
const GAIT_TIME = 0.09;
const TURN_TIME = 0.08;
/** Seconds in which the body takes up the beat of the legs, or leaves it. */
const GOING_TIME = 0.07;
/** How far the paws go along with a body that is pushed out of its place. */
const PAWS_FOLLOW = { ahead: 1.15, aside: 1.15 };
/** Metres that standing paws are ahead of or behind each other, so that it does not stand like a table. */
const STANCE = [0.035, -0.05, -0.075, 0.065] as const;
/** The hind paws tread on the spot before the leap: steps in a second, metres. */
const TREAD = { pace: 3.4, high: 0.045, from: 0.18, until: 0.86, sway: 0.03, turn: 0.09 };
/** Metres that a shoulder blade rises above the back under load. */
const BLADE_UP = { going: 0.035, crouching: 0.045 };
/** Each kind of leg comes down in its own time after a leap, and slides on. */
const LANDING = { front: 0.05, hind: 0.17, slide: 2.6, hindSlide: 0.9 };
/** After a hop all paws are down already. */
const HOP_LANDING = 0.05;
const STEP_TIME: Partial<Record<BeastPhase, number>> = {
  windup: 0.16,
  stagger: 0.15,
  recover: 0.2,
};
const CALM_STEP = 0.3;

/** A phase in which the paws do not step by themselves. */
const holds = (phase: BeastPhase): boolean =>
  phase === 'strike' || phase === 'dodge' || phase === 'dead';
const kindOf = (leg: number): 'front' | 'hind' => (leg < 2 ? 'front' : 'hind');

/**
 * The Jaguar Husk. No clips: every picture is worked out from what the rules say, so any length of a
 * phase, any speed and any curve look right. Paws that carry stay where they landed; the trunk moves
 * with the gait; the legs join both; tail, neck and belly follow late.
 */
export class Beast {
  readonly root = new Group();
  readonly textures: readonly Texture[];
  readonly #rig: Rig;
  readonly #legs: readonly Leg[];
  readonly #trunk: Trunk;
  #tail: Tail;
  #paws: Paws;
  readonly #eyes: Color;
  readonly #twin: () => Beast;
  readonly #traits = new Map<Trait, Spring>();
  readonly #under: readonly Vector3[] = LEGS.map(() => new Vector3());
  readonly #free: readonly FreePaw[] = LEGS.map(() => ({
    tip: new Vector3(),
    yaw: 0,
    roll: 0,
    limp: 0,
    fold: 0,
    share: 0,
  }));
  readonly #shown: readonly PawTarget[] = LEGS.map(() => ({
    tip: new Vector3(),
    yaw: 0,
    roll: 0,
    limp: 0,
    fold: 0,
  }));
  readonly #surge: Spring = { value: 0, speed: 0 };
  /** The last state that was shown, or undefined before the first and after a new start. */
  #before: BeastState | undefined;
  #age = 0;
  #gaitSpeed = 0;
  /** From 0, standing or flying, to 1, when the body moves with the beat of the legs. */
  #going = 0;
  #turning = 0;
  /** The side to which it is pushed or falls: 1 is the left. It changes from one push to the next. */
  #side = 1;

  /** `eyes` is the colour that the material adds where the body glows. `twin` makes another one. */
  constructor(body: Object3D, eyes: Color, textures: readonly Texture[], twin: () => Beast) {
    this.textures = textures;
    this.#eyes = eyes;
    this.#twin = twin;
    this.root.add(body);
    this.#rig = new Rig(body);
    this.#legs = LEGS.map(
      (name) => new Leg(this.#rig, name.startsWith('front'), name.slice(-1) as Side),
    );
    this.#trunk = new Trunk(this.#rig);
    this.#tail = new Tail(this.#rig);
    this.#paws = this.#freshPaws();
    this.#eyes.set(0);
  }

  /** Another animal of the same download: it shares shape, pictures and shader, not its bones. */
  another(): Beast {
    return this.#twin();
  }

  /** The tips of the toes, seen from the root, and whether each paw carries: for tests and dust. */
  get paws(): readonly { readonly tip: Vector3; readonly carries: boolean }[] {
    return this.#paws.all.map(({ carries }, leg) => ({
      tip: this.#shown[leg]?.tip ?? new Vector3(),
      carries: carries && (this.#free[leg]?.share ?? 0) === 0,
    }));
  }

  /** Forgets everything that swings, as after a jump to another place. */
  startAfresh(): void {
    this.#before = undefined;
    this.#traits.clear();
    this.#tail = new Tail(this.#rig);
    this.#paws = this.#freshPaws();
    this.#age = 0;
    this.#going = 0;
    this.#turning = 0;
    Object.assign(this.#surge, { value: 0, speed: 0 });
  }

  /**
   * Shows the next picture, `seconds` after the last one. The caller puts `root.position` on the
   * ground; `root` turns by itself.
   */
  update(seconds: number, state: BeastState): void {
    if (this.#before?.phase === 'dead' && state.phase !== 'dead') this.startAfresh();
    const before = this.#before ?? state;
    if (!this.#before) this.#gaitSpeed = Math.abs(state.speed);
    const passed = Math.min(LONGEST_PAUSE, Math.max(0, seconds));
    const angle = wrapped(state.yaw - before.yaw);
    this.root.rotation.y = state.yaw + Math.PI;
    if (state.phase !== before.phase || state.seconds < before.seconds) this.#enter(state, before);
    this.#surge.speed -= state.speed - before.speed;
    this.#paws.turnGround(angle);
    this.#tail.turnGround(angle);
    this.#before = state;

    const steps = Math.max(1, Math.ceil(passed / STEP - 1e-6));
    const step = passed / steps;
    const turning = passed > 0 ? angle / passed : 0;
    for (let i = 1; i <= steps; i++) {
      const now = { ...state, seconds: Math.max(0, state.seconds - (steps - i) * step) };
      this.#step(step, now, turning);
    }
  }

  #freshPaws(): Paws {
    return new Paws(
      this.#legs.map(({ restTip }, i) => restTip.clone().setZ(restTip.z + (STANCE[i] ?? 0))),
    );
  }

  /** A new phase has begun. */
  #enter(state: BeastState, before: BeastState): void {
    if (state.phase === 'stagger') this.#side = -this.#side;
    if (!holds(before.phase)) return;
    // The body has carried the paws. Now each looks for the ground from where it is.
    this.#shown.forEach(({ tip, yaw, roll }, leg) => {
      const kind = kindOf(leg);
      const slide = kind === 'front' ? LANDING.slide : LANDING.hindSlide;
      const time = before.phase === 'dodge' ? HOP_LANDING : LANDING[kind];
      this.#paws.land(leg, tip, yaw, roll, time, state.phase === 'recover' ? slide : 0);
    });
  }

  #step(seconds: number, state: BeastState, turning: number): void {
    this.#age += seconds;
    const follow = (time: number): number => 1 - Math.exp(-seconds / time);
    this.#gaitSpeed += (Math.abs(state.speed) - this.#gaitSpeed) * follow(GAIT_TIME);
    this.#turning += (turning - this.#turning) * follow(TURN_TIME);
    if (seconds > 0) swing(this.#surge, 0, SURGE.pace, SURGE.damping, seconds);
    const surge = SURGE.most * Math.tanh(this.#surge.value / SURGE.most);
    const gait = gaitAt(this.#gaitSpeed);
    const posture = this.#posture(state, gait, seconds);
    const goes = holds(state.phase) ? 0 : smooth(0.05, 0.7, Math.abs(state.speed));
    this.#going += (goes - this.#going) * follow(GOING_TIME);
    const going = this.#going;

    const tread = this.#tread(state);
    posture.aside += tread * TREAD.sway;
    posture.bend += tread * TREAD.turn;
    this.#placeUnder(posture, surge, going);
    this.#paws.advance(seconds, {
      gait,
      speed: state.speed,
      turning: this.#turning,
      under: this.#under,
      stepTime: STEP_TIME[state.phase] ?? CALM_STEP,
      stepsAtOnce: state.phase === 'stagger' || state.phase === 'recover' ? 2 : 1,
      held: holds(state.phase),
    });
    const phases = LEGS.map((_, leg) => this.#paws.phase(leg, gait)) as unknown as PerLeg;
    this.#trunk.pose(
      posture,
      { gait, phases, going, speed: state.speed, turning: this.#turning, surge, age: this.#age },
      seconds,
    );
    this.#tail.pose(posture, seconds);
    this.#poseLegs(state, posture, tread);
    this.#eyes.copy(DANGER).multiplyScalar(Math.max(0, posture.eyes) * EYES_BRIGHT);
  }

  /** Every trait is pulled to where the phase wants it, and never jumps. */
  #posture(state: BeastState, gait: Gait, seconds: number): Posture {
    const wanted = postureOf(state, gait, this.#age, this.#side);
    for (const name of Object.keys(wanted) as Trait[]) {
      let spring = this.#traits.get(name);
      if (!spring) {
        spring = { value: wanted[name], speed: 0 };
        this.#traits.set(name, spring);
      }
      if (seconds > 0) swing(spring, wanted[name], PACE[state.phase], TRAIT_DAMPING, seconds);
      wanted[name] = spring.value;
    }
    return wanted;
  }

  /** From -1, right hind paw up, to 1, left one up. */
  #tread(state: BeastState): number {
    if (state.phase !== 'windup') return 0;
    const t = state.length > 0 ? state.seconds / state.length : 1;
    const amount = smooth(0, TREAD.from, t) * (1 - smooth(TREAD.until, 1, t));
    return amount * Math.sin(2 * Math.PI * TREAD.pace * state.seconds);
  }

  /** Where each paw would stand well below the body as it is now. */
  #placeUnder(posture: Posture, surge: number, going: number): void {
    this.#legs.forEach(({ restTip }, leg) => {
      const place = this.#under[leg];
      place?.set(
        restTip.x * posture.wide + posture.aside * PAWS_FOLLOW.aside,
        0,
        restTip.z + (posture.ahead + surge) * PAWS_FOLLOW.ahead + (STANCE[leg] ?? 0) * (1 - going),
      );
    });
  }

  #poseLegs(state: BeastState, posture: Posture, tread: number): void {
    const crouch = Math.max(0, -posture.withers);
    this.#legs.forEach((leg, i) => {
      const [paw, free, shown] = [this.#paws.all[i], this.#free[i], this.#shown[i]];
      if (!paw || !free || !shown) return;
      freePaw(state, i, leg.restTip, this.#rig, this.#side, free);
      const { share } = free;
      const blend = (a: number, b: number): number => a + (b - a) * share;
      shown.tip.copy(paw.tip).lerp(free.tip, share);
      shown.yaw = blend(paw.yaw, free.yaw);
      shown.roll = blend(paw.roll, free.roll);
      shown.limp = Math.max(0, Math.min(1, blend(paw.limp, free.limp)));
      shown.fold = blend(paw.fold, free.fold);
      if (i >= 2) {
        const up = Math.max(0, i === 2 ? tread : -tread);
        shown.tip.y += up * TREAD.high;
        shown.roll += up * 0.5;
      }
      const load = paw.load * (1 - share);
      const strained = leg.pose(shown, load, {
        bladeUp:
          BLADE_UP.going * smooth(0.1, 0.8, this.#gaitSpeed) +
          BLADE_UP.crouching * Math.min(1, crouch / 0.2),
      });
      this.#paws.strain(i, strained);
    });
  }
}

/** The same angle between -π and π. */
