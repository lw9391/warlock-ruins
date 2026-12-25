import { Quaternion, Vector3 } from 'three';
import {
  bend,
  copyPose,
  facing,
  heave,
  hump,
  mixPose,
  newPose,
  shape,
  tilt,
  within,
  type HandPose,
} from './pose.ts';
import { shareOf, shotAt, sweepAngle, sweepHalf, type HandState } from './state.ts';

/** What an act is worked out from. All places are seen from the root, mirrored for the right hand. */
export interface Moment {
  readonly state: HandState;
  readonly target: Vector3;
  /** The hand as it was when the act began. */
  readonly from: HandPose;
  /** Goes on with the breath of the hand, in radians, and faster when it is angry. */
  readonly drift: number;
  /** From 0, whole, to 1, below half health. */
  readonly anger: number;
  /** Radians that the head has turned to its left: the hands stay at its sides. */
  readonly turned: number;
  /** One of the two lies on its back before the fight. */
  readonly onItsBack: boolean;
}

/** Where a hand hangs between two blows, and how far it drifts. */
const HOVER = {
  place: new Vector3(2.95, 1.95, 1.6),
  angry: new Vector3(2.65, 2.3, 2.1),
  drift: new Vector3(0.13, 0.17, 0.12),
  fingers: new Vector3(-0.3, -0.42, 0.85),
  back: new Vector3(0.3, 0.9, 0.35),
};
/** The middle of the palm above the floor when the hand lies on it. */
const LYING = 0.17;
/** From the middle of a flat hand back to the middle of its palm. */
export const PALM_BACK = 0.34;
const SLAM = {
  high: 3.0,
  /** Metres that it is held back towards the head, and that it goes on rising while it waits. */
  back: 1.15,
  creeps: 0.2,
  /** How far the raised hand stands up: the player sees its palm. */
  stands: 0.95,
  /** Seconds that it falls, or this share of a very short wind-up. */
  falls: 0.24,
  share: 0.3,
  /** Metres to the side in which it is swung up. */
  swings: 0.55,
};
const SWEEP = {
  /** Radians behind the start of its arc, metres above the floor and lean while it is drawn back. */
  behind: 0.24,
  high: 1.05,
  leans: 0.3,
  /** The middle of the palm above the floor when the hand stands on its edge. */
  edge: 0.45,
  /** Shares of the wind-up at which it comes down to the floor, and is there, and starts to run. */
  drops: 0.52,
  lies: 0.76,
  runs: 0.84,
};
const VOLLEY = {
  place: new Vector3(2.3, 2.55, 2.6),
  /** How far the hand stands up, so that the player sees its palm and every finger. */
  raised: 1.05,
  /** Radians that a finger is folded in before its shot, and thrown past straight by it. */
  folds: 0.85,
  past: 0.2,
  /** Shares of the strike: a last clench, the flick itself, and until the finger is still. */
  clenches: 0.11,
  snaps: 0.05,
  settles: 0.12,
  kicks: 0.12,
};
const STUCK = {
  /** Seconds in which nothing moves at all. */
  frozen: 0.45,
  /** Pulls in a second, and metres that the palm is heaved up in one. */
  pulls: 0.85,
  lifts: 0.2,
  drags: 0.07,
  tilts: 0.36,
  shakes: 0.014,
};
const THROWN = {
  /** Where it comes to a stop, and how much higher it flies on the way. */
  to: new Vector3(3.7, 1.55, -0.2),
  high: 1.5,
  /** Shares of the act: it flies until the first, hangs limp, and comes back after the second. */
  flies: 0.34,
  comes: 0.62,
  tumbles: 2,
};

const [way, back, there] = [new Vector3(), new Vector3(), new Vector3()];
const spin = new Quaternion();
const spare = newPose();
const UP = new Vector3(0, 1, 0);
const TUMBLE = new Vector3(0.75, 0.35, 0.55).normalize();

/** Fills `to` with the hand as an act wants it at a moment. Nothing here remembers anything. */
export function act(moment: Moment, to: HandPose): void {
  const { state } = moment;
  switch (state.act) {
    case 'lie':
      lie(moment, to);
      return;
    case 'wake':
      wake(moment, to);
      return;
    case 'slam':
    case 'sweep':
    case 'volley':
      if (state.phase === 'recover') recover(moment, to);
      else if (state.act === 'slam') slam(moment, to);
      else if (state.act === 'sweep') sweep(moment, to);
      else volley(moment, to);
      return;
    case 'stuck':
      stuck(moment, to);
      return;
    case 'thrown':
      thrown(moment, to);
      return;
    case 'hover':
    case 'dead':
      hover(moment, to);
  }
}

function hover({ drift, anger, turned }: Moment, to: HandPose): void {
  const { place, angry, drift: size, fingers, back: up } = HOVER;
  to.place.lerpVectors(place, angry, anger);
  to.place.x += size.x * Math.sin(drift * 0.62);
  to.place.y += size.y * Math.sin(drift);
  to.place.z += size.z * Math.sin(drift * 0.43 + 1);
  facing(fingers, up, to.turn);
  const sway = Math.sin(drift - 0.7);
  tilt(to.turn, 0.09 * sway - 0.12 * anger, 0.06 * Math.sin(drift * 0.62 - 0.8), 0.07 * sway);
  shape(to, 'relaxed');
  shape(to, 'claw', 0.75 * anger);
  // The fingers are never still: a slow wave runs through them.
  for (let i = 0; i < 5; i++) {
    bend(to, i, (0.09 + 0.05 * anger) * Math.sin(drift * 1.35 - i * 0.62), 0.9);
  }
  to.place.applyAxisAngle(UP, turned);
  to.turn.premultiply(spin.setFromAxisAngle(UP, turned));
}

/** A dead thing on the floor, the one on its palm, the other on its back. */
function lie({ onItsBack }: Moment, to: HandPose): void {
  to.place.set(onItsBack ? 2.75 : 2.45, LYING, onItsBack ? 1.0 : 1.55);
  way.set(onItsBack ? 0.55 : -0.25, 0, 1);
  back.set(onItsBack ? 0.16 : 0.03, onItsBack ? -1 : 1, 0);
  facing(way, back, to.turn);
  shape(to, onItsBack ? 'limp' : 'relaxed');
  if (onItsBack) for (let i = 0; i < 4; i++) bend(to, i, 0.12 * i - 0.2);
  else bend(to, 1, -0.2);
}

/** Finger by finger, then the hand itself, which is too heavy for it at first. */
function wake(moment: Moment, to: HandPose): void {
  const t = shareOf(moment.state);
  lie(moment, spare);
  hover(moment, to);
  const rises = heave(within(0.42, 0.98, t));
  const turns = heave(within(0.36, 0.86, t));
  const { x: endX, y: endY, z: endZ } = to.place;
  mixPose(spare, to, turns, to);
  to.place.set(endX, endY, endZ).lerp(spare.place, 1 - rises);
  // The wrist comes first and the points of the fingers are dragged after it.
  tilt(to.turn, 0.55 * hump(0.4, 0.9, t) * (moment.onItsBack ? 0.4 : 1), 0, 0);
  // A first try that fails.
  to.place.y += 0.16 * hump(0.3, 0.44, t);
  for (let i = 0; i < 5; i++) {
    const starts = 0.1 + 0.055 * (i < 4 ? 3 - i : 4);
    bend(to, i, 0.75 * hump(starts, starts + 0.2, t) - 0.45 * hump(starts + 0.12, 0.62, t));
  }
}

/** Flat on the floor on its target; `grip` digs the fingers in. */
function pressed(target: Vector3, grip: number, to: HandPose): void {
  way.set(target.x, 0, target.z).normalize();
  to.place
    .copy(target)
    .addScaledVector(way, -PALM_BACK)
    .setY(LYING + 0.05 * grip);
  facing(way, back.set(0, 1, 0), to.turn);
  shape(to, 'flat');
  shape(to, 'claw', grip);
}

function slam({ state, target, drift }: Moment, to: HandPose): void {
  const { seconds, length, slowed } = state;
  if (state.phase === 'strike') {
    pressed(target, 0.7 * heave(within(0.1, 1, shareOf(state))), to);
    return;
  }
  const t = shareOf(state);
  // A slowed hand falls half as fast by itself: its seconds pass more slowly.
  const falls = Math.min(SLAM.falls, SLAM.share * length);
  const starts = length > 0 ? 1 - falls / length : 0;
  const up = within(0, starts, t);
  const down = within(starts, 1, t);
  const fallen = down ** 2.3;
  way.set(target.x, 0, target.z).normalize();
  const swing = SLAM.swings * hump(0, 0.75, up) - 0.12 * hump(0, 0.3, up);
  to.place.copy(target).addScaledVector(way, -PALM_BACK - SLAM.back * (1 - heave(down)));
  // To its own side of the way to the target.
  to.place.x += way.z * swing;
  to.place.z -= way.x * swing;
  const high = SLAM.high + SLAM.creeps * up - LYING;
  to.place.y = LYING + high * (1 - fallen);
  facing(way, back.set(0, 1, 0), to.turn);
  // Raised, its palm looks at the player. It lies flat a moment before it lands.
  const stands = SLAM.stands * (0.8 + 0.2 * up) * (1 - heave(within(0, 0.92, down)));
  tilt(to.turn, -stands, 0, 0);
  shape(to, 'open');
  shape(to, 'flat', heave(within(0.35, 1, down)));
  if (slowed) {
    // Rime has stiffened the fingers half way.
    shape(to, 'claw', 0.55 * (1 - down));
    return;
  }
  const strain = heave(up) * (1 - down);
  to.place.y += 0.012 * strain * Math.sin(seconds * 47);
  for (let i = 0; i < 5; i++) bend(to, i, 0.05 * strain * Math.sin(drift * 3 + seconds * 9 - i));
}

/** On its edge on the floor, the palm ahead, at an angle around the head. */
function onEdge(angle: number, radius: number, lean: number, to: HandPose): void {
  way.set(Math.sin(angle), 0, Math.cos(angle));
  back.set(way.z, 0, -way.x);
  to.place.copy(way).multiplyScalar(radius - PALM_BACK);
  to.place.y = SWEEP.edge;
  facing(way, back, to.turn);
  tilt(to.turn, 0, 0, lean);
}

function sweep({ state, target }: Moment, to: HandPose): void {
  const radius = Math.max(1.6, Math.hypot(target.x, target.z));
  const middle = Math.atan2(target.x, target.z);
  const half = sweepHalf(radius);
  const t = shareOf(state);
  if (state.phase === 'strike') {
    // It bites, gets loose, and leans into its way.
    const lean = 0.3 * heave(within(0, 0.35, t)) - 0.12 * Math.sin(t * 22) * (1 - t);
    onEdge(middle + half * sweepAngle(t), radius, lean, to);
    shape(to, 'blade');
    return;
  }
  const { behind, high, leans, drops, lies, runs } = SWEEP;
  const off = (1 - within(runs, 1, t) ** 1.8) * behind;
  const lifted = 1 - within(drops, lies, t) ** 2;
  const drawn = heave(within(0, drops, t)) * (1 - heave(within(runs, 1, t)));
  onEdge(middle + half + off, radius, -leans * drawn, to);
  to.place.y += high * lifted + 0.03 * hump(lies, lies + 0.09, t);
  shape(to, 'open');
  shape(to, 'blade', heave(within(0.3, lies, t)));
}

function volley({ state, target, turned }: Moment, to: HandPose): void {
  const t = shareOf(state);
  const strikes = state.phase === 'strike';
  to.place.copy(VOLLEY.place).applyAxisAngle(UP, turned);
  // At the breast of whom it aims at.
  way
    .copy(target)
    .setY(target.y + 1.1)
    .sub(to.place)
    .normalize();
  there.copy(way).setY(way.y + VOLLEY.raised);
  back.copy(way).negate().setY(1);
  facing(there, back, to.turn);
  shape(to, 'fan');
  const { folds, past, clenches, snaps, settles, kicks } = VOLLEY;
  const ready = strikes ? 1 : heave(within(0.1, 0.7, t));
  let kick = 0;
  for (let i = 0; i < 5; i++) {
    // Spread and pointed first, then folded one after the other. Each shot flicks one straight
    // again, so that the fingers still folded are the shots still to come.
    let fold = heave(within(0.34 + 0.07 * i, 0.62 + 0.07 * i, t));
    if (strikes) {
      const after = t - shotAt(i);
      const open = within(-snaps, 0, after) ** 1.3;
      fold = (1 - open) * (1 + 0.14 * heave(within(-clenches, -snaps, after)));
      if (after > 0) {
        fold = -(past / folds) * Math.exp(-after / (settles / 3)) * Math.cos((after / settles) * 5);
        kick += (1 - Math.exp(-after * 40)) * Math.exp(-after * 16);
      }
    }
    bend(to, i, folds * fold, 1.1);
  }
  to.place.addScaledVector(way, -kicks * kick - 0.18 * ready * (strikes ? 1 - t : 1));
  tilt(to.turn, -0.1 * kick, 0, 0);
  if (!strikes) to.place.y += 0.01 * ready * Math.sin(state.seconds * 43);
}

/** How hard it pulls, 0 to 1. Every pull starts slowly, breaks off, and is a little wilder. */
function pull(seconds: number, length: number): number {
  const since = seconds - STUCK.frozen;
  if (since <= 0) return 0;
  const beat = (since * STUCK.pulls) % 1;
  const wilder = 0.65 + 0.35 * within(STUCK.frozen, Math.max(1, length), seconds);
  return wilder * heave(within(0, 0.62, beat)) * (1 - heave(within(0.72, 0.98, beat)));
}

function stuck({ state, target }: Moment, to: HandPose): void {
  const { seconds, length } = state;
  pressed(target, 0.7, to);
  const pulls = pull(seconds, length);
  to.place.y += STUCK.lifts * pulls;
  way.set(target.x, 0, target.z).normalize();
  to.place.addScaledVector(way, -STUCK.drags * pulls);
  const shake = STUCK.shakes * pulls;
  to.place.x += shake * Math.sin(seconds * 71);
  to.place.y += shake * Math.sin(seconds * 83);
  tilt(
    to.turn,
    STUCK.tilts * pulls,
    0.05 * pulls * Math.sin(seconds * 3.1),
    0.1 * Math.sin(seconds * 2.3) * pulls,
  );
}

/** Where the points of the fingers hold on while it is stuck: how far each has scratched, metres. */
export function scratch(finger: number, { seconds }: HandState): number {
  const since = seconds - STUCK.frozen - 0.11 * finger;
  if (since <= 0) return 0;
  const beat = (since * STUCK.pulls) % 1;
  return 0.08 * within(0.3, 0.42, beat) * (1 - heave(within(0.8, 1, beat)));
}

/** Hit by Force: it spins away, hangs limp for a while and slowly comes back. */
function thrown(moment: Moment, to: HandPose): void {
  const { state, from } = moment;
  const t = shareOf(state);
  const { flies, comes, tumbles, high } = THROWN;
  hover(moment, to);
  const comesBack = heave(within(comes, 1, t));
  const flight = within(0, flies, t);
  const gone = 1 - (1 - flight) ** 2.2;
  // Limp, the fingers hanging down.
  way.copy(THROWN.to).applyAxisAngle(UP, moment.turned);
  there.lerpVectors(from.place, way, gone);
  there.y += 4 * high * flight * (1 - flight);
  there.y -= 0.22 * heave(within(flies, comes, t));
  spare.place.copy(there);
  facing(way.set(0.1, -0.75, 0.65), back.set(0.5, 0.6, 0.6), spare.turn);
  spare.turn.slerpQuaternions(from.turn, spare.turn, heave(flight));
  spin.setFromAxisAngle(TUMBLE, -2 * Math.PI * tumbles * gone);
  spare.turn.premultiply(spin);
  copyFingers(from, spare);
  shape(spare, 'limp', heave(within(0.02, flies, t)));
  for (let i = 0; i < 5; i++)
    bend(spare, i, 0.5 * Math.sin(flight * 13 - i) * (1 - flight) * flight);
  mixPose(spare, to, comesBack, to);
}

/** Back to where it hangs, in a bow: the wrist leads and the fingers trail. */
function recover(moment: Moment, to: HandPose): void {
  const { state, from } = moment;
  const t = shareOf(state);
  hover(moment, to);
  const rises = heave(within(0, 1, t));
  copyPose(from, spare);
  mixPose(spare, to, rises, to);
  const far = from.place.distanceTo(to.place);
  to.place.y += 0.18 * far * hump(0, 1, t);
  to.place.z -= 0.1 * hump(0, 0.9, t);
  tilt(to.turn, (from.place.y < 1 ? 0.5 : 0.1) * hump(0.02, 0.85, t), 0, 0);
}

function copyFingers(from: HandPose, to: HandPose): void {
  from.fingers.forEach((value, i) => (to.fingers[i] = value));
}

/** Whether nothing that swings may push the hand off its way: then it touches something. */
export function firmness(state: HandState): number {
  const t = shareOf(state);
  switch (state.act) {
    case 'lie':
    case 'stuck':
    case 'dead':
      return 1;
    case 'wake':
      return 1 - within(0.5, 0.9, t);
    case 'slam':
      if (state.phase === 'recover') return 1 - within(0.05, 0.4, t);
      if (state.phase === 'strike') return 1;
      return within(0.6, 0.75, t);
    case 'sweep':
      if (state.phase === 'recover') return 1 - within(0.05, 0.4, t);
      if (state.phase === 'strike') return 1;
      return within(0.45, 0.6, t);
    case 'volley':
      return state.phase === 'strike' ? 1 : state.phase === 'windup' ? within(0.5, 0.9, t) : 0;
    case 'hover':
    case 'thrown':
      return 0;
  }
}
