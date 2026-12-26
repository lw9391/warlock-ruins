import {
  Group,
  Quaternion,
  type AnimationClip,
  type Material,
  type Mesh,
  type Object3D,
  type Texture,
  type Vector3,
} from 'three';
import type { Act, Character } from '../characters/character.ts';
import { ACTS, Acts, actOf, isAct, type ActName } from './acts.ts';
import { Carriage } from './carriage.ts';
import { Feet } from './feet.ts';
import { createFlask, FLASK_SHOWN } from './flask.ts';
import { GAIT_SPEED, GAITS, gaitShares, Steps, type Gait } from './gait.ts';
import { Legs } from './legs.ts';
import { mix, mixHips, movedBones, Movement, Rig, type Pose } from './pose.ts';
import { Robe } from './robe.ts';
import { createStaff, holdStaff, ORB } from './staff.ts';

/** The step in which a held moment is played up to, so that it is the same on every machine. */
const STEP = 1 / 60;
/** Seconds of walking before a held moment, so that the cloth has found its swing. */
const BEFORE = 2;

const isGait = (name: string): name is Gait => (GAITS as readonly string[]).includes(name);

/**
 * A main character on the shared skeleton (tools/assets/heroes). Every picture is put together from
 * the clips anew: the gait for the speed, spells and rolls over it, then the swing of the robe.
 */
export class Hero implements Character {
  readonly root = new Group();
  readonly textures: readonly Texture[];
  readonly #rig: Rig;
  readonly #movements: ReadonlyMap<string, Movement>;
  readonly #steps: Steps;
  readonly #acts: Acts;
  readonly #robe: Robe;
  readonly #carriage: Carriage;
  readonly #legs = new Legs();
  readonly #hips: number;
  readonly #staff: Mesh;
  readonly #flask: Mesh;
  readonly #pose: Pose;
  readonly #sample: Pose;
  /** Seconds of standing, which has a clip but no steps. */
  #standing = 0;
  #frozen = false;

  /** `body` is in its resting pose; `skeleton` and `clips` are those of motion.glb. */
  constructor(
    body: Object3D,
    skeleton: Object3D,
    clips: readonly AnimationClip[],
    staffMaterial: Material,
    textures: readonly Texture[] = [],
  ) {
    this.textures = textures;
    this.root.add(body);
    const feet = new Feet(body);
    this.#robe = new Robe(body);
    this.#rig = new Rig(body, movedBones(skeleton));
    this.#hips = this.#rig.indexOf('pelvis');
    this.#movements = new Map(clips.map((clip) => [clip.name, new Movement(clip, this.#rig)]));
    for (const name of [...GAITS, ...Object.keys(ACTS)]) this.#movement(name);
    this.#pose = this.#rig.empty();
    this.#sample = this.#rig.empty();
    const stride = (gait: Gait): number =>
      feet.stride((phase) => {
        const movement = this.#movement(gait);
        movement.sample(phase * movement.seconds, this.#pose);
        this.#rig.apply(this.#pose);
      });
    this.#steps = new Steps({
      idle: 0,
      walk: stride('walk'),
      brisk: stride('brisk'),
      run: stride('run'),
      sprint: stride('sprint'),
    });
    this.#acts = new Acts(this.#movements, this.#rig);
    this.#carriage = new Carriage(this.root, body);
    this.#staff = createStaff(staffMaterial);
    // The left hand is closed only while it drinks.
    this.#movement('heal').sample(FLASK_SHOWN.from + 0.1, this.#pose);
    this.#rig.apply(this.#pose);
    this.#flask = createFlask(staffMaterial, body);
    this.#show(0);
    holdStaff(this.#staff, body);
  }

  get clipNames(): readonly string[] {
    return [...this.#movements.keys()];
  }

  get playing(): string {
    const shares = gaitShares(this.#carriage.speed);
    const gait = GAITS.reduce((most, name) => (shares[name] > shares[most] ? name : most));
    return this.#acts.playing ?? gait;
  }

  orb(target: Vector3): Vector3 {
    return this.#staff.localToWorld(target.set(0, ORB, 0));
  }

  act(action: Act, speed: number): void {
    const name = actOf(action, speed);
    if (name !== undefined) this.play(name);
  }

  play(name: ActName): void {
    this.#acts.play(name);
  }

  /** `name` is a clip, or a gait and an act together, such as "run+ember". */
  freeze(name: string, seconds: number): void {
    const parts = name.split('+');
    const gait = parts.find(isGait) ?? 'idle';
    const act = parts.find(isAct);
    if (!parts.every((part) => isGait(part) || isAct(part))) {
      throw new Error(`There is no movement "${name}"`);
    }
    this.startAfresh();
    const play = (time: number): void => {
      for (let done = 0; done < time - 1e-6; done += STEP) {
        this.update(Math.min(STEP, time - done), GAIT_SPEED[gait]);
      }
    };
    // Whole steps, so that `seconds` counts from the landing of the left foot.
    play(BEFORE);
    this.#toFirstStep();
    if (act) this.play(act);
    this.update(0, GAIT_SPEED[gait]);
    play(seconds);
    this.#frozen = true;
  }

  update(seconds: number, speed: number, way = 0): void {
    if (this.#frozen) return;
    // The speed of a roll backwards is no running: nobody leans, steps or is blown back by it.
    this.#carriage.update(seconds, this.#acts.playing === 'roll-back' ? 0 : speed);
    this.#standing += seconds;
    this.#legs.update(seconds, way);
    this.#steps.advance(seconds, this.#carriage.speed * (this.#legs.backwards ? -1 : 1));
    this.#show(seconds);
  }

  startAfresh(): void {
    this.#frozen = false;
    this.#acts.stop();
    this.#robe.reset();
    this.#carriage.reset();
    this.#legs.reset();
    this.#toFirstStep();
  }

  #toFirstStep(): void {
    this.#steps.phase = 0;
    this.#standing = 0;
  }

  #show(seconds: number): void {
    const { speed } = this.#carriage;
    const shares = gaitShares(speed);
    let shown = 0;
    for (const gait of GAITS) {
      if (shares[gait] === 0) continue;
      const movement = this.#movement(gait);
      const time =
        gait === 'idle' ? this.#standing % movement.seconds : this.#steps.phase * movement.seconds;
      movement.sample(time, this.#sample);
      shown += shares[gait];
      const share = shares[gait] / shown;
      mix(this.#pose, this.#sample, share);
      mixHips(this.#pose, this.#sample, share);
    }
    const { turn, backwards } = this.#legs;
    new Quaternion()
      .fromArray(this.#pose.turns, this.#hips * 4)
      .premultiply(new Quaternion().setFromAxisAngle(this.#rig.up, turn))
      .toArray(this.#pose.turns, this.#hips * 4);
    this.#acts.update(seconds, Math.min(1, speed / GAIT_SPEED.walk), this.#pose, turn);
    this.#rig.apply(this.#pose);
    this.#robe.update(seconds, backwards ? -speed : speed);
    const drinking = this.#acts.since('heal') ?? 0;
    this.#flask.visible = drinking > FLASK_SHOWN.from && drinking < FLASK_SHOWN.to;
  }

  #movement(name: string): Movement {
    const movement = this.#movements.get(name);
    if (!movement) throw new Error(`There is no clip "${name}"`);
    return movement;
  }
}
