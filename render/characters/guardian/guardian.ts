import { Color, Group, Vector3, type Object3D, type Texture } from 'three';
import type { Point } from '../../../game/shapes.ts';
import type { Glow } from '../../atmosphere.ts';
import { PALETTE } from '../../palette.ts';
import { shareOf } from './blows.ts';
import { Fire } from './fire.ts';
import { Hand } from './hand.ts';
import { Head } from './head.ts';
import { FINGERS, Rig } from './rig.ts';
import { handsOf, type GuardianState, type ShownHand } from './state.ts';

const DANGER = new Color(PALETTE.danger);
/** Bright enough to glow in the dark, and not so bright that the red bleaches. */
const EYES_BRIGHT = 0.3;
/** The longest step in which the movement is worked out, in seconds. */
const STEP = 1 / 60;
/** After a longer pause than this it goes on from where it was. */
const LONGEST_PAUSE = 0.25;
/** A light edge that lifts it off a dark wall: like everybody's, and as its fire gives it. */
const EDGE = { plain: new Color(0.1, 0.11, 0.16), burning: new Color(0.34, 0.27, 0.24) };
/** Its fire on the floor lights what looks down, above all the palm of a raised hand. */
const FLOOR = new Color(PALETTE.fire).multiplyScalar(0.24);
const UP = new Vector3(0, 1, 0);

/** A blow that is winding up, or thrown hard on the floor. */
const warns = ({ act, phase }: ShownHand): boolean =>
  phase === 'windup' && (act === 'slam' || act === 'sweep' || act === 'volley');
const lands = (now: ShownHand, before: ShownHand | undefined): boolean =>
  before?.act === 'slam' &&
  before.phase === 'windup' &&
  ((now.act === 'slam' && now.phase === 'strike') || now.act === 'stuck');

/** Colours that its material adds, which belong to this one alone. */
export interface OwnLights {
  readonly eyes: Color;
  /** Of the flames in its bowls. */
  readonly fire: Color;
  readonly edge: Color;
  /** What the floor throws back of its light. */
  readonly floor: Color;
}
export const newLights = (): OwnLights => ({
  eyes: new Color(0),
  fire: new Color(0),
  edge: EDGE.plain.clone(),
  floor: new Color(0),
});

/**
 * The Guardian: a head above the stones of its neck, and two hands that hang on nothing. No clips:
 * every picture is worked out from what the rules say (blows.ts, state.ts), so any length of a phase looks
 * right and a blow lands in the tick that the rules want.
 */
export class Guardian {
  readonly root = new Group();
  readonly textures: readonly Texture[];
  readonly #head: Head;
  readonly #hands: readonly [Hand, Hand];
  readonly #fire: Fire;
  readonly #lights: OwnLights;
  readonly #twin: () => Guardian;
  #before: GuardianState | undefined;
  #handsBefore: readonly [ShownHand, ShownHand] | undefined;
  readonly #look = new Vector3();
  readonly #target = new Vector3();
  readonly #push = new Vector3();

  /** `twin` makes another one. */
  constructor(
    body: Object3D,
    lights: OwnLights,
    textures: readonly Texture[],
    twin: () => Guardian,
  ) {
    this.textures = textures;
    this.#lights = lights;
    this.#twin = twin;
    const rig = new Rig(body);
    this.root.add(body);
    this.#head = new Head(rig);
    this.#hands = [new Hand(rig, 'l'), new Hand(rig, 'r')];
    this.#fire = new Fire(rig, lights.fire);
  }

  /** The light of its own fire, in the world, for `Lighting.update`. None while it is out. */
  get glows(): readonly Glow[] {
    return this.#fire.glows;
  }

  /** Another one of the same download: it shares shape, pictures and shader, not its bones. */
  another(): Guardian {
    return this.#twin();
  }

  startAfresh(): void {
    this.#before = undefined;
    this.#handsBefore = undefined;
    this.#head.startAfresh();
    this.#fire.startAfresh();
    for (const hand of this.#hands) hand.startAfresh();
  }

  /**
   * Shows the next picture, `seconds` after the last one. The caller puts `root.position` on the
   * floor; `root` turns by itself.
   */
  update(seconds: number, state: GuardianState): void {
    if (this.#before?.phase === 'dead' && state.phase !== 'dead') this.startAfresh();
    const before = this.#before ?? state;
    this.root.rotation.y = state.yaw + Math.PI;
    const hands = handsOf(state);
    const last = this.#handsBefore;
    if ((state.hurt ?? Infinity) < (before.hurt ?? Infinity)) this.#head.hurt();
    hands.forEach((hand, i) => {
      if (!lands(hand, last?.[i])) return;
      this.#head.shake(1);
      this.#fire.flare();
    });
    this.#before = state;
    this.#handsBefore = hands;

    const passed = Math.min(LONGEST_PAUSE, Math.max(0, seconds));
    const steps = Math.max(1, Math.ceil(passed / STEP - 1e-6));
    const step = passed / steps;
    const warning = hands.filter(warns);
    const head = { warns: warning.length > 0, blow: Math.max(0, ...warning.map(shareOf)) };
    const look = state.looksAt ? this.#seen(state.looksAt, state, this.#look) : null;
    for (let i = 1; i <= steps; i++) {
      const left = (steps - i) / steps;
      const then = { ...state, seconds: earlier(state, before, left) };
      this.#head.update(step, then, look, head);
      this.#fire.update(step, then);
      this.#hands.forEach((hand, side) => {
        const now = hands[side as 0 | 1];
        const then = last?.[side] ?? now;
        const same = then.act === now.act && then.phase === now.phase;
        const { target, push } = now;
        // Without one, straight ahead.
        if (target) this.#seen(target, state, this.#target);
        else this.#target.set(0, 0, 4);
        if (now.act !== 'volley') this.#target.y = 0;
        this.#push.set(push?.x ?? 0, 0, push?.z ?? 0).normalize();
        this.#push.applyAxisAngle(UP, -(state.yaw + Math.PI));
        const seconds = same ? earlier(now, then, left) : Math.max(0, now.seconds - left * passed);
        hand.update(
          step,
          { ...now, seconds },
          {
            target: this.#target,
            push: this.#push,
            worn: state.worn ?? false,
            turned: this.#head.yaw,
            other: this.#hands[side === 0 ? 1 : 0],
          },
        );
      });
    }
    const { eyes, edge, floor } = this.#lights;
    eyes.copy(DANGER).multiplyScalar(this.#head.eyes * EYES_BRIGHT);
    edge.copy(EDGE.plain).lerp(EDGE.burning, Math.min(1, this.#fire.burns));
    floor.copy(FLOOR).multiplyScalar(this.#fire.burns);
    this.#fire.show(this.root, this.#head.yaw);
  }

  /**
   * Where the points of the fingers of a hand are, seen from the root: 0 is the left hand. In the
   * order of the shots of a volley.
   */
  fingertips(hand: 0 | 1): readonly Vector3[] {
    return FINGERS.map((_, finger) => this.#hands[hand].tip(finger, new Vector3()));
  }

  /** A place in the world, as seen from the root. */
  #seen(place: Point, { x, y, z, yaw }: Point & { readonly yaw: number }, to: Vector3): Vector3 {
    return to.set(place.x - x, place.y - y, place.z - z).applyAxisAngle(UP, -(yaw + Math.PI));
  }
}

/** The seconds of a phase a part of the last picture ago. They may pass more slowly than the clock. */
function earlier(
  now: { readonly seconds: number },
  before: { readonly seconds: number },
  left: number,
): number {
  if (now.seconds < before.seconds) return Math.max(0, now.seconds * (1 - left));
  return now.seconds - (now.seconds - before.seconds) * left;
}
