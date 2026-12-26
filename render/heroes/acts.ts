import { Quaternion } from 'three';
import type { Act as Asked } from '../characters/character.ts';
import { mix, mixHips, type Movement, type Pose, type Rig } from './pose.ts';
import { ease } from './spring.ts';

export type ActName =
  'ember' | 'force' | 'frost' | 'sight' | 'heal' | 'roll' | 'roll-back' | 'hit' | 'death';

interface Act {
  /** Whether it takes the whole body, or leaves the legs to go on. */
  readonly whole: boolean;
  /** Seconds to fade in, and to fade out. */
  readonly in: number;
  readonly out: number;
  /** Seconds that it lasts, when not as long as its clip. */
  readonly seconds?: number;
  /** The clip is longer than that and goes on, as fast as it is, while it fades out. */
  readonly goesOn?: boolean;
  /** Keeps its last moment until `stop`. */
  readonly stays?: boolean;
  /** Spells and rolls pressed while it lasts do not show. */
  readonly alone?: boolean;
}

export const ACTS: Readonly<Record<ActName, Act>> = {
  // A clip is as long as its spell or drink takes in the rules (tests/gestures.test.ts).
  ember: { whole: false, in: 0.14, out: 0.2 },
  force: { whole: false, in: 0.14, out: 0.2 },
  frost: { whole: false, in: 0.14, out: 0.2 },
  sight: { whole: false, in: 0.15, out: 0.35 },
  heal: { whole: false, in: 0.12, out: 0.2 },
  // DESIGN, section 2: a roll lasts 0.6 s. It is shown whole, and fades out after its end, in the
  // time in which the body gets up from its crouch.
  roll: { whole: true, in: 0.06, out: 0.22, seconds: 0.6, alone: true },
  // Its feet land where they stand afterwards, so the clip lasts until the body stands over them.
  'roll-back': { whole: true, in: 0.06, out: 0.22, seconds: 0.6, alone: true, goesOn: true },
  hit: { whole: true, in: 0.05, out: 0.18 },
  death: { whole: true, in: 0.1, out: 0.3, stays: true, alone: true },
};

/**
 * Seconds before the end of a roll from which the next act may begin. The rules count in ticks and
 * this counts in pictures, so by its own time a roll can be a picture short when the next starts.
 */
const NEARLY_OVER = 0.1;

export const isAct = (name: string): name is ActName => name in ACTS;

/** The act that shows an action, if there is one. Standing still, the player rolls backwards. */
export function actOf(action: Asked, speed: number): ActName | undefined {
  if (action === 'roll') return speed > 0 ? 'roll' : 'roll-back';
  return isAct(action) ? action : undefined;
}

interface Playing {
  readonly name: ActName;
  readonly movement: Movement;
  readonly seconds: number;
  time: number;
}

/** What is played over the walking: spells on the upper body, and rolls and falls on all of it. */
export class Acts {
  readonly #movements: ReadonlyMap<string, Movement>;
  readonly #rig: Rig;
  readonly #sample: Pose;
  readonly #waist: number;
  readonly #hips: number;
  readonly #back: number;
  /** Later ones cover earlier ones. */
  #playing: Playing[] = [];

  constructor(movements: ReadonlyMap<string, Movement>, rig: Rig) {
    this.#movements = movements;
    this.#rig = rig;
    this.#sample = rig.empty();
    this.#hips = rig.indexOf('pelvis');
    this.#waist = rig.indexOf('spine_01');
    this.#back = rig.indexOf('spine_02');
  }

  /** The act on top, while its own time lasts. */
  get playing(): ActName | undefined {
    return this.#playing.findLast(lasts)?.name;
  }

  play(name: ActName): void {
    const movement = this.#movements.get(name);
    if (!movement) throw new Error(`There is no clip "${name}"`);
    const act = ACTS[name];
    if (this.#playing.some((other) => refuses(other, act))) return;
    this.#playing.push({ name, movement, seconds: act.seconds ?? movement.seconds, time: 0 });
  }

  stop(): void {
    this.#playing = [];
  }

  /** Seconds since an act that is still shown began. */
  since(name: ActName): number | undefined {
    return this.#playing.findLast((act) => act.name === name)?.time;
  }

  /**
   * `moving` goes from 0, standing, to 1: whether the legs are needed for walking. `aside` is how
   * far the hips are turned to the left for that.
   */
  update(seconds: number, moving: number, pose: Pose, aside = 0): void {
    for (const act of this.#playing) act.time += seconds;
    this.#playing = this.#playing.filter((act, i) => {
      // What a later one covers is over, and does not come back after it.
      const covered = this.#playing.some(
        ({ name, time }, k) =>
          k > i && time >= ACTS[name].in && (ACTS[name].whole || !ACTS[act.name].whole),
      );
      return !covered && shareOf(act) >= 0;
    });
    for (const act of this.#playing) this.#cover(act, moving, pose, aside);
  }

  #cover(act: Playing, moving: number, pose: Pose, aside: number): void {
    const share = ease(shareOf(act));
    if (share <= 0) return;
    const { movement, seconds, time } = act;
    const past = ACTS[act.name].goesOn ? time : (time / seconds) * movement.seconds;
    movement.sample(Math.min(past, movement.seconds), this.#sample);
    if (ACTS[act.name].whole) {
      mix(pose, this.#sample, share);
      mixHips(pose, this.#sample, share);
      return;
    }
    // Standing, the legs give weight to the spell. Moving, they walk on.
    const legs = share * (1 - moving);
    const facing = turnOf(this.#sample, this.#hips).multiply(turnOf(this.#sample, this.#waist));
    mix(pose, this.#sample, legs, this.#rig.below);
    mixHips(pose, this.#sample, legs);
    // The chest points where the spell needs it, however the hips are swinging below it.
    // Hips that are turned aside take the waist along half of the way.
    const waist = new Quaternion().setFromAxisAngle(this.#rig.up, aside / 2).multiply(facing);
    const back = turnOf(this.#sample, this.#back);
    back.premultiply(facing).premultiply(waist.clone().invert());
    back.toArray(this.#sample.turns, this.#back * 4);
    turnOf(pose, this.#hips)
      .invert()
      .multiply(waist)
      .toArray(this.#sample.turns, this.#waist * 4);
    mix(pose, this.#sample, share, this.#rig.above);
  }
}

const lasts = ({ name, time, seconds }: Playing): boolean => ACTS[name].stays ?? time < seconds;

/** Whether an act that is being played keeps another from starting. */
function refuses(playing: Playing, next: Act): boolean {
  const { alone, stays } = ACTS[playing.name];
  if (!alone || !lasts(playing)) return false;
  // Nobody gets up from death but by `stop`. A roll can be broken off by a hit or by death, but
  // starting it again halfway would turn the body over within one picture.
  if (stays) return true;
  const breaksIn = next.whole && (!next.alone || next.stays);
  return !breaksIn && playing.seconds - playing.time > NEARLY_OVER;
}

/** How much of an act is shown, from 0 to 1, and below 0 when it is over. */
function shareOf({ name, time, seconds }: Playing): number {
  const { whole, in: fadeIn, out, stays } = ACTS[name];
  const end = whole ? seconds + out : seconds;
  return Math.min(1, time / fadeIn, stays ? 1 : (end - time) / out);
}

const turnOf = (pose: Pose, bone: number): Quaternion =>
  new Quaternion().fromArray(pose.turns, bone * 4);
