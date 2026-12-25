import { Quaternion, Vector3 } from 'three';
import { shareOf, shotAt, sweepAngle, sweepHalf, volleyHand } from './blows.ts';
import {
  around,
  bend,
  copyPose,
  facing,
  heave,
  hump,
  mixPose,
  nearest,
  newPose,
  onAxes,
  shape,
  tilt,
  within,
  type HandPose,
} from './pose.ts';
import { FINGERS } from './rig.ts';
import type { ShownHand } from './state.ts';

/** What an act is worked out from. All places are seen from the root, mirrored for the right hand. */
export interface Moment {
  readonly state: ShownHand;
  /** The way in which Force pushes it: of length 1, or 0 when nothing is known. */
  readonly push: Vector3;
  /** How far Frost has got hold of it, 0 to 1. */
  readonly rime: number;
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

/** Where a hand hangs between two blows, and how far it drifts: angle, height, distance. */
const HOVER = {
  place: new Vector3(0.84, 2.5, 5.5),
  angry: new Vector3(0.75, 2.85, 5.45),
  drift: new Vector3(0.036, 0.22, 0.13),
  fingers: new Vector3(-0.3, -0.42, 0.85),
  back: new Vector3(0.3, 0.9, 0.35),
};
/** The angle at which it hangs when the head looks straight ahead. */
export const HANGS_AT = HOVER.place.x;
/** The middle of the palm above the floor when the hand lies on it. */
const LYING = 0.215;
/** From the middle of a flat hand back to the middle of its palm. */
export const PALM_BACK = 0.44;
/** Nearer to the middle of the head no palm comes: the head may turn as it likes. */
const NEAREST = 3.5;
const SLAM = {
  high: 2.7,
  /** Metres that it is held back towards the head, and that it goes on rising while it waits. */
  back: 0.4,
  creeps: 0.2,
  /** How far the raised hand stands up: the player sees its palm. */
  stands: 0.66,
  /** Seconds that it falls, or this share of a very short wind-up. */
  falls: 0.3,
  share: 0.3,
  /**
   * Metres to its own side at which it is held up, so that the player sees both red eyes past it, and
   * the share of the fall in which it stays there: it comes down on the player from the side.
   */
  aside: 2.5,
  stays: 0.5,
  /** Radians that its palm turns to the player there, and that the fingers lean over the head. */
  looks: 0.35,
  leans: 0.35,
  /** The thumb, which lies towards the head, is folded in this far. */
  tucks: 0.8,
  /** How far its fingers are bent like claws, and what rime adds to it. */
  claws: 0.85,
  rime: 1.15,
};
const SWEEP = {
  /** Metres behind the start of its arc, metres above the floor and lean while it is drawn back. */
  behind: 0.22,
  high: 0.8,
  leans: 0.3,
  /** The middle of the palm above the floor when the hand stands on its edge. */
  edge: 0.545,
  /** Shares of the wind-up at which it comes down to the floor, and is there, and starts to run. */
  drops: 0.48,
  lies: 0.85,
  runs: 0.9,
};
const VOLLEY = {
  /** Metres that it is drawn back while the fingers fold. */
  draws: 0.2,
  /** Radians that a finger is folded in before its shot, and thrown past straight by it. */
  folds: 0.85,
  past: 0.35,
  /** Shares of the strike: a last clench, the flick itself, and until the finger is still. */
  clenches: 0.11,
  snaps: 0.05,
  settles: 0.12,
  kicks: 0.15,
};
const STUCK = {
  /** Seconds in which nothing moves at all. */
  frozen: 0.45,
  /** Pulls in a second, and metres that the palm is heaved up in one. */
  pulls: 0.85,
  lifts: 0.25,
  drags: 0.09,
  tilts: 0.36,
  shakes: 0.018,
};
const THROWN = {
  /** Where it comes to a stop beside the head: angle, height, distance. */
  to: new Vector3(1.5, 2.1, 5),
  /** How much higher it flies on the way. */
  high: 1.5,
  /** Metres that Force pushes it, and the share of the flight in which it goes nowhere else. */
  pushed: 3,
  follows: 1 / 3,
  /** Metres from `NEAREST` at which it begins to slide past the head instead of into it. */
  slides: 0.8,
  /** Shares of the act: it flies until the first, hangs limp, and comes back after the second. */
  flies: 0.42,
  comes: 0.62,
  tumbles: 2,
};

const [way, back, there] = [new Vector3(), new Vector3(), new Vector3()];
const spin = new Quaternion();
const spare = newPose();
const UP = new Vector3(0, 1, 0);
const THUMB = FINGERS.indexOf('thumb');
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
  to.place.x += turned + size.x * Math.sin(drift * 0.62);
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
  to.turn.premultiply(spin.setFromAxisAngle(UP, turned));
}

/** A dead thing on the floor, the one on its palm, the other on its back. */
function lie({ onItsBack }: Moment, to: HandPose): void {
  to.place.set(onItsBack ? 1.2 : 1.02, LYING, onItsBack ? 3.95 : 3.9);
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
  there.copy(to.place);
  mixPose(spare, to, turns, to);
  to.place.copy(there).lerp(spare.place, 1 - rises);
  // The wrist comes first and the points of the fingers are dragged after it.
  tilt(to.turn, 0.55 * hump(0.4, 0.9, t) * (moment.onItsBack ? 0.4 : 1), 0, 0);
  // A first try that fails.
  to.place.y += 0.2 * hump(0.3, 0.44, t);
  for (let i = 0; i < 5; i++) {
    const starts = 0.1 + 0.055 * (i < 4 ? 3 - i : 4);
    bend(to, i, 0.75 * hump(starts, starts + 0.2, t) - 0.45 * hump(starts + 0.12, 0.62, t));
  }
}

/** Flat on the floor on its target; `grip` digs the fingers in. */
function pressed(target: Vector3, grip: number, to: HandPose): void {
  around(target, to.place).setY(LYING + 0.065 * grip);
  to.place.z -= PALM_BACK;
  facing(way.set(target.x, 0, target.z), back.set(0, 1, 0), to.turn);
  shape(to, 'flat');
  shape(to, 'claw', grip);
}

function slam({ state, target, drift, rime }: Moment, to: HandPose): void {
  const { seconds, length } = state;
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
  const fallen = down ** 1.7;
  around(target, to.place);
  const lands = to.place.z - PALM_BACK;
  const held = Math.max(Math.min(NEAREST, lands), lands - SLAM.back);
  to.place.z = held + (lands - held) * heave(down);
  const beside = 1 - within(SLAM.stays, 1, down) ** 1.5;
  to.place.x += (SLAM.aside * beside) / to.place.z;
  const high = SLAM.high + SLAM.creeps * up - LYING;
  to.place.y = LYING + high * (1 - fallen);
  facing(way.set(target.x, 0, target.z), back.set(0, 1, 0), to.turn);
  // Raised, its palm looks at the player. It lies flat a moment before it lands.
  const stands = SLAM.stands * (0.8 + 0.2 * up) * (1 - heave(within(0, 0.6, down)));
  tilt(to.turn, -stands, -SLAM.looks * beside, 0);
  tilt(to.turn, 0, -SLAM.leans * beside * heave(up), 0);
  shape(to, 'open');
  bend(to, THUMB, SLAM.tucks * beside);
  shape(to, 'flat', heave(within(0.35, 1, down)));
  // Rime stiffens the fingers half way, and stops their trembling.
  shape(to, 'claw', (SLAM.claws + SLAM.rime * rime) * heave(up) * (1 - down));
  const strain = heave(up) * (1 - down) * (1 - rime);
  to.place.y += 0.015 * strain * Math.sin(seconds * 47);
  for (let i = 0; i < 5; i++) bend(to, i, 0.05 * strain * Math.sin(drift * 3 + seconds * 9 - i));
}

/** On its edge on the floor, the palm ahead, at an angle around the head. */
function onEdge(angle: number, radius: number, lean: number, to: HandPose): void {
  way.set(Math.sin(angle), 0, Math.cos(angle));
  back.set(way.z, 0, -way.x);
  to.place.set(angle, SWEEP.edge, radius - PALM_BACK);
  facing(way, back, to.turn);
  tilt(to.turn, 0, 0, lean);
}

function sweep({ state, target }: Moment, to: HandPose): void {
  const radius = Math.max(NEAREST, Math.hypot(target.x, target.z));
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
  const off = ((1 - within(runs, 1, t) ** 1.8) * behind) / radius;
  const lifted = 1 - within(drops, lies, t) ** 2;
  const drawn = heave(within(0, drops, t)) * (1 - heave(within(runs, 1, t)));
  onEdge(middle + half + off, radius, -leans * drawn, to);
  to.place.y += high * lifted + 0.04 * hump(lies, lies + 0.09, t);
  shape(to, 'open');
  shape(to, 'blade', heave(within(0.3, lies, t)));
}

function volley({ state, target }: Moment, to: HandPose): void {
  const t = shareOf(state);
  const strikes = state.phase === 'strike';
  // The same hand as in the rules, so that a shot starts where its finger is seen.
  const { place, way: aims, back: up, fingers } = volleyHand(target);
  way.copy(aims);
  facing(there.copy(fingers), back.copy(up), to.turn);
  shape(to, 'fan');
  const { draws, folds, past, clenches, snaps, settles, kicks } = VOLLEY;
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
        fold = -(past / folds) * Math.exp(-after / (settles / 3)) * Math.sin((after / settles) * 5);
        kick += (1 - Math.exp(-after * 40)) * Math.exp(-after * 22);
      }
    }
    bend(to, i, folds * fold, 1.1);
  }
  // In its place again when the first shot leaves.
  const drawn = strikes ? 0 : heave(within(0.1, 0.6, t)) * (1 - heave(within(0.75, 1, t)));
  there.copy(place).addScaledVector(way, -kicks * kick - draws * drawn);
  if (!strikes) there.y += 0.012 * ready * (1 - t) * Math.sin(state.seconds * 43);
  around(there, to.place);
  tilt(to.turn, -0.1 * kick, 0, 0);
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
  to.place.z -= STUCK.drags * pulls;
  const shake = STUCK.shakes * pulls;
  to.place.x += (shake * Math.sin(seconds * 71)) / to.place.z;
  to.place.y += shake * Math.sin(seconds * 83);
  tilt(
    to.turn,
    STUCK.tilts * pulls,
    0.05 * pulls * Math.sin(seconds * 3.1),
    0.1 * Math.sin(seconds * 2.3) * pulls,
  );
}

/** Where the points of the fingers hold on while it is stuck: how far each has scratched, metres. */
export function scratch(finger: number, { seconds }: ShownHand): number {
  const since = seconds - STUCK.frozen - 0.11 * finger;
  if (since <= 0) return 0;
  const beat = (since * STUCK.pulls) % 1;
  return 0.1 * within(0.3, 0.42, beat) * (1 - heave(within(0.8, 1, beat)));
}

/** Hit by Force: it spins away, hangs limp beside the head for a while and slowly comes back. */
function thrown(moment: Moment, to: HandPose): void {
  const { state, from, push, turned } = moment;
  const t = shareOf(state);
  const { flies, comes, tumbles, high, pushed, follows, slides } = THROWN;
  hover(moment, to);
  const comesBack = heave(within(comes, 1, t));
  const flight = within(0, flies, t);
  const gone = 1 - (1 - flight) ** 2.2;
  // First where Force pushes it, then in an arc around the head to its own side.
  onAxes(from.place, there).addScaledVector(push, pushed * (1 - (1 - flight) ** 3));
  around(there, spare.place);
  spare.place.x = nearest(spare.place.x, from.place.x);
  const wall = Math.min(NEAREST, from.place.z);
  const off = spare.place.z - wall;
  const soft = slides * within(0, follows, flight);
  spare.place.z = wall + Math.max(0, (off + Math.hypot(off, soft)) / 2);
  const starts = push.lengthSq() > 0 ? follows : 0;
  there.copy(THROWN.to).setX(THROWN.to.x + turned);
  spare.place.lerp(there, heave(within(starts, 1, flight)));
  spare.place.y += 4 * high * flight * (1 - flight);
  // Limp, the fingers hanging down.
  spare.place.y -= 0.3 * heave(within(flies, comes, t));
  facing(way.set(0.1, -0.75, 0.65), back.set(0.5, 0.6, 0.6), spare.turn);
  spare.turn.premultiply(spin.setFromAxisAngle(UP, turned));
  spare.turn.slerpQuaternions(from.turn, spare.turn, heave(flight));
  spin.setFromAxisAngle(TUMBLE, -2 * Math.PI * tumbles * gone);
  spare.turn.premultiply(spin);
  copyFingers(from, spare);
  shape(spare, 'limp', heave(within(0.02, flies, t)));
  for (let i = 0; i < 5; i++)
    bend(spare, i, 0.5 * Math.sin(flight * 13 - i) * (1 - flight) * flight);
  mixPose(spare, to, comesBack, to);
}

/** Back to where it hangs, round the head and in a bow: the wrist leads and the fingers trail. */
function recover(moment: Moment, to: HandPose): void {
  const { state, from } = moment;
  const t = shareOf(state);
  hover(moment, to);
  const height = to.place.y;
  copyPose(from, spare);
  mixPose(spare, to, heave(t), to);
  // It sets out before it rises, since the other hand may hang above it.
  to.place.y = from.place.y + (height - from.place.y) * heave(within(0.25, 1, t));
  to.place.y += 0.2 * hump(0, 0.7, t);
  tilt(to.turn, (from.place.y < 1 ? 0.5 : 0.1) * hump(0.02, 0.85, t), 0, 0);
}

function copyFingers(from: HandPose, to: HandPose): void {
  from.fingers.forEach((value, i) => (to.fingers[i] = value));
}

/** Whether nothing that swings may push the hand off its way: then it touches something. */
export function firmness(state: ShownHand): number {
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
      return within(0.1, 0.35, t);
    case 'volley':
      return state.phase === 'strike' ? 1 : state.phase === 'windup' ? within(0.5, 0.9, t) : 0;
    case 'hover':
    case 'thrown':
      return 0;
  }
}
