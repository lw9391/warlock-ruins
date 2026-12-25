import { Euler, Quaternion, Vector3 } from 'three';
import { swing, type Spring } from '../../heroes/spring.ts';
import { curve } from '../beast/posture.ts';
import { heave, nearest, within } from './pose.ts';
import { CRACKS, CREST, NECK, PLATES, type Joint, type Rig } from './rig.ts';
import { Ruin } from './ruin.ts';
import { shareOf } from './blows.ts';
import type { GuardianState } from './state.ts';

/**
 * The head is this much larger than the one that its movement was first made for, and so is every way
 * that a part of it goes. All metres in this file are those of the smaller one.
 */
const SIZE = 1.55;
/** What can change about the head, besides what it looks at. Metres and radians. */
export interface Posture {
  /** Above the stones of its neck, to its left, ahead. */
  up: number;
  aside: number;
  ahead: number;
  /** Bows down; leans to its left. */
  nod: number;
  roll: number;
  jaw: number;
  /** From 0, shut, to 1: the left lid and the right one. */
  lidL: number;
  lidR: number;
  /** How far the plates of the mask have opened. */
  open: number;
  /** How far the spikes of the headdress stand apart, and shake. */
  flare: number;
  /** How far its eyes are lit, in the colour of danger. */
  eyes: number;
  /** How much of its will to look at somebody is left. */
  heed: number;
  /** Cracks that have opened, 0 to 1. */
  worn: number;
  /** How much its neck stones tremble. */
  quake: number;
  /** How far the uppermost stone of the neck has slipped. */
  slip: number;
  /** How far it comes down on that stone as if it had always looked its way: 0 to 1. */
  rests: number;
}
type Trait = keyof Posture;

const ASLEEP: Posture = {
  up: 0.035,
  aside: 0.02,
  ahead: -0.03,
  nod: 0.02,
  roll: 0.045,
  jaw: 0.02,
  lidL: 0,
  lidR: 0,
  open: 0,
  flare: -0.4,
  eyes: 0,
  heed: 0,
  worn: 0,
  quake: 0,
  slip: 0,
  rests: 0,
};
/** Floating above its neck. */
const AWAKE: Posture = {
  ...ASLEEP,
  up: 0.42,
  aside: 0,
  ahead: 0.05,
  roll: 0,
  jaw: 0.05,
  lidL: 1,
  lidR: 1,
  flare: 0.1,
  heed: 1,
};
/** Radians in a second with which the head follows each of these, and how much it swings past. */
const PACE = { awake: 5.5, windup: 10, exposed: 7, asleep: 6, eyes: 26, look: 2.7 };
const DAMPING = { head: 0.62, look: 0.68, eyes: 0.95 };
/** How far it bows to look at somebody. It turns all the way: nothing holds it to its neck. */
const LOOK = { down: 0.34, up: 0.2 };
/** Metres above the floor from where it looks, as large as it is. */
const EYES_AT = 3.6;
/** A hit throws it back: speeds in metres and radians a second. */
const HURT = { back: 1.5, nod: 1.9, roll: 1.1, jaw: 1.6, plates: 5 };
/** Its breath while it floats: radians in a second, metres, radians. */
const BREATH = { pace: 0.95, up: 0.055, nod: 0.018, roll: 0.014, angry: 1.7, fades: 0.2 };
/** Loose plates swing when the head is moved: about their feet, late, each in its own time. */
const LOOSE = { pace: 15, damping: 0.2, gives: 0.011, most: 0.16 };
/** Radians by which the three plates of the mask open, and metres that they part. */
const OPENS = { cheeks: 0.95, brow: 0.42, out: 0.07 };
/** Metres between the plates below half health, and how far the cracks come out of them. */
const WORN = { apart: 0.028, cracks: 0.0475 };
/** Metres that a lid slides up behind the brow. */
const LID = { up: 0.36, back: -0.05 };
/** The neck stone under a dead head: metres that it slips to its left, and how far it tilts. */
const SLIPS = { aside: 0.13, tilts: 0.1 };
/** The right plate of the mask drops off: seconds after it dies, and which way it is thrown. */
const DROPS = {
  after: 1.12,
  thrown: new Vector3(-1.6, 0, 3.4),
  /** Flat on its rim, its carved face up. */
  lies: new Euler(-0.85, 0, -1.3),
};
/** Seconds that dying takes, if the rules leave time for it. */
const DIES = 3.4;

/** The waking, over its whole length: pairs of a share and a value. */
const WAKES: Partial<Record<Trait, readonly number[]>> = {
  quake: [0, 0, 0.12, 0.5, 0.34, 1, 0.5, 0.55, 0.62, 0.2, 0.75, 0.9, 0.92, 0.15, 1, 0],
  lidL: [0, 0, 0.24, 0, 0.3, 0.35, 0.36, 0.3, 0.44, 1, 1, 1],
  lidR: [0, 0, 0.34, 0, 0.4, 0.2, 0.52, 1, 1, 1],
  up: [0, 0.035, 0.14, 0.065, 0.36, 0.065, 0.42, 0.1, 0.48, 0.08, 0.62, 0.36, 0.76, 0.56, 1, 0.42],
  nod: [0, 0.02, 0.4, 0.03, 0.56, 0.14, 0.68, 0.06, 0.78, -0.24, 0.9, -0.16, 1, 0],
  roll: [0, 0.045, 0.4, 0.05, 0.58, -0.05, 1, 0],
  ahead: [0, -0.03, 0.5, -0.03, 0.72, -0.12, 0.8, 0.12, 1, 0.05],
  jaw: [0, 0.02, 0.66, 0.02, 0.78, 0.4, 0.88, 0.36, 1, 0.05],
  flare: [0, -0.4, 0.5, -0.4, 0.78, 1, 0.92, 0.7, 1, 0.1],
  heed: [0, 0, 0.55, 0, 1, 1],
};
/** How it dies, over `DIES`: a last breath, then nothing holds it up. */
const FALLS: Partial<Record<Trait, readonly number[]>> = {
  up: [
    0, 0.42, 0.1, 0.58, 0.24, 0.54, 0.36, 0.06, 0.4, 0.045, 0.45, 0.11, 0.52, 0.065, 0.68, 0.085,
    0.76, 0.1, 1, 0.09,
  ],
  nod: [0, 0, 0.12, -0.32, 0.26, -0.26, 0.38, 0.04, 0.6, 0.1, 1, 0.11],
  roll: [0, 0, 0.2, -0.08, 0.38, 0.03, 0.5, 0.08, 0.68, 0.29, 0.74, 0.25, 0.8, 0.265, 1, 0.265],
  aside: [0, 0, 0.38, 0, 0.5, 0.04, 0.68, 0.2, 1, 0.2],
  ahead: [0, 0.05, 0.12, -0.1, 0.38, 0, 1, 0.03],
  slip: [0, 0, 0.32, 0, 0.42, 0.6, 0.5, 0.65, 0.66, 1, 1, 1],
  rests: [0, 0, 0.12, 0, 0.36, 1, 1, 1],
  jaw: [0, 0.05, 0.12, 0.4, 0.3, 0.32, 0.4, 0.05, 0.5, 0.12, 0.68, 0.09, 0.76, 0.15, 1, 0.13],
  lidL: [0, 1, 0.45, 1, 0.62, 0.45, 1, 0.42],
  lidR: [0, 1, 0.45, 1, 0.55, 0.05, 1, 0],
  flare: [0, 0.4, 0.12, 1, 0.42, -0.6, 1, -0.7],
  open: [0, 0, 0.12, 0.35, 0.42, 0.12, 1, 0.12],
  quake: [0, 0.2, 0.2, 0.8, 0.36, 0.3, 0.39, 1, 0.6, 0],
};

const still = (): Spring => ({ value: 0, speed: 0 });
const euler = new Euler();
const turn = new Quaternion();
const slide = new Vector3();
const from = new Vector3();

/** The head and its neck. Every trait is pulled to where the phase wants it, and never jumps. */
export class Head {
  readonly #rig: Rig;
  readonly #traits: Record<Trait, Spring>;
  /** The uppermost stone of its neck. */
  readonly #neck: Joint;
  readonly #yaw = still();
  readonly #pitch = still();
  /** One for each spike, then the plates of the mask, then the slabs at the sides. */
  readonly #loose: readonly Spring[] = [...CREST, ...PLATES, 'ear_l', 'ear_r'].map(still);
  #breath = 0;
  #hits = 0;
  #nodSpeed = 0;
  #started = false;
  readonly #dropped: Ruin;
  #hasDropped = false;
  /** 1 while it lives, and fading when it does not. */
  #breathes = 1;

  constructor(rig: Rig) {
    this.#rig = rig;
    this.#neck = rig.joint('neck_2');
    const { rest, outline } = rig.joint('mask_r');
    const lies = new Quaternion().setFromEuler(DROPS.lies);
    this.#dropped = new Ruin([{ rest, outline, lies }], 5);
    const all = Object.keys(ASLEEP) as Trait[];
    this.#traits = Object.fromEntries(all.map((name) => [name, still()])) as Record<Trait, Spring>;
  }

  /** From 0 to 1, for the material. */
  get eyes(): number {
    return Math.max(0, this.#traits.eyes.value);
  }

  /** How far it has turned to its left, in radians. May be more than once around. */
  get yaw(): number {
    return this.#yaw.value;
  }

  startAfresh(): void {
    this.#started = this.#hasDropped = false;
    this.#breathes = 1;
    this.#breath = this.#hits = this.#nodSpeed = 0;
    for (const spring of [this.#yaw, this.#pitch, ...this.#loose]) Object.assign(spring, still());
  }

  /** It is hit: the head jerks back and its plates shift. */
  hurt(): void {
    this.#hits++;
    const side = this.#hits % 2 ? 1 : -1;
    const { ahead, nod, roll, jaw } = this.#traits;
    ahead.speed -= HURT.back;
    nod.speed -= HURT.nod;
    roll.speed += HURT.roll * side;
    jaw.speed += HURT.jaw;
    this.#shakeLoose(HURT.plates);
  }

  /** A blow of its own hands goes through the floor into its neck. */
  shake(strength: number): void {
    const { quake } = this.#traits;
    quake.speed = Math.max(quake.speed, 27 * strength);
    this.#shakeLoose(1.2 * strength);
  }

  #shakeLoose(speed: number): void {
    this.#loose.forEach((spring, i) => {
      spring.speed += speed * (0.45 + 0.55 * Math.sin(i * 7.3 + this.#hits * 4.1));
    });
  }

  /** `look` is seen from the root. `warns` while a blow winds up, `blow` how far it is. */
  update(
    seconds: number,
    state: GuardianState,
    look: Vector3 | null,
    { warns, blow }: { warns: boolean; blow: number },
  ): void {
    const wanted = this.#wanted(state, warns, blow);
    const { phase } = state;
    let pace = phase === 'idle' ? PACE.asleep : warns ? PACE.windup : PACE.awake;
    if (state.exposed) pace = PACE.exposed;
    // Curves have their own pace, so the springs only round them off.
    if (phase === 'notice' || phase === 'dead') pace = 16;
    for (const name of Object.keys(wanted) as Trait[]) {
      const spring = this.#traits[name];
      if (!this.#started) Object.assign(spring, { value: wanted[name], speed: 0 });
      else if (seconds > 0) {
        const eyes = name === 'eyes';
        const own = eyes ? PACE.eyes : name === 'quake' ? 14 : name === 'worn' ? 12 : pace;
        swing(spring, wanted[name], own, eyes ? DAMPING.eyes : DAMPING.head, seconds);
      }
    }
    this.#started = true;
    const worn = this.#traits.worn.value;
    this.#breath += seconds * BREATH.pace * (1 + (BREATH.angry - 1) * worn);
    this.#lookAt(seconds, look);
    this.#pose(seconds, state);
  }

  #wanted(state: GuardianState, warns: boolean, blow: number): Posture {
    const { phase, seconds } = state;
    const worn = Number(state.worn ?? false);
    if (phase === 'idle') return { ...ASLEEP, worn };
    if (phase === 'dead') {
      const faster = hurried(state.length);
      return { ...along(AWAKE, FALLS, (seconds * faster) / DIES), heed: 0, eyes: 0, worn };
    }
    if (phase === 'notice') return { ...along(ASLEEP, WAKES, shareOf(state)), worn };
    if (state.exposed) {
      // Its will has gone: the head hangs, the mask gapes, and the pale stone is bare.
      const sways = Math.sin(this.#breath * 2.1);
      return {
        ...AWAKE,
        up: 0.3 + 0.02 * sways,
        ahead: 0.16,
        nod: 0.13,
        roll: 0.1 + 0.03 * sways,
        jaw: 0.17,
        lidL: 0.55,
        lidR: 0.7,
        open: 1,
        flare: -0.5,
        heed: 0.25,
        worn,
        quake: 0.12,
      };
    }
    const posture = { ...AWAKE, worn, eyes: Number(warns) };
    posture.flare += 0.15 * worn;
    posture.jaw += 0.05 * worn;
    posture.quake = 0.1 * worn;
    if (warns) {
      // Draws back while the hand is raised, and thrusts itself ahead with the blow.
      const thrust = heave(within(0.72, 1, blow));
      posture.ahead += -0.16 + 0.42 * thrust;
      posture.up += 0.1 - 0.14 * thrust;
      posture.nod += -0.1 + 0.2 * thrust;
      posture.jaw += 0.12 + 0.1 * thrust;
      posture.flare += 0.6;
    }
    return posture;
  }

  /** Late, and a little past it: it weighs tons. */
  #lookAt(seconds: number, look: Vector3 | null): void {
    const heed = this.#traits.heed.value;
    const now = this.#yaw.value;
    let [yaw, pitch] = [now, 0];
    if (look) {
      // The short way round. Without a will it stays as it is.
      const off = Math.atan2(look.x, look.z) - now;
      yaw = now + heed * (off - 2 * Math.PI * Math.round(off / (2 * Math.PI)));
      const level = Math.max(1, Math.hypot(look.x, look.z));
      pitch = Math.max(-LOOK.up, Math.min(LOOK.down, Math.atan2(EYES_AT - look.y - 1, level)));
    }
    if (seconds <= 0) return;
    swing(this.#yaw, yaw, PACE.look, DAMPING.look, seconds);
    swing(this.#pitch, pitch * heed, PACE.look * 1.2, DAMPING.look, seconds);
  }

  /** Turns a part and moves it; the way is written for the smaller head. */
  #move(name: string, turned: Quaternion, way?: Vector3): void {
    this.#rig.turn(name, turned, way?.multiplyScalar(SIZE));
  }

  #pose(seconds: number, state: GuardianState): void {
    const at = (name: Trait): number => this.#traits[name].value;
    const [breath, quake, worn] = [this.#breath, at('quake'), at('worn')];
    const breathes = Number(state.phase !== 'dead');
    this.#breathes += (breathes - this.#breathes) * (1 - Math.exp(-seconds / BREATH.fades));
    const floats = within(0.05, 0.4, at('up')) * this.#breathes;
    const tremble = (rate: number): number => Math.sin(this.#clock * rate);
    this.#clock += seconds;

    // The stones of the neck: they rattle in their place and never sink into each other.
    // The uppermost one is dragged round by the dead head, so that the jaw finds its place on it.
    const across = nearest(this.#yaw.value, 0);
    NECK.forEach((name, i) => {
      const size = (0.004 + 0.004 * i) * quake;
      const slip = i === 2 ? at('slip') : 0;
      slide.set(size * tremble(61 + 7 * i), Math.abs(size * tremble(53 + 9 * i)) * 1.6, 0);
      // To the side to which the head above it leans.
      from.set(SLIPS.aside * slip, 0.5 * SLIPS.tilts * slip, 0);
      slide.add(from.applyAxisAngle(UP, this.#yaw.value));
      turn.setFromAxisAngle(
        from.set(0, 0, -1).applyAxisAngle(UP, this.#yaw.value),
        SLIPS.tilts * slip,
      );
      this.#move(name, turn.multiply(spin.setFromAxisAngle(UP, (0.12 + across) * slip)), slide);
    });

    const nod = at('nod') + this.#pitch.value + BREATH.nod * floats * Math.sin(breath - 0.9);
    const roll =
      at('roll') + BREATH.roll * floats * Math.sin(breath * 0.61) - 0.12 * this.#yaw.speed;
    slide.set(
      at('aside') + 0.007 * quake * tremble(67),
      Math.max(0, at('up')) + BREATH.up * floats * Math.sin(breath) + 0.005 * quake * tremble(59),
      at('ahead'),
    );
    slide.applyAxisAngle(UP, this.#yaw.value);
    // The neck does not stand under the axis around which the head turns while it floats.
    from.copy(this.#neck.rest).setY(0).divideScalar(SIZE).multiplyScalar(at('rests'));
    slide.add(from).sub(from.applyAxisAngle(UP, this.#yaw.value));
    this.#move('head', turn.setFromEuler(euler.set(nod, this.#yaw.value, -roll, 'YXZ')), slide);
    this.#move('jaw', turn.setFromAxisAngle(SIDEWAYS, Math.max(0, at('jaw'))));
    for (const side of ['l', 'r'] as const) {
      const open = Math.max(0, Math.min(1.05, at(side === 'l' ? 'lidL' : 'lidR')));
      slide.set(side === 'l' ? 0.05 * open : -0.05 * open, LID.up * open, LID.back * open);
      this.#move(`lid_${side}`, turn.identity(), slide);
    }

    const speed = this.#traits.nod.speed + this.#pitch.speed + 1.2 * this.#traits.up.speed;
    if (seconds > 0) {
      const push = (speed - this.#nodSpeed) / seconds;
      this.#nodSpeed = speed;
      this.#loose.forEach((spring, i) => {
        const own = 1 + 0.16 * Math.sin(i * 3.7);
        const wanted = -LOOSE.most * Math.tanh((LOOSE.gives * own * push) / LOOSE.most);
        swing(spring, wanted, LOOSE.pace * own, LOOSE.damping, seconds);
      });
    }
    this.#poseCrest(at('flare'), quake);
    this.#poseMask(at('open'), worn);
    if (state.phase === 'dead') this.#drop(state);
  }

  /** A piece of the mask does not stay on a dead head. */
  #drop({ seconds, length }: GuardianState): void {
    const faster = hurried(length);
    const since = seconds * faster - DROPS.after;
    if (since < 0) return;
    const joint = this.#rig.joint('mask_r');
    if (!this.#hasDropped)
      this.#dropped.begin([joint], from.copy(DROPS.thrown).applyAxisAngle(UP, this.#yaw.value));
    this.#hasDropped = true;
    this.#dropped.pose(since, 0);
    this.#dropped.place(0, slide, turn);
    this.#rig.put(joint, slide, turn);
  }

  #clock = 0;

  #swings(i: number): number {
    return this.#loose[i]?.value ?? 0;
  }

  /** The spikes stand apart when it is angry, and hang when it is not there. */
  #poseCrest(flare: number, quake: number): void {
    CREST.forEach((name, i) => {
      const side = i === 0 ? 0 : i % 2 ? 1 : -1;
      const back = 0.07 * flare + this.#swings(i) + 0.01 * quake * Math.sin(this.#clock * 57 + i);
      euler.set(-back, 0, -side * 0.09 * flare);
      this.#move(name, turn.setFromEuler(euler), slide.set(0, 0.02 * flare, 0));
    });
    for (const [i, side] of [1, -1].entries()) {
      const swings = this.#swings(CREST.length + PLATES.length + i);
      euler.set(0.25 * swings, 0, side * (0.03 * Math.max(0, flare) + 0.35 * Math.abs(swings)));
      slide.set(side * 0.02 * Math.max(0, flare), 0, 0);
      this.#move(side > 0 ? 'ear_l' : 'ear_r', turn.setFromEuler(euler), slide);
    }
  }

  #poseMask(open: number, worn: number): void {
    const gap = WORN.apart * worn;
    PLATES.forEach((name, i) => {
      const side = i === 0 ? 0 : i === 1 ? 1 : -1;
      const swings = this.#swings(CREST.length + i);
      if (side === 0) {
        euler.set(-OPENS.brow * open - 0.4 * Math.abs(swings), 0, 0.02 * worn);
        slide.set(0, 0.8 * gap + 0.05 * open, 0.6 * gap + OPENS.out * open);
      } else {
        // The right one hangs crooked once it has been loosened.
        const crooked = side < 0 ? 0.05 * worn : 0.015 * worn;
        euler.set(
          0.03 * open,
          side * (OPENS.cheeks * open + 0.6 * Math.abs(swings)),
          -side * crooked,
        );
        slide.set(side * (gap + 0.03 * open), -0.5 * gap, 0.4 * gap + OPENS.out * open);
      }
      this.#move(name, turn.setFromEuler(euler), slide);
      this.#move(CRACKS[i] ?? '', turn.identity(), slide.set(0, 0, WORN.cracks * worn));
    });
  }
}
const SIDEWAYS = new Vector3(1, 0, 0);
const UP = new Vector3(0, 1, 0);
const spin = new Quaternion();

/** How much faster it has to die when the rules give it less time. */
const hurried = (length: number): number => (length > 0 ? Math.max(1, DIES / (length * 0.85)) : 1);

/** Fills a posture from curves, over what the head does anyway. */
function along(
  base: Posture,
  curves: Partial<Record<Trait, readonly number[]>>,
  t: number,
): Posture {
  const posture = { ...base };
  for (const [name, points] of Object.entries(curves) as [Trait, readonly number[]][]) {
    posture[name] = curve(points, t);
  }
  return posture;
}
