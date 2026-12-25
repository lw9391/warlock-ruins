import { Color, Euler, Quaternion, Vector3, type Object3D } from 'three';
import type { Glow } from '../../atmosphere.ts';
import { swing, type Spring } from '../../heroes/spring.ts';
import { PALETTE } from '../../palette.ts';
import { curve } from '../beast/posture.ts';
import { shareOf } from './blows.ts';
import { onAxes } from './pose.ts';
import { FLAMES, type Rig } from './rig.ts';
import type { GuardianState } from './state.ts';

/** How it catches fire while the head wakes up: pairs of a share and how far it burns. */
const WAKES = [0, 0, 0.3, 0, 0.34, 0.45, 0.42, 0.2, 0.5, 0.3, 0.56, 1.5, 0.7, 1.05, 1, 1];
/** And how it goes out when it is dead: pairs of seconds and how far it burns. */
const DIES = [0, 1, 0.25, 1.3, 0.9, 0.7, 1.4, 0.8, 2.2, 0.15, 2.8, 0];
/** It burns brighter while the mask is open, and for a moment when a blow lands. */
const MORE = { exposed: 0.5, flare: 1.1, fades: 0.3 };
const PACE = { burns: 11, damping: 0.8 };
/** Flames of a brightness above 1 glow round about. */
const FLAME = 2.6;
/**
 * The game has one light left for it, so that stands for both bowls: before the face, between them,
 * and it goes to the one to which the head turns. Angle at most, height and distance.
 */
const LIGHT = { turns: 0.8, high: 1.5, away: 3.9, intensity: 50 };
/** Less than this cannot be seen. */
const OUT = 0.01;

const euler = new Euler();
const turn = new Quaternion();
const place = new Vector3();
const NONE: readonly Glow[] = [];

/** The fire in the two bowls at the front of its plinth, and the light it gives. */
export class Fire {
  readonly #rig: Rig;
  readonly #colour: Color;
  readonly #burns: Spring = { value: 0, speed: 0 };
  readonly #light: Glow & { intensity: number };
  readonly #lights: readonly Glow[];
  #flare = 0;
  #clock = 0;
  #started = false;

  /** `colour` is what the material adds at the flames. */
  constructor(rig: Rig, colour: Color) {
    this.#rig = rig;
    this.#colour = colour;
    this.#light = { at: new Vector3(), colour: new Color(PALETTE.fire), intensity: 0 };
    this.#lights = [this.#light];
    this.#colour.set(0);
  }

  get glows(): readonly Glow[] {
    return this.#light.intensity > OUT ? this.#lights : NONE;
  }

  /** 0 when it is out, 1 as it burns in the fight, and more for a moment. */
  get burns(): number {
    return Math.max(0, this.#burns.value) + MORE.flare * this.#flare;
  }

  startAfresh(): void {
    this.#started = false;
    this.#flare = 0;
  }

  /** A blow has landed. */
  flare(): void {
    this.#flare = 1;
  }

  update(seconds: number, state: GuardianState): void {
    const wanted = wantedOf(state);
    if (this.#started) swing(this.#burns, wanted, PACE.burns, PACE.damping, seconds);
    else Object.assign(this.#burns, { value: wanted, speed: 0 });
    this.#started = true;
    this.#flare *= Math.exp(-seconds / MORE.fades);
    this.#clock += seconds;
  }

  /** `root` is where the Guardian stands, `turned` how far its head has turned to its left. */
  show(root: Object3D, turned: number): void {
    const [burns, clock] = [this.burns, this.#clock];
    // Never the same twice, and too slow to be a warning.
    const flickers = 1 + 0.07 * Math.sin(clock * 11.3) + 0.05 * Math.sin(clock * 17.9 + 1);
    this.#colour.set(PALETTE.fire).multiplyScalar(FLAME * Math.min(1.4, burns));
    FLAMES.forEach((name, i) => {
      const own = 1 + 0.2 * Math.sin(clock * (7.1 + 1.3 * i) + i * 2.1);
      const high = Math.max(1e-3, Math.min(1, 1.6 * burns) * own * (0.75 + 0.25 * burns));
      const wide = Math.max(1e-3, Math.min(1, 2 * burns) * (1.08 - 0.08 * own));
      this.#rig.joint(name).bone.scale.set(wide, high, wide);
      euler.set(
        0.1 * Math.sin(clock * 4.3 + i * 1.7),
        0.5 * Math.sin(clock * 1.9 + i),
        0.1 * Math.sin(clock * 5.2 + i * 2.9),
      );
      this.#rig.turn(name, turn.setFromEuler(euler));
    });
    this.#light.intensity = LIGHT.intensity * burns * flickers;
    place.set(LIGHT.turns * Math.sin(turned), LIGHT.high, LIGHT.away);
    onAxes(place, this.#light.at);
    this.#light.at.applyQuaternion(root.quaternion).add(root.position);
  }
}

function wantedOf(state: GuardianState): number {
  const { phase, seconds, exposed } = state;
  if (phase === 'idle') return 0;
  if (phase === 'notice') return Math.max(0, curve(WAKES, shareOf(state)));
  if (phase === 'dead') return Math.max(0, curve(DIES, seconds));
  return exposed ? 1 + MORE.exposed : 1;
}
