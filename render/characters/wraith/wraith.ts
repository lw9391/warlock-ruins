import { Color, Group, Quaternion, Vector3, type Object3D, type Texture } from 'three';
import { isJump } from '../../blend.ts';
import { swing, type Spring } from '../../heroes/spring.ts';
import { PALETTE } from '../../palette.ts';
import { Arm } from './arm.ts';
import { Cloth, type Frame, type Pull } from './cloth.ts';
import { Fall } from './fall.ts';
import type { Veil } from './look.ts';
import { MASK_QUICKER, MASK_TRAITS, PACE, postureOf, type Posture, type Trait } from './posture.ts';
import { HOVER, Rig, SIDES } from './rig.ts';
import type { WraithPhase, WraithState } from './state.ts';

const [X, Y, Z] = [new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, 1)];
const DANGER = new Color(PALETTE.danger);
/** Brighter than white, so that the glow of the picture catches it. */
const EYES_BRIGHT = 0.36;
/** Seconds in which the shimmer goes after the wind-up. */
const SHIMMERS = 0.13;
/** The longest step in which the movement is worked out, in seconds. */
const STEP = 1 / 120;
/** A step that ends this close to the start of a phase, in seconds, ends before it: else rounding
 * would decide, and the picture would depend on the frame rate. */
const TIE = 1e-6;
/** After a longer pause than this the wraith goes on from where it was. */
const LONGEST_PAUSE = 0.25;
const TRAIT_DAMPING = 0.9;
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
  readonly #arms: readonly Arm[];
  readonly #eyes: Color;
  readonly #veil: Veil;
  readonly #haze: Object3D;
  readonly #twin: () => Wraith;
  readonly #traits = new Map<Trait, Spring>();
  readonly #mask: Frame;
  readonly #shoulders: Frame;
  readonly #sway: readonly [Spring, Spring, Spring] = [calm(), calm(), calm()];
  readonly #turned: Spring = calm();
  readonly #last = new Vector3();
  readonly #speed = new Vector3();
  readonly #moved = new Vector3();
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
    this.#traits.clear();
    this.#cloth.reset();
    for (const arm of this.#arms) arm.reset();
    this.#fall = new Fall();
    this.#hold = 1;
    this.#dying = 0;
    this.#charge = 0;
    this.#turning = 0;
    this.#speed.set(0, 0, 0);
  }

  /**
   * Shows the next picture, `seconds` after the last one. The caller has put `root.position` on the
   * ground; `root` turns by itself.
   */
  update(seconds: number, state: WraithState): void {
    if (this.#before?.phase === 'dead' && state.phase !== 'dead') this.startAfresh();
    const first = !this.#before;
    const before = this.#before ?? state;
    const passed = Math.min(LONGEST_PAUSE, Math.max(0, seconds));
    const angle = wrapped(state.yaw - before.yaw);
    this.#yaw = first ? state.yaw : this.#yaw + angle;
    this.root.rotation.y = state.yaw + Math.PI;
    if (state.phase === 'stagger' && (before.phase !== 'stagger' || state.seconds < before.seconds))
      this.#side = -this.#side;
    this.#before = state;

    // What it does by itself and where it is carried both drag the cloth, but no jump does.
    const { position } = this.root;
    const moved = this.#moved.copy(position).sub(this.#last);
    if (first || passed === 0 || isJump(this.#last, position)) moved.set(0, 0, 0);
    this.#last.copy(position);

    const steps = Math.max(1, Math.ceil(passed / STEP - 1e-6));
    const step = passed / steps;
    moved.divideScalar(steps);
    const turning = passed > 0 ? angle / passed : 0;
    if (first) this.#start(state);
    let pull = this.#pull(0, state, turning);
    for (let i = 1; i <= steps; i++) {
      // A phase that began since the last picture began then, and not one picture ago.
      const since = state.seconds - (steps - i) * step;
      const now =
        since < TIE && before.phase !== state.phase
          ? { ...before, seconds: before.seconds + i * step }
          : { ...state, seconds: Math.max(0, since) };
      pull = this.#pull(step, now, turning);
      this.#cloth.step(step, pull);
      const posture = this.#posture;
      this.#arms.forEach((arm, k) => {
        this.#cloth.point(SEAMS.columns[k] ?? 0, SEAMS.row, seam);
        arm.step(step, pull, posture, FOLLOWS[now.phase] * 1.25, seam);
      });
    }
    if (first) this.#cloth.settle();

    this.#rig.begin(turn.setFromAxisAngle(Y, this.root.rotation.y));
    this.#rig.put('mask', this.#mask.place, this.#mask.turn);
    this.#cloth.write(passed);
    for (const arm of this.#arms) arm.write(pull);
    this.#show(passed, state);
  }

  /** The body as it hangs, before anything has moved. */
  #start(state: WraithState): void {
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

  /** The posture as it is now. */
  get #posture(): Posture {
    const posture = {} as Posture;
    for (const [name, { value }] of this.#traits) posture[name] = value;
    return posture;
  }

  /** Every trait is pulled to where the phase wants it, and never jumps. */
  #follow(seconds: number, state: WraithState): void {
    const yaw = this.#yaw + Math.PI;
    const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)];
    const speeds = [
      this.#speed.x * sin + this.#speed.z * cos,
      this.#speed.x * cos - this.#speed.z * sin,
    ] as const;
    const wanted = postureOf(state, this.#age, speeds, this.#side);
    for (const name of Object.keys(wanted) as Trait[]) {
      const spring = this.#traits.get(name);
      if (!spring) this.#traits.set(name, { value: wanted[name], speed: 0 });
      else if (seconds > 0) {
        const pace = PACE[state.phase] * (MASK_TRAITS.has(name) ? MASK_QUICKER : 1);
        swing(spring, wanted[name], pace, TRAIT_DAMPING, seconds);
      }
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
    place.y = dead ? fall.step(seconds, this.#dying, this.#hung, turned) : height;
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
    const eyes = Math.max(0, Math.min(1, this.#traits.get('eyes')?.value ?? 0));
    this.#eyes.copy(DANGER).multiplyScalar(eyes * EYES_BRIGHT);
    const { revealed, charge, age } = this.#veil;
    revealed.value = Math.max(0, Math.min(1, state.revealed ?? 1));
    // The shimmer outlives the red of the eyes a little: the body that throws can be seen.
    this.#charge = Math.max(eyes, this.#charge * Math.exp(-passed / SHIMMERS));
    charge.value = this.#charge;
    age.value = this.#age;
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

/** The same angle between -π and π. */
function wrapped(angle: number): number {
  return angle - 2 * Math.PI * Math.round(angle / (2 * Math.PI));
}
