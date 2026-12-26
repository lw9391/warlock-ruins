import {
  AnimationMixer,
  LoopOnce,
  SkinnedMesh,
  type AnimationAction,
  type AnimationClip,
  type Material,
  type Object3D,
  type Vector3,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { Act, Character } from './character.ts';

/** The pack's character is 2.1 m tall with its hood; this makes the warlock about 1.8 m. */
const SCALE = 0.86;
/** The pack's run clip looks right at this speed, in metres per second. */
const CLIP_RUN_SPEED = 5;
const FADE = 0.12;

const CLIP_OF_ACT: Partial<Record<Act, string>> = {
  ember: 'cast',
  force: 'cast',
  frost: 'cast',
  sight: 'sight',
  roll: 'roll',
  heal: 'heal',
  hit: 'hit',
  death: 'death',
};
/** The game's roll lasts longer than the pack's dodge (DESIGN, section 2). */
const CLIP_SECONDS: Partial<Record<string, number>> = { roll: 0.6, 'roll-back': 0.6 };
/** Movements that end with the action. The others may go on a little after it. */
const EXACT: ReadonlySet<string> = new Set(['roll', 'roll-back', 'heal', 'cast']);

export class Warlock implements Character {
  /** It has none: its colours are in its vertices. */
  readonly textures = [];
  readonly root: Object3D;
  readonly #mixer: AnimationMixer;
  readonly #actions = new Map<string, AnimationAction>();
  readonly #orb: Object3D;
  #current: AnimationAction;
  #frozen = false;

  static async load(url: string, material: Material): Promise<Warlock> {
    const { scene, animations } = await new GLTFLoader().loadAsync(url);
    return new Warlock(scene, animations, material);
  }

  constructor(scene: Object3D, clips: readonly AnimationClip[], material: Material) {
    this.root = scene;
    scene.scale.setScalar(SCALE);
    scene.traverse((item) => {
      if (!(item instanceof SkinnedMesh)) return;
      item.material = material;
      item.castShadow = true;
      item.receiveShadow = true;
      // Its bounds are those of the resting pose, and the player is always in view.
      item.frustumCulled = false;
    });
    const hand = scene.getObjectByName('handslotr');
    if (!hand) throw new Error('The warlock has no staff hand');
    this.#orb = hand;

    this.#mixer = new AnimationMixer(scene);
    for (const clip of clips) this.#actions.set(clip.name, this.#mixer.clipAction(clip));
    this.#current = this.clip('idle');
    this.#current.play();
    this.#mixer.addEventListener('finished', ({ action }) => {
      // A movement that is fading out also ends. Only the one being shown leads back to idle.
      if (action !== this.#current || action === this.#actions.get('death')) return;
      this.#fadeTo(this.clip('idle'));
    });
  }

  get clipNames(): readonly string[] {
    return [...this.#actions.keys()];
  }

  /** The name of the movement that is playing. */
  get playing(): string {
    return this.#current.getClip().name;
  }

  clip(name: string): AnimationAction {
    const action = this.#actions.get(name);
    if (!action) throw new Error(`The warlock has no clip "${name}"`);
    return action;
  }

  /** Where the staff's orb is in the world. */
  orb(target: Vector3): Vector3 {
    return this.#orb.localToWorld(target.set(0, 1.36, 0));
  }

  /** Plays the movement of an action once, if there is one. */
  act(action: Act, speed: number, seconds?: number): void {
    const name = action === 'roll' && speed === 0 ? 'roll-back' : CLIP_OF_ACT[action];
    if (name !== undefined) this.playOnce(name, EXACT.has(name) ? seconds : undefined);
  }

  playOnce(name: string, seconds = CLIP_SECONDS[name]): void {
    const next = this.clip(name);
    next.setLoop(LoopOnce, 1);
    next.clampWhenFinished = true;
    next.timeScale = seconds === undefined ? 1 : next.getClip().duration / seconds;
    // Pressed again while it plays: start over.
    if (next === this.#current) next.reset().play();
    else this.#fadeTo(next);
  }

  startAfresh(): void {
    this.#frozen = false;
    this.#mixer.stopAllAction();
    this.#current = this.clip('idle').reset().play();
  }

  /** Holds one moment of a movement, to look at it. */
  freeze(name: string, seconds: number): void {
    this.#frozen = true;
    this.#mixer.stopAllAction();
    const action = this.clip(CLIP_OF_ACT[name as Act] ?? name)
      .reset()
      .play();
    action.time = Math.min(seconds, action.getClip().duration);
    this.#current = action;
    this.#mixer.update(0);
  }

  /** `speed` is in metres per second over the ground. */
  update(seconds: number, speed: number): void {
    if (this.#frozen) return;
    const [idle, run] = [this.clip('idle'), this.clip('run')];
    run.timeScale = Math.max(0.3, speed / CLIP_RUN_SPEED);
    if (this.#current === idle || this.#current === run) {
      const wanted = speed > 0 ? run : idle;
      if (wanted !== this.#current) this.#fadeTo(wanted);
    }
    this.#mixer.update(seconds);
  }

  #fadeTo(next: AnimationAction): void {
    this.#current.fadeOut(FADE);
    next.reset().fadeIn(FADE).play();
    this.#current = next;
  }
}
