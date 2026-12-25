import { Color, Group, Quaternion, Vector3, type Object3D, type Texture } from 'three';
import { isJump } from '../../blend.ts';
import { swing, type Spring } from '../../heroes/spring.ts';
import { PALETTE } from '../../palette.ts';
import { Arm } from './arm.ts';
import { Cloth, type Frame, type Pull } from './cloth.ts';
import { Fall } from './fall.ts';
import type { Veil } from './look.ts';
import {
  MASK_QUICKER,
  MASK_TRAITS,
  PACE,
  postureOf,
  resting,
  TRAIT_DAMPING,
  TRAITS,
  type Course,
  type Posture,
  type Trait,
} from './posture.ts';
import { HOVER, Rig, SIDES, type Held } from './rig.ts';
import type { WraithPhase, WraithState } from './state.ts';

const [X, Y, Z] = [new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, 1)];
const DANGER = new Color(PALETTE.danger);
/** Brighter than white, so that the glow of the picture catches it. */
const EYES_BRIGHT = 0.36;
/** Seconds in which the shimmer goes after the wind-up. */
const SHIMMERS = 0.13;
/** Seconds of each step in which the movement is worked out. */
const STEP = 1 / 120;
/** A step that ends this close to the start of a phase, in seconds, ends before it: else rounding
 * would decide, and the picture would depend on the frame rate. */
const TIE = 1e-6;
/** After a longer pause than this the wraith goes on from where it was. */
const LONGEST_PAUSE = 0.25;
/** The mask looks a little ahead of the turning: seconds, and radians at most. */
const LEADS = { time: 0.12, most: 0.5 } as const;
/** The shoulders follow the mask: how fast they turn, and how far they can stay behind it. */
const SHOULDERS = {
  pivot: new Vector3(0, 1.3 + HOVER, -0.05),
  yawPace: { calm: 6.5, tense: 13 },
  yawDamping: 0.72,
  yawMost: 0.85,
  damping: 0.62,
  /** Of the way that the root goes, so much is made without them at first. */
  leftBehind: 0.45,
  /** How much of the mask's own movements they take over: ahead, aside, up. */
  ahead: 0.66,
  aside: 0.75,
  rise: 0.93,
} as const;
/** Radians per second with which each phase pulls shoulders and hands along. */
const FOLLOWS: Readonly<Record<WraithPhase, number>> = {
  idle: 8,
  notice: 9,
  approach: 9,
  windup: 21,
  strike: 30,
  recover: 13,
  stagger: 17,
  dead: 12,
};
/** Metres per second of the wind that blows it back when it is hit. */
const GUST = 6.5;
/** Seconds after which speeds are believed. */
const SPEED_TIME = 0.05;
/** Seconds in which all that holds the cloth lets go. */
const LETS_GO = 0.16;
/** Seconds that the fall takes, and the most that this may be of the phase. It is never cut off. */
const DEATH = { time: 1.2, share: 0.75 } as const;

/**
 * Where the bolt starts, seen from the wraith's feet and with its own directions, in metres: between
 * its hands at the first moment of the strike.
 */
export const BOLT_FROM = { ahead: 0.45, up: 1.58 } as const;

/** The points of the cloth's net where the sleeves are sewn on: left and right. */
const SEAMS = { columns: [7, 2], row: 2 } as const;

const nothing = new Vector3();
const seam = new Vector3();
const [turn, part] = [new Quaternion(), new Quaternion()];

/**
 * The Mask Wraith. Nothing carries it: it hangs from its mask. The mask goes where the phase wants
 * it, the shoulders follow late, and cloth and sleeves are dragged after them by threads, air and
 * their own weight. Every picture is worked out from what the rules say, so any length of a phase
 * looks right.
 */
export class Wraith {
  readonly root = new Group();
  readonly textures: readonly Texture[];
  readonly #rig: Rig;
  readonly #cloth: Cloth;
  readonly #heap = (x: number, z: number): number => this.#cloth.heapAt(x, z);
  readonly #arms: readonly Arm[];
  readonly #eyes: Color;
  readonly #veil: Veil;
  readonly #haze: Object3D;
  readonly #twin: () => Wraith;
  readonly #maskBone: Held;
  readonly #traits: Readonly<Record<Trait, Spring>>;
  /** What the traits are now, and what the phase wants of them. */
  readonly #posture = resting();
  readonly #wanted = resting();
  readonly #course: Course = { ahead: 0, aside: 0, turning: 0 };
  readonly #mask: Frame;
  readonly #shoulders: Frame;
  readonly #sway: readonly [Spring, Spring, Spring] = [calm(), calm(), calm()];
  readonly #turned: Spring = calm();
  readonly #last = new Vector3();
  readonly #speed = new Vector3();
  readonly #pace = new Vector3();
  readonly #moved = new Vector3();
  /** Metres that the root went after the last step, and radians that it turned. */
  readonly #carried = new Vector3();
  #owed = 0;
  /** Seconds between the last step and the picture. */
  #behind = 0;
  readonly #now = {} as Mutable<WraithState>;
  readonly #wind = new Vector3();
  readonly #towards = new Vector3();
  #fall = new Fall();
  #hung = 0;
  #before: WraithState | undefined;
  #age = 0;
  /** The direction it faces, without the leap from π to -π. */
  #yaw = 0;
  #turning = 0;
  #hold = 1;
  #dying = 0;
  #charge = 0;
  /** The side to which it is thrown: 1 is the left. It changes from one hit to the next. */
  #side = 1;

  /**
   * `eyes` is the colour that the material adds where the body glows, `veil` what hides it, and
   * `haze` what is drawn while it is hidden. `twin` makes another one.
   */
  constructor(
    body: Object3D,
    haze: Object3D,
    looks: { readonly eyes: Color; readonly veil: Veil },
    textures: readonly Texture[],
    twin: () => Wraith,
  ) {
    this.textures = textures;
    this.#eyes = looks.eyes;
    this.#veil = looks.veil;
    this.#haze = haze;
    this.#twin = twin;
    this.root.add(body);
    this.#rig = new Rig(body);
    this.#maskBone = this.#rig.held('mask');
    this.#traits = Object.fromEntries(TRAITS.map((name) => [name, calm()])) as Record<
      Trait,
      Spring
    >;
    this.#cloth = new Cloth(this.#rig);
    this.#arms = SIDES.map((side) => new Arm(this.#rig, side));
    this.#mask = frameAt(this.#rig.rest('mask'));
    this.#shoulders = frameAt(SHOULDERS.pivot);
    this.#eyes.set(0);
  }

  /** Another one of the same download: it shares shape, pictures and shaders, not its bones. */
  another(): Wraith {
    return this.#twin();
  }

  /** The middle between both hands, in the world: where a bolt gathers. */
  gathers(result: Vector3): Vector3 {
    result.set(0, 0, 0);
    for (const { hand } of this.#arms) result.addScaledVector(hand, 1 / this.#arms.length);
    return result.add(this.root.position);
  }

  /** Forgets everything that swings, as after a jump to another place. */
  startAfresh(): void {
    this.#before = undefined;
    this.#behind = 0;
    this.#owed = 0;
    this.#carried.set(0, 0, 0);
    this.#cloth.reset();
    for (const arm of this.#arms) arm.reset();
    this.#fall = new Fall();
    this.#hold = 1;
    this.#dying = 0;
    this.#charge = 0;
    this.#turning = 0;
    this.#speed.set(0, 0, 0);
  }

  /** True only when all of it can be seen: rime, flashes and a health bar would show the rest. */
  get whole(): boolean {
    return this.#veil.revealed.value >= 1;
  }

  /**
   * Shows the next picture, `seconds` after the last one. The caller has put `root.position` on the
   * ground; `root` turns by itself.
   *
   * The movement is worked out in steps that are always equally long, and what is left of the time
   * is kept for the next picture. So the same cloth hangs there on every screen. What is shown lies
   * between the last two steps, and is always one step old.
   */
  update(seconds: number, state: WraithState): void {
    if (this.#before?.phase === 'dead' && state.phase !== 'dead') this.startAfresh();
    const first = !this.#before;
    const before = this.#before ?? state;
    const passed = Math.min(LONGEST_PAUSE, Math.max(0, seconds));
    const angle = wrapped(state.yaw - before.yaw);
    this.root.rotation.y = state.yaw + Math.PI;
    if (state.phase === 'stagger' && (before.phase !== 'stagger' || state.seconds < before.seconds))
      this.#side = -this.#side;
    this.#before = state;

    // What it does by itself and where it is carried both drag the cloth, but no jump does.
    const { position } = this.root;
    const pace = this.#pace.copy(position).sub(this.#last);
    if (first || passed === 0 || isJump(this.#last, position)) pace.set(0, 0, 0);
    else pace.divideScalar(passed);
    this.#last.copy(position);

    if (first) {
      this.#yaw = state.yaw;
      this.#start(state);
      this.#step(0, state, 0);
      this.#rig.keep();
    }
    const from = this.#yaw + this.#owed;
    const turning = passed > 0 ? angle / passed : 0;
    let since = passed;
    this.#behind += passed;
    while (this.#behind >= STEP - TIE) {
      this.#behind -= STEP;
      // From the step before, or from the last picture if that came later.
      const share = since - this.#behind;
      since = this.#behind;
      this.#moved.copy(this.#carried).addScaledVector(pace, share);
      this.#carried.set(0, 0, 0);
      this.#yaw = from + turning * (passed - this.#behind);
      this.#rig.keep();
      this.#step(STEP, this.#stateAt(state, before, passed), turning);
    }
    this.#behind = Math.max(0, this.#behind);
    this.#carried.addScaledVector(pace, since);
    this.#owed = from + angle - this.#yaw;

    this.#rig.show(turn.setFromAxisAngle(Y, this.root.rotation.y), this.#behind / STEP);
    this.#show(passed, state);
  }

  /** The state at the step that is worked out now, `#behind` seconds before the picture. */
  #stateAt(state: WraithState, before: WraithState, passed: number): WraithState {
    const since = state.seconds - this.#behind;
    // A phase that began since the last picture began then, and not one picture ago.
    const old = since < TIE && before.phase !== state.phase;
    const now = Object.assign(this.#now, old ? before : state);
    now.seconds = Math.max(0, old ? before.seconds + passed - this.#behind : since);
    return now;
  }

  /** One step of everything. */
  #step(seconds: number, state: WraithState, turning: number): void {
    const pull = this.#pull(seconds, state, turning);
    this.#cloth.step(seconds, pull);
    this.#arms.forEach((arm, k) => {
      this.#cloth.point(SEAMS.columns[k] ?? 0, SEAMS.row, seam);
      arm.step(seconds, pull, this.#posture, FOLLOWS[state.phase] * 1.25, seam);
    });
    this.#maskBone.place.copy(this.#mask.place);
    this.#maskBone.turn.copy(this.#mask.turn);
    this.#cloth.write(seconds);
    for (const arm of this.#arms) arm.write(pull, seconds);
  }

  /** The body as it hangs, before anything has moved. */
  #start(state: WraithState): void {
    this.#aim(state);
    for (const name of TRAITS)
      Object.assign(this.#traits[name], { value: this.#wanted[name], speed: 0 });
    Object.assign(this.#turned, { value: this.#yaw, speed: 0 });
    for (const axis of this.#sway) Object.assign(axis, { value: 0, speed: 0 });
    this.#follow(0, state);
    this.#place(this.#shoulders, this.#shoulderGoal(), nothing);
    const { place } = this.#shoulders;
    [place.x, place.y, place.z].forEach((value, k) => {
      const axis = this.#sway[k];
      if (axis) axis.value = value;
    });
  }

  /** One step of all that leads. Returns what it does to the cloth. */
  #pull(seconds: number, state: WraithState, turning: number): Pull {
    this.#age += seconds;
    const share = 1 - Math.exp(-seconds / SPEED_TIME);
    this.#turning += (turning - this.#turning) * share;
    if (seconds > 0) {
      goes.copy(this.#moved).divideScalar(seconds);
      this.#speed.lerp(goes, share);
    }
    this.#follow(seconds, state);
    const posture = this.#posture;
    const dead = state.phase === 'dead';
    if (dead) {
      const length = state.length || Infinity;
      const haste = Math.max(1, DEATH.time / (DEATH.share * length));
      this.#dying += seconds * haste;
      this.#hold = Math.max(0, 1 - this.#dying / LETS_GO);
    }

    const lead = Math.max(-LEADS.most, Math.min(LEADS.most, this.#turning * LEADS.time));
    const facing = this.#yaw + lead + posture.look + (dead ? 0 : (state.look ?? 0));
    const tense = state.phase === 'idle' || state.phase === 'approach' ? 'calm' : 'tense';
    if (seconds > 0 && !dead) {
      const turnTo = this.#yaw + 0.35 * (facing - this.#yaw);
      const { yawPace, yawDamping, yawMost } = SHOULDERS;
      swing(this.#turned, turnTo, yawPace[tense], yawDamping, seconds);
      const { value } = this.#turned;
      this.#turned.value = Math.max(facing - yawMost, Math.min(facing + yawMost, value));
    }

    this.#placeMask(seconds, facing, posture, dead);
    this.#placeShoulders(seconds, state.phase, posture);
    ahead.set(0, 0, 1).applyAxisAngle(Y, this.#yaw + Math.PI);
    this.#wind.copy(ahead).multiplyScalar(-GUST * posture.gust);
    this.#wind.addScaledVector(Y, 1.2 * posture.gust);
    this.#towards.copy(this.#mask.place).addScaledVector(ahead, 0.25);
    return {
      mask: this.#mask,
      shoulders: this.#shoulders,
      yaw: this.#turned.value,
      lean: posture.lean,
      spread: Math.max(0, posture.spread),
      fold: Math.max(0, Math.min(1, posture.fold)),
      hold: this.#hold,
      moved: this.#moved,
      wind: this.#wind,
      towards: this.#towards,
      stream: Math.max(0, posture.stream),
      age: this.#age,
    };
  }

  /** What the phase wants now. */
  #aim(state: WraithState): void {
    const yaw = this.#yaw + Math.PI;
    const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)];
    this.#course.ahead = this.#speed.x * sin + this.#speed.z * cos;
    this.#course.aside = this.#speed.x * cos - this.#speed.z * sin;
    this.#course.turning = this.#turning;
    postureOf(state, this.#age, this.#course, this.#side, this.#wanted);
  }

  /** Every trait is pulled to where the phase wants it, and never jumps. */
  #follow(seconds: number, state: WraithState): void {
    this.#aim(state);
    const calmly = state.phase === 'idle' || state.phase === 'approach';
    for (const name of TRAITS) {
      const spring = this.#traits[name];
      if (seconds > 0) {
        const ofMask = MASK_TRAITS.has(name);
        const pace = PACE[state.phase] * (ofMask ? MASK_QUICKER : 1);
        const damping = TRAIT_DAMPING[calmly && !ofMask ? 'calm' : 'tense'];
        swing(spring, this.#wanted[name], pace, damping, seconds);
      }
      this.#posture[name] = spring.value;
    }
  }

  #placeMask(seconds: number, facing: number, posture: Posture, dead: boolean): void {
    const { pivot, place, turn: turned } = this.#mask;
    const fall = this.#fall;
    turned.setFromAxisAngle(Y, facing + Math.PI);
    turned.multiply(part.setFromAxisAngle(X, posture.nod + fall.nod));
    turned.multiply(part.setFromAxisAngle(Z, posture.tilt));
    const forwards = pivot.z + posture.ahead + fall.ahead + (dead ? fall.swings : 0);
    place.set(pivot.x + posture.aside, 0, forwards).applyAxisAngle(Y, this.#yaw + Math.PI);
    const height = pivot.y + posture.rise;
    if (!dead) this.#hung = height;
    if (dead) {
      place.y = fall.step(seconds, this.#dying, this.#hung, this.#mask, this.#heap);
    } else place.y = height;
  }

  /** Where the shoulders would hang if they did not lag behind. */
  #shoulderGoal(): Vector3 {
    const posture = this.#posture;
    const { pivot, ahead: a, aside, rise } = SHOULDERS;
    goal.set(posture.aside * aside, pivot.y + posture.rise * rise, pivot.z + posture.ahead * a);
    return goal.applyAxisAngle(Y, this.#yaw + Math.PI);
  }

  #placeShoulders(seconds: number, phase: WraithPhase, posture: Posture): void {
    const wanted = this.#shoulderGoal();
    const { x, y, z } = wanted;
    const { leftBehind, damping } = SHOULDERS;
    const pace = FOLLOWS[phase];
    const [moved, goals] = [this.#moved, [x, y, z] as const];
    const steps = [moved.x, 0, moved.z] as const;
    if (seconds > 0) {
      this.#sway.forEach((axis, k) => {
        axis.value -= (steps[k] ?? 0) * leftBehind;
        swing(axis, goals[k] ?? 0, pace, damping, seconds);
      });
    }
    const [sx, sy, sz] = this.#sway;
    this.#place(this.#shoulders, goal.set(sx.value, sy.value, sz.value), nothing);
    const { turn: turned } = this.#shoulders;
    turned.setFromAxisAngle(Y, this.#turned.value + Math.PI);
    turned.multiply(part.setFromAxisAngle(X, posture.lean));
    turned.multiply(part.setFromAxisAngle(Z, posture.roll));
  }

  #place(frame: Frame, place: Vector3, offset: Vector3): void {
    frame.place.copy(place).add(offset);
  }

  #show(passed: number, state: WraithState): void {
    const eyes = Math.max(0, Math.min(1, this.#traits.eyes.value));
    this.#eyes.copy(DANGER).multiplyScalar(eyes * EYES_BRIGHT);
    const { revealed, charge, warning, age } = this.#veil;
    revealed.value = Math.max(0, Math.min(1, state.revealed ?? 1));
    // The shimmer outlives the red of the eyes a little: the body that throws can be seen.
    this.#charge = Math.max(eyes, this.#charge * Math.exp(-passed / SHIMMERS));
    charge.value = this.#charge;
    warning.value = eyes;
    age.value += passed;
    this.#haze.visible = revealed.value < 1;
  }
}

const [goal, goes, ahead] = [new Vector3(), new Vector3(), new Vector3()];

function calm(): Spring {
  return { value: 0, speed: 0 };
}

function frameAt(pivot: Vector3): Frame {
  return { pivot: pivot.clone(), place: pivot.clone(), turn: new Quaternion() };
}

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

/** The same angle between -π and π. */
function wrapped(angle: number): number {
  return angle - 2 * Math.PI * Math.round(angle / (2 * Math.PI));
}
