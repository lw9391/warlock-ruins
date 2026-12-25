import { Color, Group, Quaternion, SkinnedMesh, Vector3, type Object3D, type Texture } from 'three';
import { left as fading, swing, type Spring } from '../../heroes/spring.ts';
import { PALETTE } from '../../palette.ts';
import { smooth } from '../beast/gait.ts';
import { Collapse, deathClock } from './collapse.ts';
import { Limb } from './limb.ts';
import type { Light } from './material.ts';
import { depthOf, outlinesOf, type Outlines } from './outline.ts';
import { eased, missingAhead, missingFold } from './plate.ts';
import {
  dieFrom,
  GUARD,
  holdTo,
  PACE,
  type Phase,
  type Posture,
  type SentinelState,
  type Trait,
} from './posture.ts';
import { Rig } from './rig.ts';
import { Settling } from './settle.ts';
import { Steps, type Foot, type Ground } from './steps.ts';

const DANGER = new Color(PALETTE.danger);
const PALE = new Color(PALETTE.force);
/** Brighter than white, so that the glow of the picture catches it. */
const EYES_BRIGHT = 0.6;
/** Seconds in which they light up when a wind-up begins, and go out when it ends or is broken off.
 * No longer: red says that it is about to hurt. */
const EYES_FADE = 0.06;
/** The longest step in which the movement is worked out, in seconds. */
const STEP = 1 / 60;
/** After a longer pause than this it goes on from where it was. */
const LONGEST_PAUSE = 0.25;
const TRAITS = Object.keys(GUARD) as Trait[];
const TRAIT_DAMPING = 0.92;
/** The share of the end of a strike in which it leaves whatever was before it behind. */
const EXACT_FROM = 0.55;
/** Radians a second that a body can be seen to turn. If the rules turn it faster, or at once, it
 * comes after them in about this many seconds. */
const TURNS = { most: 11, after: 0.13 };
const FOLLOW = {
  speed: 0.12,
  asleep: 0.3,
  exposed: 0.12,
  turning: 0.08,
  walks: 0.07,
  beat: 0.035,
  shield: 0.06,
  covers: 0.035,
};

/** What walking does to the body. Metres and radians at full walking speed. */
const WALK = {
  /** The hips go over to the leg that carries, and that much of it when it only stamps. */
  sway: 0.115,
  stamps: 0.65,
  /** They fall behind while a leg is hauled ahead, and come after it when it has landed. */
  lurch: 0.075,
  rises: 0.022,
  /** The hip of the leg in the air hangs down, and the hips turn with the legs. */
  drops: 0.055,
  turns: 0.34,
  /** The torso turns against the hips, and leans over to the leg that carries. */
  against: 0.42,
  leans: 0.1,
  bows: 0.09,
  /** It throws its weight ahead to pull the leg behind it loose, and is thrown back when it lands. */
  heaves: 0.085,
  arm: 0.2,
  /** The fist keeps away from the leg that is set down beside it when it turns to the right. */
  clears: 0.16,
  /** The shield swings ahead of the body and comes back to it. */
  shield: 0.035,
  /** It is held further ahead, so that the swinging shoulder has room behind it. */
  guards: 0.15,
};
/** Everything heavy that comes after the hips, in radians per second. */
const LATE = {
  sway: { pace: 12, damping: 0.8 },
  heave: { pace: 17, damping: 0.42 },
  bow: { pace: 11, damping: 0.4 },
  shield: { pace: 9.5, damping: 0.38 },
  tip: { pace: 13, damping: 0.35 },
  head: { pace: 15, damping: 0.4 },
  arm: { pace: 6, damping: 0.4 },
  surge: { pace: 5, damping: 0.8 },
  push: { pace: 14, damping: 0.5 },
} as const;
type Late = keyof typeof LATE;

/** How fast each of them is set going by a blow of strength 1: metres or radians a second. */
const BLOW: Partial<Record<Late, number>> = {
  heave: -0.95,
  bow: 0.55,
  shield: -0.75,
  tip: 0.6,
  head: 1.1,
};
/** A foot of a walk, harder on the side of the fist; the fist on the ground, and the knees in its
 * death. */
const STRENGTH = { left: 0.6, right: 0.85, slam: 1.9, knees: 1.6 };
/** Seconds on the clock of its death at which the knees come down. */
const KNEES = 0.37;
/** A spell that hits the shield. */
const BLOCKED = {
  push: -4.6,
  bow: -2.6,
  tip: -3.2,
  head: 3.4,
  surge: -0.7,
  heave: -0.6,
  rattle: 1,
};

/** Of the feet: from the ankle to the edge that they roll over, ahead and behind. */
const TOE = 0.372;
const HEEL = -0.19;
/** Seconds of a step on the spot, and of the pause after it. */
const STAMP: Partial<Record<Phase, readonly [step: number, wait: number]>> = {
  windup: [0.26, 0.04],
  stagger: [0.24, 0.05],
  recover: [0.3, 0.06],
};
const CALM_STAMP = [0.34, 0.14] as const;
/** The share of the turn of the feet that the hips follow. */
const HIPS_FOLLOW = 0.75;
const KNEES_OUT = 0.14;
/** Hips that come up by this much raise the knees by about 1. */
const KNEELS = { tries: 5, raises: 1.6 };

/** Metres before a leg is at its longest in which the hips already begin to come down. */
const GIVES = 0.03;

/** How much of the lean the hips and the head take. */
const LEAN = { hips: 0.32, waist: 0.6, head: 0.25 };
const SHOULDER_FOLLOWS = 0.3;
const TASSET_FOLLOWS = 0.45;
/** Radians by which a fist that lies on the ground is turned against one that hangs. */
const FLAT = -1.5;

const [X, Y, Z] = [new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, 1)];
const [turn, part, free, lying] = Array.from({ length: 4 }, () => new Quaternion()) as [
  Quaternion,
  Quaternion,
  Quaternion,
  Quaternion,
];
const [place, pole, slide, grip, ankle] = Array.from({ length: 5 }, () => new Vector3()) as [
  Vector3,
  Vector3,
  Vector3,
  Vector3,
  Vector3,
];

/** Turned to the left, then leaning ahead, then over to the left. */
function turnedBy(target: Quaternion, yaw: number, pitch: number, roll: number): Quaternion {
  target.setFromAxisAngle(Y, yaw).multiply(part.setFromAxisAngle(X, pitch));
  return target.multiply(part.setFromAxisAngle(Z, -roll));
}

/** No foot is lifted while the whole weight is thrown ahead, and while the fist is stuck. */
const holds = ({ phase, seconds, length }: SentinelState): boolean =>
  phase === 'strike' || phase === 'dead' || (phase === 'recover' && seconds < length * STUCK);
/** The share of `recover` before which the feet do not move. */
const STUCK = 0.5;

/**
 * The Obsidian Sentinel. No clips: every picture is worked out from what the rules say. Feet that
 * carry stay where they were set down, the weight goes over before a foot is lifted, and torso,
 * shield and arm come after it, late and heavy. Its parts are stones, so they never bend.
 */
export class Sentinel {
  readonly root = new Group();
  readonly textures: readonly Texture[];
  readonly #rig: Rig;
  readonly #light: Light;
  readonly #twin: () => Sentinel;
  readonly #outlines: Outlines;
  readonly #collapse: Collapse;
  readonly #legs: readonly [Limb, Limb];
  readonly #shieldArm: Limb;
  readonly #slamArm: Limb;
  /** From the joint of the shield to its middle, at rest. */
  readonly #shieldMiddle: Vector3;
  #settling = new Settling();
  #steps: Steps;

  /** Where the phase wants the body, how it is shown, and how fast that has changed. */
  readonly #wanted: Posture = { ...GUARD };
  readonly #shown: Posture = { ...GUARD };
  readonly #speeds: Posture = { ...GUARD };
  /** How it was held when it was killed. */
  readonly #held: Posture = { ...GUARD };
  /** What is still left of the posture before this phase. */
  readonly #rest: Readonly<Record<Trait, Spring>>;
  readonly #late: Readonly<Record<Late, Spring>>;
  /** What every step does to the hips and to the shield, in metres. */
  readonly #beat = { rises: 0, lurch: 0, shield: 0, heaves: 0 };
  readonly #under: readonly [Vector3, Vector3] = [new Vector3(), new Vector3()];
  readonly #ground: { -readonly [Key in keyof Ground]: Ground[Key] };

  #before: SentinelState | undefined;
  #age = 0;
  #speed = 0;
  #turning = 0;
  #asleep = 0;
  /** From 0 to 1: how much walking moves the body. */
  #walks = 0;
  #exposed = 0;
  /** Metres that the shield is held further ahead, to cover its arm. */
  #covers = 0;
  /** From 0 to 1: how red its eyes are. */
  #eyes = 0;
  /** Radians by which it is shown behind what the rules say. */
  #behind = 0;
  #side = 1;
  #entered = false;
  #kneels = false;

  constructor(body: Object3D, light: Light, textures: readonly Texture[], twin: () => Sentinel) {
    this.textures = textures;
    this.#light = light;
    this.#twin = twin;
    this.root.add(body);
    const rig = new Rig(body);
    this.#rig = rig;
    this.#outlines = outlinesOf(skinOf(body), rig);
    this.#collapse = new Collapse(this.#outlines);
    this.#legs = [
      new Limb(rig, 'thigh_l', 'shin_l', 'foot_l'),
      new Limb(rig, 'thigh_r', 'shin_r', 'foot_r'),
    ];
    this.#shieldArm = new Limb(rig, 'upperarm_l', 'forearm_l', 'shield', true);
    this.#slamArm = new Limb(rig, 'upperarm_r', 'forearm_r', 'fist', true);
    this.#shieldMiddle = SHIELD_MIDDLE.clone().sub(rig.joint('shield').rest);
    const still = (): Spring => ({ value: 0, speed: 0 });
    this.#rest = Object.fromEntries(TRAITS.map((name) => [name, still()])) as Record<Trait, Spring>;
    this.#late = Object.fromEntries(Object.keys(LATE).map((name) => [name, still()])) as Record<
      Late,
      Spring
    >;
    this.#steps = this.#freshSteps();
    this.#ground = {
      speed: 0,
      turning: 0,
      pace: 0,
      bends: 0,
      lead: 0,
      under: this.#under,
      stepTime: 1,
      wait: 0,
      held: false,
    };
    this.#shine(0, 0, 0);
  }

  /** Another one of the same download: it shares shape, pictures and shader, not its bones. */
  another(): Sentinel {
    return this.#twin();
  }

  /** The points of the ground below its ankles, seen from the root, and whether each foot carries. */
  get feet(): readonly { readonly spot: Vector3; readonly carries: boolean }[] {
    return this.#steps.feet;
  }

  /** Forgets everything that swings, as after a jump to another place. */
  startAfresh(): void {
    this.#before = undefined;
    this.#settling = new Settling();
    this.#steps = this.#freshSteps();
    this.#collapse.whole();
    for (const spring of [...Object.values(this.#rest), ...Object.values(this.#late)]) {
      Object.assign(spring, { value: 0, speed: 0 });
    }
    this.#age = this.#turning = this.#behind = this.#exposed = 0;
    Object.assign(this.#beat, { rises: 0, lurch: 0, shield: 0, heaves: 0 });
    this.#side = 1;
    this.#kneels = false;
  }

  /**
   * Shows the next picture, `seconds` after the last one. The caller puts `root.position` on the
   * ground; `root` turns by itself.
   */
  update(seconds: number, state: SentinelState): void {
    if (this.#before?.phase === 'dead' && state.phase !== 'dead') this.startAfresh();
    const first = this.#before === undefined;
    const before = this.#before ?? state;
    let passed = Math.min(LONGEST_PAUSE, Math.max(0, seconds));
    if (first) {
      this.#speed = Math.abs(state.speed);
      this.#walks = holds(state) ? 0 : smooth(0.08, 0.9, this.#speed);
      this.#asleep = asleepIn(state);
      this.#exposed = state.exposed ? 1 : 0;
      this.#eyes = state.phase === 'windup' ? 1 : 0;
      // One that is already dead has to have fallen.
      if (state.phase === 'dead') passed = state.seconds;
    }
    const turned = first ? 0 : wrapped(state.yaw - before.yaw);
    const behind = this.#behind;
    // What is too fast to be seen is made up for later.
    if (Math.abs(turned) > TURNS.most * passed + 0.02) this.#behind = wrapped(behind - turned);
    this.#behind *= fading(passed, TURNS.after);
    const angle = turned + wrapped(this.#behind - behind);
    this.root.rotation.y = state.yaw + this.#behind + Math.PI;

    if (first || state.phase !== before.phase || state.seconds < before.seconds) {
      this.#enter(state, before, turned);
    }
    this.#late.surge.speed -= (state.speed - before.speed) * SURGES;
    if (state.blocked && !before.blocked) this.#block();
    this.#before = state;

    const steps = Math.max(1, Math.ceil(passed / STEP - 1e-6));
    const step = passed / steps;
    const turning = passed > 0 ? angle / passed : 0;
    for (let i = 1; i <= steps; i++) {
      const now =
        steps === 1
          ? state
          : { ...state, seconds: Math.max(0, state.seconds - (steps - i) * step) };
      this.#step(step, now, turning);
    }
  }

  #freshSteps(): Steps {
    const spots = (['foot_l', 'foot_r'] as const).map((name) =>
      this.#rig.joint(name).rest.clone().setY(0),
    );
    return new Steps(spots as unknown as [Vector3, Vector3]);
  }

  /** A new phase has begun, in which the rules turn the body by `turned` so far. */
  #enter(state: SentinelState, before: SentinelState, turned: number): void {
    this.#entered = true;
    if (state.phase === 'stagger') {
      this.#side = Math.abs(turned) > 0.02 ? Math.sign(turned) : -this.#side;
    }
    if (before.phase === 'strike' && state.phase === 'recover') this.#hit(STRENGTH.slam);
  }

  /** The whole body takes a blow from below. */
  #hit(strength: number): void {
    for (const name in BLOW) this.#late[name as Late].speed += (BLOW[name as Late] ?? 0) * strength;
    this.#settling.jolt(Math.min(1, strength * 0.6));
  }

  #block(): void {
    this.#late.push.speed += BLOCKED.push;
    this.#late.bow.speed += BLOCKED.bow;
    this.#late.tip.speed += BLOCKED.tip;
    this.#late.head.speed += BLOCKED.head;
    this.#late.surge.speed += BLOCKED.surge;
    this.#late.heave.speed += BLOCKED.heave;
    this.#settling.jolt(BLOCKED.rattle);
  }

  #step(seconds: number, state: SentinelState, turning: number): void {
    this.#age += seconds;
    const follow = (time: number): number => 1 - fading(seconds, time);
    this.#speed += (Math.abs(state.speed) - this.#speed) * follow(FOLLOW.speed);
    this.#turning += (turning - this.#turning) * follow(FOLLOW.turning);
    this.#asleep += (asleepIn(state) - this.#asleep) * follow(FOLLOW.asleep);
    this.#exposed += ((state.exposed ? 1 : 0) - this.#exposed) * follow(FOLLOW.exposed);
    if (state.phase === 'stagger' && state.seconds < 0.15 && Math.abs(turning) > 1) {
      this.#side = Math.sign(turning);
    }
    const death = state.phase === 'dead' ? deathClock(state.seconds, state.length) : 0;
    if (death > KNEES && !this.#kneels) {
      this.#kneels = true;
      this.#hit(STRENGTH.knees);
    }
    const posture = this.#posture(seconds, state, death);

    this.#walks +=
      ((holds(state) ? 0 : smooth(0.08, 0.9, this.#speed)) - this.#walks) * follow(FOLLOW.walks);
    const walks = this.#walks;
    this.#walkOn(seconds, state, posture, turning);
    this.#settling.advance(seconds, this.#asleep);
    this.#swingAll(seconds, walks);
    this.#poseTrunk(posture, walks);
    this.#poseShield(posture, walks, seconds);
    this.#poseFist(posture);
    if (state.phase === 'dead') this.#collapse.pose(this.#rig, death);
    const fades = seconds / EYES_FADE;
    this.#eyes = Math.min(1, Math.max(0, this.#eyes + (state.phase === 'windup' ? fades : -fades)));
    this.#shine(this.#eyes, posture.core, posture.crack);
  }

  /** The phase says where the body is to be. What it was before fades away, so nothing jumps. */
  #posture(seconds: number, state: SentinelState, death: number): Posture {
    const [wanted, shown, speeds] = [this.#wanted, this.#shown, this.#speeds];
    holdTo(wanted, state, {
      age: this.#age,
      asleep: this.#asleep,
      side: this.#side,
      death,
      exposed: this.#exposed,
    });
    const first = this.#age <= seconds;
    if (state.phase === 'dead') {
      if (first) Object.assign(this.#held, GUARD);
      else if (this.#entered) Object.assign(this.#held, shown);
      dieFrom(wanted, this.#held, death);
    }
    const { phase, length } = state;
    const t = length > 0 ? state.seconds / length : 1;
    const pace = Math.max(PACE[phase], length > 0 && phase !== 'recover' ? 5 / length : 0);
    const exact = phase === 'strike' ? 1 - smooth(EXACT_FROM, 1, t) : 1;
    // The ground has stopped whatever fell.
    const keeps = phase === 'recover' ? 0.08 : 1;
    for (const name of TRAITS) {
      const rest = this.#rest[name];
      if (first) Object.assign(rest, { value: 0, speed: 0 });
      else if (this.#entered) {
        rest.value = shown[name] - wanted[name];
        rest.speed = speeds[name] * keeps;
      }
      if (seconds > 0) swing(rest, 0, pace, TRAIT_DAMPING, seconds);
      const value = wanted[name] + rest.value * exact;
      speeds[name] = first || seconds <= 0 ? 0 : (value - shown[name]) / seconds;
      shown[name] = value;
    }
    this.#entered = false;
    return shown;
  }

  #walkOn(seconds: number, state: SentinelState, posture: Posture, turning: number): void {
    const [left, right] = this.#under;
    const { x } = this.#rig.joint('foot_l').rest;
    left.set(x * posture.wide + posture.aside, 0, this.#wanted.stance);
    right.set(-x * posture.wide + posture.aside, 0, 0);
    const [stepTime, wait] = STAMP[state.phase] ?? CALM_STAMP;
    const quick =
      state.phase === 'windup' && state.length > 0 ? Math.min(1, state.length / 0.9) : 1;
    const ground = this.#ground;
    ground.speed = state.speed;
    ground.pace = this.#speed;
    ground.bends = this.#turning;
    ground.lead = posture.ahead;
    // Turned fast, it has to hurry its feet.
    const hurry = 1 / Math.max(1, Math.abs(this.#turning) / HURRIES);
    ground.stepTime = stepTime * quick * hurry;
    ground.wait = wait * quick * hurry * hurry;
    ground.held = holds(state);
    if (seconds <= 0) return;
    ground.turning = turning;
    this.#steps.advance(seconds, ground, this.#landed);
  }

  readonly #landed = (strength: number, foot: number): void => {
    this.#hit((foot === 0 ? STRENGTH.left : STRENGTH.right) * strength);
  };

  #swingAll(seconds: number, walks: number): void {
    if (seconds <= 0) return;
    const late = this.#late;
    const weight = this.#steps.weight * WALK.sway * (WALK.stamps + (1 - WALK.stamps) * walks);
    const [left, right] = this.#steps.feet;
    const apart = left.spot.z - right.spot.z;
    // A step that is cut short does not jerk the body.
    const beat = 2 * Math.PI * this.#steps.phase(this.#ground);
    const follow = 1 - fading(seconds, FOLLOW.beat);
    const now = this.#beat;
    now.rises += (WALK.rises * Math.sin(beat / 2) * walks - now.rises) * follow;
    now.lurch += (WALK.lurch * Math.sin(beat - 0.38) * walks - now.lurch) * follow;
    now.heaves += (WALK.heaves * Math.sin(beat + 0.35) * walks - now.heaves) * follow;
    now.shield +=
      (WALK.shield * Math.sin(beat - 1.02) * walks - now.shield) *
      (1 - fading(seconds, FOLLOW.shield));
    for (const name in LATE) {
      const { pace, damping } = LATE[name as Late];
      let target = 0;
      if (name === 'sway') target = weight;
      else if (name === 'arm') target = WALK.arm * apart * walks;
      else if (name === 'bow') target = WALK.bows * walks;
      swing(late[name as Late], target, pace, damping, seconds);
    }
  }

  #poseTrunk(posture: Posture, walks: number): void {
    const rig = this.#rig;
    const late = this.#late;
    const [left, right] = this.#steps.feet;
    const sway = late.sway.value / WALK.sway;
    const surge = SURGE_MOST * Math.tanh(late.surge.value / SURGE_MOST);
    const legs = WALK.turns * (left.spot.z - right.spot.z) * walks;
    const hipsYaw = posture.hips + HIPS_FOLLOW * ((left.yaw + right.yaw) / 2) - legs;
    turnedBy(
      turn,
      hipsYaw,
      posture.lean * LEAN.hips,
      posture.tilt * 0.4 - sway * WALK.drops * walks,
    );
    place.copy(rig.joint('pelvis').rest);
    place.x += posture.aside + late.sway.value;
    place.y += -posture.down + late.heave.value + this.#beat.rises;
    place.z += posture.ahead + surge * 0.6 + this.#beat.lurch;
    rig.put('pelvis', place, turn);
    this.#lower(left, right);
    this.#poseLegs(left, right);

    const lean = posture.lean + late.bow.value + this.#beat.heaves - surge * SURGE_LEANS;
    const yaw = posture.twist + legs * WALK.against;
    const tilt = posture.tilt + sway * WALK.leans;
    turnedBy(free, yaw, lean, tilt);
    rig.turn('waist', turn.copy(rig.joint('pelvis').turn).slerp(free, LEAN.waist));
    rig.turn('chest', free);
    const chest = rig.joint('chest').turn;
    for (const name of ON_CHEST) {
      turn.copy(chest);
      this.#settling.shake(name, chest, turn, slide);
      rig.turn(name, turn, slide);
    }
    turnedBy(
      turn,
      yaw * 0.3 + posture.look,
      lean * LEAN.head + posture.nod + late.head.value * 0.35,
      tilt * 0.4 + posture.cant,
    );
    this.#settling.shake('head', chest, turn, slide);
    rig.turn('head', turn, slide);
  }

  /** On its knees they carry it: they do not go into the ground. */
  #poseLegs(left: Foot, right: Foot): void {
    const rig = this.#rig;
    for (let again = 0; again < KNEELS.tries; again++) {
      this.#poseLeg(left, 0);
      this.#poseLeg(right, 1);
      let missing = 0;
      for (const name of ['shin_l', 'shin_r'] as const) {
        const knee = rig.joint(name);
        missing = Math.max(missing, depthOf(this.#outlines[name], knee.turn) - knee.place.y);
      }
      if (missing <= 0.002) return;
      const { place: hips, turn: hipsTurn } = rig.joint('pelvis');
      place.copy(hips);
      place.y += missing * KNEELS.raises;
      rig.put('pelvis', place, turn.copy(hipsTurn));
    }
  }

  /** The hips never hang higher than both legs reach. */
  #lower(left: Foot, right: Foot): void {
    const rig = this.#rig;
    let drop = 1;
    for (const [foot, limb, thigh] of [
      [left, this.#legs[0], 'thigh_l'],
      [right, this.#legs[1], 'thigh_r'],
    ] as const) {
      ankleOf(foot, ankle);
      rig.hanging(thigh, slide);
      const level = Math.hypot(slide.x - ankle.x, slide.z - ankle.z);
      const up = Math.sqrt(Math.max(0.01, limb.reach ** 2 - level ** 2));
      drop += Math.exp((slide.y - ankle.y - up) / GIVES);
    }
    // Never less than is needed, and without a corner where it begins.
    const most = GIVES * Math.log(drop);
    place.copy(rig.joint('pelvis').place);
    // Nor does a foot that is flung far away pull them down to the ground: it is dragged along.
    const least = Math.min(SQUATS.least, place.y - SQUATS.eases);
    const above = (place.y - most - least) / SQUATS.eases;
    place.y = above > 30 ? place.y - most : least + SQUATS.eases * Math.log1p(Math.exp(above));
    rig.put('pelvis', place, turn.copy(rig.joint('pelvis').turn));
  }

  #poseLeg(foot: Foot, i: 0 | 1): void {
    const rig = this.#rig;
    const [thigh, name, tasset] = LEGS[i];
    ankleOf(foot, ankle);
    const hips = rig.joint('pelvis').turn;
    const out = (i === 0 ? 1 : -1) * KNEES_OUT;
    pole.set(out, 0, 1).applyQuaternion(hips);
    pole.x += Math.sin(foot.yaw);
    pole.z += Math.cos(foot.yaw);
    this.#legs[i].pose(ankle, pole);
    rig.turn(name, turnedBy(turn, foot.yaw, foot.roll, 0));
    turn.copy(hips).slerp(rig.joint(thigh).turn, TASSET_FOLLOWS);
    this.#settling.shake(tasset, hips, turn, slide);
    rig.turn(tasset, turn, slide);
  }

  #poseShield(posture: Posture, walks: number, seconds: number): void {
    const rig = this.#rig;
    const { sway, shield, tip, push } = this.#late;
    turnedBy(
      turn,
      posture.sturn,
      posture.spitch + tip.value * 0.5,
      posture.sroll - sway.value * 0.5 * walks,
    );
    place.set(
      posture.sx + sway.value * 0.6,
      posture.sy + shield.value,
      posture.sz + push.value + this.#beat.shield + WALK.guards * walks,
    );
    place.sub(slide.copy(this.#shieldMiddle).applyQuaternion(turn));
    lying.copy(turn);
    grip.set(0, 0, 1).applyQuaternion(lying);
    // Whatever the arm or the leaning body does, the plate stays ahead of it.
    const folds = missingFold(rig, place, grip);
    let more = 0;
    for (let again = 0; again < COVERS.tries; again++) {
      this.#holdShield(folds + more);
      const missing = missingAhead(rig, this.#outlines);
      more = Math.max(-COVERS.room, more + missing);
      if (Math.abs(missing) < 0.002 || more === -COVERS.room) break;
    }
    const needs = folds + eased(more, COVERS.eases);
    const first = this.#age <= seconds;
    this.#covers += (needs - this.#covers) * (first ? 1 : 1 - fading(seconds, FOLLOW.covers));
    this.#holdShield(this.#covers);
    // It may stand on the ground, but not in it.
    const sunk = depthOf(this.#outlines.shield, lying) - rig.joint('shield').place.y;
    if (sunk <= 0) return;
    place.y += sunk;
    this.#holdShield(this.#covers);
  }

  /** The arm holds the shield at `place`, turned like `lying`, and so many metres along `grip`. */
  #holdShield(ahead: number): void {
    ankle.copy(place).addScaledVector(grip, ahead);
    this.#shieldArm.pose(ankle, this.#shieldArm.poleTo(ankle, pole));
    this.#rig.turn('shield', lying);
    this.#poseShoulder('l');
  }

  #poseShoulder(letter: 'l' | 'r'): void {
    const rig = this.#rig;
    const chest = rig.joint('chest').turn;
    turn.copy(chest).slerp(rig.joint(`upperarm_${letter}`).turn, SHOULDER_FOLLOWS);
    this.#settling.shake(`shoulder_${letter}`, chest, turn, slide);
    rig.turn(`shoulder_${letter}`, turn, slide);
  }

  #poseFist(posture: Posture): void {
    const rig = this.#rig;
    const corners = this.#outlines.fist;
    const angle = posture.swing + this.#late.arm.value;
    const [sin, cos] = [Math.sin(angle), Math.cos(angle)];
    const held = Math.min(1, Math.max(0, posture.grip));
    lying.setFromAxisAngle(X, FLAT * posture.lay);
    rig.hanging('upperarm_r', place);
    const long = this.#slamArm.reach * posture.reach;
    const out = posture.out + WALK.clears * this.#walks * Math.max(0, Math.tanh(-this.#turning));
    const level = Math.cos(out);
    place.x -= Math.sin(out) * long;
    place.y -= cos * level * long;
    place.z += sin * level * long;
    if (held > 0) place.lerp(grip.set(posture.gx, depthOf(corners, lying), posture.gz), held);
    // Down, its elbow points back; ahead, down; and up, ahead.
    pole.set(-0.75, -sin, -cos);
    // The first time tells how far the stone would go into the ground, the second one lifts it.
    for (let again = 0; again < 2; again++) {
      this.#slamArm.pose(place, pole);
      free.copy(rig.joint('forearm_r').turn).multiply(part.setFromAxisAngle(X, posture.wrist));
      free.slerp(lying, held);
      const missing = depthOf(corners, free) - place.y;
      if (missing <= 0) break;
      place.y += missing;
    }
    rig.turn('fist', free);
    this.#poseShoulder('r');
  }

  #shine(eyes: number, core: number, crack: number): void {
    this.#light.eyes.copy(DANGER).multiplyScalar(eyes * EYES_BRIGHT);
    this.#light.core.copy(PALE).multiplyScalar(Math.max(0, core));
    this.#light.reach.value = crack;
  }
}

/** Metres that the body stays behind when it speeds up by a metre a second. */
const SURGES = 0.3;
const SURGE_MOST = 0.1;
const SURGE_LEANS = 1.1;
/** Radians a second above which it turns so fast that it hurries its feet. */
const HURRIES = 2.4;
/** Where the shield's middle is at rest (`SHIELD` in tools/assets/sentinel/body.py). */
const SHIELD_MIDDLE = new Vector3(0.2, 0.945, 0.8);
/** Metres above the ground below which the legs never pull the hips, and in which that begins. */
const SQUATS = { least: 0.52, eases: 0.05 };
/** How often it is tried how far ahead the plate has to be, how much room is looked for behind it, and
 * the metres before it is needed in which it begins to give way. */
const COVERS = { tries: 5, room: 0.12, eases: 0.02 };
const ON_CHEST = ['core', 'crest', 'slab_l', 'slab_r', 'ribs_l', 'ribs_r'] as const;
const LEGS = [
  ['thigh_l', 'foot_l', 'tasset_l'],
  ['thigh_r', 'foot_r', 'tasset_r'],
] as const;
/** Metres from the ground to the ankle of a foot that stands. */
const ANKLE = 0.15;

/** The ankle of a foot that is rolled over its toes or its heel. */
function ankleOf({ spot, yaw, roll }: Foot, target: Vector3): Vector3 {
  const edge = roll > 0 ? TOE : HEEL;
  const [sin, cos] = [Math.sin(roll), Math.cos(roll)];
  const up = ANKLE * cos + edge * sin;
  const ahead = edge + ANKLE * sin - edge * cos;
  return target.set(spot.x + Math.sin(yaw) * ahead, spot.y + up, spot.z + Math.cos(yaw) * ahead);
}

const asleepIn = ({ phase, speed }: SentinelState): number =>
  phase === 'idle' && Math.abs(speed) < 0.05 ? 1 : 0;

/** The same angle between -π and π. */
function wrapped(angle: number): number {
  return angle - 2 * Math.PI * Math.round(angle / (2 * Math.PI));
}

function skinOf(body: Object3D): SkinnedMesh {
  let skin: SkinnedMesh | undefined;
  body.traverse((item) => {
    if (item instanceof SkinnedMesh) skin = item as SkinnedMesh;
  });
  if (!skin) throw new Error('The sentinel has a skin');
  return skin;
}
