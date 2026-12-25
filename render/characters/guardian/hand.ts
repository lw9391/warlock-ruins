import { Quaternion, Vector3 } from 'three';
import { ease, swing, type Spring } from '../../heroes/spring.ts';
import { act, firmness, HANGS_AT, PALM_BACK, scratch, type Moment } from './acts.ts';
import { Glide, Two } from './glide.ts';
import { copyPose, heave, nearest, newPose, onAxes, TURNS, within, type HandPose } from './pose.ts';
import { FINGERS, STONES, type Joint, type Rig, type Side } from './rig.ts';
import { Ruin } from './ruin.ts';
import type { ShownHand } from './state.ts';

/** Seconds that a hand takes from one act into the next, or this share of a short one. */
const GLIDES = { lie: 1.2, hover: 1.15, slam: 0.9, sweep: 1.2, volley: 0.65, stuck: 0.12 };
const SHARE = { slam: 0.6, sweep: 0.88, volley: 0.6 };
/** The breath of a hovering hand: radians in a second, whole and below half health. */
const DRIFT = { calm: 1.15, angry: 2.3 };
const ANGER_TIME = 0.8;
/** How fast it may get loose or firm, in shares a second: an act may ask for it at once. */
const LOOSENS = 9;
/** Seconds in which the fingers get from hanging freely to holding on, and back. */
const GRIPS = 0.25;
/** Seconds in which rime grows over a hand that Frost slows, and falls off again. */
const RIMES = 0.2;
/** The whole hand hangs behind where it is wanted: metres for each m/s² that it is sped up. */
const HEFT = { pace: 6.5, damping: 0.42, gives: 0.011, most: 0.35, tilts: 0.35 };
/** Every joint of a finger flops: later and wider the further out it is. */
const FLOP = { paces: [15, 12, 9.5], damping: 0.36, gives: 0.011, most: 0.5, turns: 0.05 };
/** Stones that rattle after a blow: metres and radians that they are knocked about. */
const RATTLE = { pace: 31, damping: 0.16, slides: 1.3, turns: 5.5 };
/** Metres that the points of the fingers have gone into the floor while it is stuck. */
const DUG = 0.03;
/** Of the length of a finger: how far its point is from its root while it holds on. */
const REACH = 0.8;
/**
 * Two hands keep out of each other's way: one that is free rises above one that is not. Metres from
 * palm to palm, level, from which on it does, and at which it has risen by all of `above`; and
 * seconds that it sees the other one coming.
 */
const APART = { from: 4.6, at: 2.8, above: 2.45, pace: 14, damping: 0.9, sees: 0.12 };

const still = (): Spring => ({ value: 0, speed: 0 });

/** What is around a hand, seen from the root. */
export interface Around {
  readonly target: Vector3;
  /** The way in which Force pushes it: of length 1, or 0 when nothing is known. */
  readonly push: Vector3;
  /** Lets it become angry. */
  readonly worn: boolean;
  /** Radians that the head has turned to its left. */
  readonly turned: number;
  readonly other: Hand;
}

/** One stone with its own small swings. */
interface Part {
  readonly joint: Joint;
  /** How it lies as a stone of the left hand: from its parent, and its own outline. */
  readonly offset: Vector3;
  readonly outline: readonly Vector3[];
  readonly place: Vector3;
  readonly turn: Quaternion;
  readonly slide: Spring;
  readonly shake: Spring;
}
interface FingerParts {
  readonly parts: readonly [Part, Part, Part];
  /** About which it bends at rest, and the way it points. */
  readonly axis: Vector3;
  readonly way: Vector3;
  readonly lengths: readonly [number, number, number];
  readonly flops: readonly [Spring, Spring, Spring];
  /** The bends of its joints and its spread, as shown last. */
  readonly bends: Bends;
  /** What is left of the difference to them since it has got hold of the floor, or let go. */
  readonly gap: Bends;
  /** Metres that it was in the floor when it let go of it. */
  sunk: number;
}
/** Three bends and the spread, radians. */
type Bends = [number, number, number, number];

const UP = new Vector3(0, 1, 0);
const [arm, point, local] = [new Vector3(), new Vector3(), new Vector3()];
const [small, whole] = [new Quaternion(), new Quaternion()];
const [wantedNow, wantedBefore] = [newPose(), newPose()];
const wantedBends: Bends = [0, 0, 0, 0];
type Turn = 0 | 1 | 2 | 3;

/**
 * One hand. Everything is worked out as if it were the left one and mirrored at the very end, so
 * both can do everything. What an act wants comes from acts.ts; here the hand gets its weight: it
 * glides into every act, hangs behind, its fingers flop, its stones rattle, and the floor holds.
 */
export class Hand {
  readonly #rig: Rig;
  readonly #mirror: 1 | -1;
  readonly #parts: readonly Part[];
  readonly #fingers: readonly FingerParts[];
  readonly #trunk: readonly Part[];
  readonly #onItsBack: boolean;
  readonly #ruin: Ruin;
  readonly #glide = new Glide();
  readonly #poses = new Two();
  readonly #from = newPose();
  readonly #wanted = newPose();
  readonly #shown = newPose();
  readonly #target = new Vector3();
  readonly #speed = new Vector3();
  readonly #push = new Vector3();
  readonly #force = new Vector3();
  /** Where the palm is wanted, on the axes, before it lags or makes way. */
  readonly #palm = new Vector3();
  readonly #rises = still();
  #rime = 0;
  /** From 0, its fingers flop, to 1, they do not. */
  #steady = 0;
  readonly #heft: readonly [Spring, Spring, Spring] = [still(), still(), still()];
  #state: ShownHand | undefined;
  #drift: number;
  #anger = 0;
  #turned = 0;
  /** From 0, on its way whatever happens, to 1, hanging behind. */
  #loose = 0;
  #holds = false;
  /** It has got stuck once more while it was. */
  #again = false;
  /** How long the last step was that took any time, in seconds. */
  #step = 1 / 60;
  /** Seconds since the fingers have got hold of the floor or let go. */
  #gripped = Infinity;
  /** The next blow shakes the stones to other sides. */
  #blows = 0;

  constructor(rig: Rig, side: Side) {
    this.#rig = rig;
    this.#mirror = side === 'l' ? 1 : -1;
    this.#onItsBack = side === 'r';
    this.#drift = this.#firstDrift;
    const mirrored = (v: Vector3): Vector3 => v.clone().setX(v.x * this.#mirror);
    const parts = new Map(
      STONES.map((name) => {
        const joint = rig.joint(`${name}_${side}`);
        const part: Part = {
          joint,
          offset: mirrored(joint.offset),
          outline: joint.outline.map(mirrored),
          place: new Vector3(),
          turn: new Quaternion(),
          slide: still(),
          shake: still(),
        };
        return [name, part] as const;
      }),
    );
    const part = (name: (typeof STONES)[number]): Part => {
      const found = parts.get(name);
      if (!found) throw new Error(`No ${name}`);
      return found;
    };
    this.#parts = [...parts.values()];
    this.#trunk = [part('palm'), part('edge'), part('wrist')];
    this.#fingers = FINGERS.map((name) => {
      const three = [part(`${name}_1`), part(`${name}_2`), part(`${name}_3`)] as const;
      const way = three[1].offset.clone().setY(0).normalize();
      // To the point of the stone, which may have broken off on one hand but not on the other.
      const last = Math.max(...three[2].outline.map((corner) => corner.dot(way)));
      return {
        parts: three,
        way,
        axis: new Vector3().crossVectors(UP, way),
        lengths: [three[1].offset.length(), three[2].offset.length(), last],
        flops: [still(), still(), still()],
        bends: [0, 0, 0, 0],
        gap: [0, 0, 0, 0],
        sunk: 0,
      };
    });
    this.#ruin = new Ruin(
      this.#parts.map(({ joint, outline }) => ({ rest: mirrored(joint.rest), outline })),
      side === 'l' ? 1 : 2,
    );
  }

  /** The two hands never breathe together. */
  get #firstDrift(): number {
    return this.#mirror > 0 ? 0.4 : 2.9;
  }

  startAfresh(): void {
    this.#state = undefined;
    this.#drift = this.#firstDrift;
    this.#anger = 0;
    this.#blows = this.#loose = this.#rime = this.#steady = 0;
    this.#holds = false;
    this.#gripped = Infinity;
    this.#glide.stop();
    this.#speed.set(0, 0, 0);
    this.#offset.set(0, 0, 0);
    const springs = [
      ...this.#heft,
      this.#rises,
      ...this.#parts.flatMap(({ slide, shake }) => [slide, shake]),
      ...this.#fingers.flatMap(({ flops }) => flops),
    ];
    for (const spring of springs) Object.assign(spring, still());
  }

  /** Where the point of a finger is, seen from the root: there a shot of a volley starts. */
  tip(finger: number, to: Vector3): Vector3 {
    const found = this.#fingers[finger];
    if (!found) throw new Error(`There is no finger ${finger}`);
    const { parts, way, lengths } = found;
    const { place, turn } = parts[2];
    to.copy(way).multiplyScalar(lengths[2]).applyQuaternion(turn).add(place);
    return to.setX(to.x * this.#mirror);
  }

  /** Where its palm will be in some seconds, if it does not make way for the other hand; from the root. */
  palm(to: Vector3, soon: number): Vector3 {
    to.copy(this.#palm).addScaledVector(this.#speed, soon);
    return to.setX(to.x * this.#mirror);
  }

  /** How free it is to go another way than its act wants, 0 to 1. */
  get free(): number {
    return this.#state && this.#state.act !== 'dead' ? 1 - firmness(this.#state) : 0;
  }

  /** `turned` is how far the head has turned to its left, in radians. */
  update(seconds: number, state: ShownHand, { target, push, worn, turned, other }: Around): void {
    this.#turned = turned * this.#mirror;
    this.#target.copy(target).setX(target.x * this.#mirror);
    this.#force.copy(push).setX(push.x * this.#mirror);
    // The rules say where a finger is that shoots, so it does not flop then.
    const steady = Number(state.act === 'volley' && state.phase !== 'recover') - this.#steady;
    this.#steady += Math.max(-LOOSENS * seconds, Math.min(LOOSENS * seconds, steady));
    const rimes = Number(state.slowed) - this.#rime;
    this.#rime += Math.max(-seconds / RIMES, Math.min(seconds / RIMES, rimes));
    this.#anger += (Number(worn) - this.#anger) * (1 - Math.exp(-seconds / ANGER_TIME));
    this.#drift += seconds * (DRIFT.calm + (DRIFT.angry - DRIFT.calm) * this.#anger);
    const before = this.#state;
    const moved = this.#moved(state);
    const changed =
      before?.act !== state.act ||
      // The latter two should not happen, but if the rules change their mind it does not jump.
      (isBlow(state) && (before.phase !== state.phase || before.length !== state.length)) ||
      moved ||
      state.seconds < before.seconds - 1e-6;
    if (changed) this.#enter(state, before);
    this.#state = state;
    if (state.act === 'dead') {
      this.#ruin.pose(state.seconds, state.length);
      this.#showRuin();
      return;
    }
    this.#ask(state, this.#wanted);
    if (changed && before) this.#begin(state, before, seconds);
    copyPose(this.#wanted, this.#shown);
    this.#glide.add(seconds, this.#shown);
    // A hand that has only just appeared does not come flying from anywhere.
    if (!before) this.#poses.push(this.#shown);
    // Kept as it is on its way, without what hangs behind: that is added again to every picture.
    if (seconds > 0 || !before) this.#poses.push(this.#shown);
    onAxes(this.#shown.place, this.#palm);
    this.#sway(seconds, state);
    this.#makeWay(seconds, other);
    if (seconds > 0) this.#step = seconds;
    this.#swingStones(seconds);
    this.#build(state, seconds);
    this.#show();
  }

  /** Whether a blow has been given another target on its way. */
  #moved({ act: now, phase }: ShownHand): boolean {
    const moved = this.#aimed.distanceToSquared(this.#target) > 1e-6;
    this.#aimed.copy(this.#target);
    return moved && phase !== 'recover' && ['slam', 'sweep', 'stuck'].includes(now);
  }
  readonly #aimed = new Vector3();

  #ask(state: ShownHand, to: HandPose): void {
    const moment: Moment = {
      state,
      push: this.#force,
      rime: ease(this.#rime),
      target: this.#target,
      from: this.#from,
      drift: this.#drift,
      anger: this.#anger,
      turned: this.#turned,
      onItsBack: this.#onItsBack,
    };
    act(moment, to);
  }

  /** Another act has begun. */
  #enter(state: ShownHand, before: ShownHand | undefined): void {
    copyPose(this.#poses.now, this.#from);
    // Counted so that it goes the short way round to where it will hang, whichever way that is.
    this.#from.place.x = nearest(this.#from.place.x, this.#turned + HANGS_AT);
    this.#again = state.act === 'stuck' && before?.act === 'stuck';
    if (state.act === 'dead') {
      if (!before) {
        // It was already dead when it was seen first.
        this.#ask({ ...state, act: 'lie' }, this.#shown);
        onAxes(this.#shown.place, this.#palm);
        this.#build({ ...state, act: 'lie' }, 0);
      }
      this.#ruin.begin(this.#parts, this.#speed);
      return;
    }
    const lands = state.act === 'slam' && state.phase === 'strike';
    if (lands || (state.act === 'stuck' && before?.act === 'slam' && before.phase === 'windup')) {
      this.#knock(1);
    } else if (state.act === 'thrown') this.#knock(0.8);
  }

  /** Glides from what was shown last into the act that has just begun. */
  #begin(state: ShownHand, before: ShownHand, seconds: number): void {
    const { act: next, phase, length } = state;
    if (next === 'thrown' || before.act === 'dead') {
      this.#glide.stop();
      return;
    }
    // It has gone on to the end by itself: the blow begins exactly where the wind-up has led.
    const left = before.length - before.seconds;
    const goesOn = next !== 'hover' && phase === 'strike' && before.phase === 'windup';
    if (goesOn && before.act === next && left <= seconds + 1e-3) {
      this.#glide.stop();
      return;
    }
    // Both as they were a step ago, when it was still on its old way.
    this.#ask({ ...state, seconds: state.seconds - seconds }, wantedNow);
    this.#ask({ ...state, seconds: state.seconds - seconds - this.#step }, wantedBefore);
    let time: number = next === 'wake' || next === 'dead' ? GLIDES.hover : GLIDES[next];
    if (isBlow(state)) {
      const share = SHARE[state.act];
      if (phase === 'windup') time = Math.min(time, share * length);
      // The way back starts where the hand is, but takes its speed along.
      else time = phase === 'recover' ? 0.6 * length : Math.min(0.1, 0.3 * length);
      // On its way in time, even if it has been sent there late.
      time = Math.min(time, Math.max(0, length - state.seconds));
    }
    this.#glide.begin(
      [this.#poses.before, this.#poses.now],
      [wantedBefore, wantedNow],
      this.#step,
      time,
    );
  }

  /** The stones of the hand are shaken by a blow. */
  #knock(strength: number): void {
    this.#blows++;
    this.#parts.forEach(({ slide, shake }, i) => {
      if (i === 0) return;
      const chance = Math.sin(i * 12.9 + this.#blows * 7.7);
      slide.speed += RATTLE.slides * strength * (0.6 + 0.4 * chance);
      shake.speed += RATTLE.turns * strength * Math.sin(i * 5.1 + this.#blows * 3.3);
    });
  }

  /** The hand lags behind and swings past, unless it touches something. */
  #sway(seconds: number, state: ShownHand): void {
    if (seconds <= 0) return;
    point.copy(this.#palm).sub(onAxes(this.#poses.before.place, local)).divideScalar(seconds);
    this.#push.copy(point).sub(this.#speed).divideScalar(seconds);
    this.#speed.copy(point);
    const wants = 1 - firmness(state) - this.#loose;
    this.#loose += Math.max(-LOOSENS * seconds, Math.min(LOOSENS * seconds, wants));
    const { pace, damping, gives, most, tilts } = HEFT;
    const hangs = this.#heft.map((spring, i) => {
      const wanted = -most * Math.tanh((gives * this.#push.getComponent(i)) / most);
      swing(spring, wanted, pace, damping, seconds);
      return spring.value * this.#loose;
    });
    const [x = 0, y = 0, z = 0] = hangs;
    this.#shown.turn.premultiply(small.setFromAxisAngle(arm.set(0, 0, 1), tilts * x));
    this.#shown.turn.premultiply(small.setFromAxisAngle(arm.set(1, 0, 0), -tilts * z - tilts * y));
    this.#offset.set(x, y, z);
  }
  readonly #offset = new Vector3();

  get #waits(): boolean {
    return this.#state?.act === 'hover';
  }

  /** Above the other hand, if it comes near. */
  #makeWay(seconds: number, other: Hand): void {
    if (seconds <= 0) return;
    const { from, at, above, pace, damping, sees } = APART;
    other.palm(point, sees).setX(point.x * this.#mirror);
    const level = Math.hypot(this.#palm.x - point.x, this.#palm.z - point.z);
    const higher = this.#palm.y - point.y;
    // Of two that are free the one that only waits lets the other pass.
    const same = this.#waits === other.#waits;
    const stays = other.free > 0.5 && (same ? higher < 0 : other.#waits);
    const yields = stays ? 0 : this.free;
    const wanted = yields * heave(within(from, at, level)) * Math.max(0, above - higher);
    swing(this.#rises, wanted, pace, damping, seconds);
    this.#offset.y += this.#rises.value;
  }

  #swingStones(seconds: number): void {
    if (seconds <= 0) return;
    whole.copy(this.#shown.turn).invert();
    local.copy(this.#push).applyQuaternion(whole);
    for (const { flops } of this.#fingers) {
      flops.forEach((spring, i) => {
        const wanted = FLOP.most * Math.tanh((FLOP.gives * (1 + 0.5 * i) * local.y) / FLOP.most);
        swing(spring, wanted, FLOP.paces[i] ?? 10, FLOP.damping, seconds);
      });
    }
    for (const { slide, shake } of this.#parts) {
      swing(slide, 0, RATTLE.pace, RATTLE.damping, seconds);
      swing(shake, 0, RATTLE.pace * 0.8, RATTLE.damping, seconds);
    }
  }

  /** Puts all stones together, palm first, and keeps them out of the floor. */
  #build(state: ShownHand, seconds: number): void {
    const { turn, fingers } = this.#shown;
    const [palm, edge, wrist] = this.#trunk;
    if (!palm || !edge || !wrist) return;
    palm.place.copy(this.#palm).add(this.#offset);
    palm.turn.copy(turn);
    this.#attach(edge, palm);
    this.#attach(wrist, palm);
    let deepest = Infinity;
    for (const part of this.#trunk) deepest = Math.min(deepest, lowest(part));
    if (deepest < 0) for (const part of this.#trunk) part.place.y -= deepest;

    const holds = state.act === 'stuck';
    const changed = holds !== this.#holds || this.#again;
    this.#holds = holds;
    this.#again = false;
    this.#gripped = changed ? 0 : this.#gripped + seconds;
    const left = 1 - heave(this.#gripped / GRIPS);
    this.#fingers.forEach((finger, i) => {
      const { bends, gap, flops } = finger;
      const at = i * TURNS;
      if (changed) finger.sunk = Math.max(0, -this.#deepest(finger));
      if (holds) this.#hold(finger, i, state, palm, wantedBends);
      else {
        flops.forEach((flop, joint) => {
          wantedBends[joint as Turn] = (fingers[at + joint] ?? 0) + flop.value * (1 - this.#steady);
        });
        wantedBends[3] = fingers[at + 3] ?? 0;
      }
      wantedBends.forEach((wanted, turn) => {
        const which = turn as Turn;
        if (changed) gap[which] = bends[which] - wanted;
        bends[which] = wanted + gap[which] * left;
      });
      this.#bend(finger, palm);
      if (holds) return;
      // What would go into the floor is bent up by it, joint by joint. A claw that has just got free
      // comes out of it little by little.
      const may = finger.sunk * left;
      for (let round = 0; round < 3; round++) this.#lift(finger, palm, may);
      // Pressed flat it has no way left but up.
      const lift = -this.#deepest(finger) - may;
      if (lift > 0) for (const part of finger.parts) part.place.y += lift;
    });
  }

  /** The height of its lowest point as it was built last. */
  #deepest({ parts }: FingerParts): number {
    return Math.min(lowest(parts[0]), lowest(parts[1]), lowest(parts[2]));
  }

  /** `may` is how deep it may be in the floor. */
  #lift(finger: FingerParts, palm: Part, may: number): void {
    finger.parts.forEach((part, joint) => {
      const deep = -lowest(part, point) - may;
      if (deep <= 1e-4) return;
      const reach = Math.max(0.08, Math.hypot(point.x - part.place.x, point.z - part.place.z));
      finger.bends[joint as Turn] -= Math.atan2(deep, reach) * this.#palmUp(palm);
      this.#bend(finger, palm);
    });
  }

  /** 1 when the palm looks down, -1 when it looks up: which way a finger gets out of the floor. */
  #palmUp(palm: Part): number {
    return arm.copy(UP).applyQuaternion(palm.turn).y >= 0 ? 1 : -1;
  }

  /** Lets a stone sit on its parent, as at rest, but for its own small swings. */
  #attach(part: Part, parent: Part): void {
    part.turn
      .copy(parent.turn)
      .multiply(small.setFromAxisAngle(arm.set(0, 0, 1), part.shake.value));
    part.place
      .copy(part.offset)
      .setY(part.offset.y + part.slide.value)
      .applyQuaternion(parent.turn)
      .add(parent.place);
  }

  #bend({ parts, axis, bends }: FingerParts, palm: Part): void {
    let parent = palm;
    parts.forEach((part, i) => {
      part.place
        .copy(part.offset)
        .setY(part.offset.y + part.slide.value * (i + 1) * 0.5)
        .applyQuaternion(parent.turn)
        .add(parent.place);
      part.turn.copy(parent.turn);
      if (i === 0) part.turn.multiply(small.setFromAxisAngle(UP, bends[3]));
      part.turn.multiply(small.setFromAxisAngle(axis, bends[i] ?? 0));
      part.turn.multiply(small.setFromAxisAngle(arm.set(0, 0, 1), part.shake.value * 0.6));
      parent = part;
    });
  }

  /** The point of a finger stays in the floor, however the palm heaves. */
  #hold(finger: FingerParts, index: number, state: ShownHand, palm: Part, to: Bends): void {
    const [l1, l2, l3] = finger.lengths;
    // Where it has bitten into the floor: seen from a hand that lies flat on its target.
    const reach = (l1 + l2 + l3) * REACH - scratch(index, state);
    const base = finger.parts[0].offset;
    const spread = this.#shown.fingers[index * TURNS + 3] ?? 0;
    local.copy(finger.way).applyAxisAngle(UP, spread).multiplyScalar(reach).add(base).setY(0);
    const yaw = Math.atan2(this.#target.x, this.#target.z);
    point.copy(local).applyAxisAngle(UP, yaw);
    point.x += this.#target.x - Math.sin(yaw) * PALM_BACK;
    point.z += this.#target.z - Math.cos(yaw) * PALM_BACK;
    point.y = -DUG;
    // The same point, seen from the root of the finger.
    whole.copy(palm.turn).invert();
    point.sub(palm.place).applyQuaternion(whole).sub(base);
    const side = Math.atan2(point.x, point.z) - Math.atan2(finger.way.x, finger.way.z);
    const level = Math.hypot(point.x, point.z);
    const far = Math.min(Math.hypot(level, point.y), (l1 + l2 + l3) * 0.995);
    // The second and third joint bend together; the more, the shorter the finger.
    let [low, high] = [0, 2.2];
    for (let i = 0; i < 16; i++) {
      const middle = (low + high) / 2;
      const { x, y } = chain(finger.lengths, middle);
      if (Math.hypot(x, y) > far) low = middle;
      else high = middle;
    }
    const { x, y } = chain(finger.lengths, low);
    const first = Math.atan2(-point.y, level) - Math.atan2(y, x);
    to[0] = first;
    to[1] = low;
    to[2] = low * LAST;
    to[3] = side;
  }

  #show(): void {
    for (const { joint, place, turn } of this.#parts) this.#write(joint, place, turn);
  }

  #showRuin(): void {
    this.#parts.forEach(({ joint }, i) => {
      this.#ruin.place(i, point, whole);
      this.#write(joint, point, whole);
    });
  }

  #write(joint: Joint, place: Vector3, turn: Quaternion): void {
    if (this.#mirror > 0) {
      this.#rig.put(joint, place, turn);
      return;
    }
    arm.copy(place).setX(-place.x);
    this.#rig.put(joint, arm, small.set(turn.x, -turn.y, -turn.z, turn.w));
  }
}

/** How much of the second joint's bend the third one has while a finger holds on. */
const LAST = 0.7;

const isBlow = (state: ShownHand): state is ShownHand & { act: keyof typeof SHARE } =>
  state.act === 'slam' || state.act === 'sweep' || state.act === 'volley';

/** The point of a finger whose first joint is straight: ahead and towards the palm. */
function chain(
  [l1, l2, l3]: readonly [number, number, number],
  bent: number,
): { x: number; y: number } {
  const last = bent * (1 + LAST);
  return {
    x: l1 + l2 * Math.cos(bent) + l3 * Math.cos(last),
    y: l2 * Math.sin(bent) + l3 * Math.sin(last),
  };
}

const corner = new Vector3();

/** How high the lowest point of a stone is, and where. */
export function lowest(
  { outline, place, turn }: Pick<Part, 'outline' | 'place' | 'turn'>,
  where?: Vector3,
): number {
  let low = Infinity;
  for (const point of outline) {
    corner.copy(point).applyQuaternion(turn).add(place);
    if (corner.y >= low) continue;
    low = corner.y;
    where?.copy(corner);
  }
  return low;
}
