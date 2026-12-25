import {
  Color,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  type Camera,
  type Scene,
  type Texture,
} from 'three';
import type { GameEvent } from '../../game/events.ts';
import type { MonsterSpawn } from '../../game/level.ts';
import type { Spell } from '../../game/spells.ts';
import type { MonsterState } from '../../game/state.ts';
import { blendLane, blendMonster, type Moment, type ShownMonster } from '../blend.ts';
import { Cover, FlatMaterial, Skin } from '../effects/cover.ts';
import type { Lanes } from '../effects/lanes.ts';
import { Rate, type Particles } from '../effects/particles.ts';
import { LIGHT_OF } from '../effects/signs.ts';
import { PALETTE } from '../palette.ts';
import type { MonsterFigure } from './monster-figure.ts';

/** Seconds that a hit turns a monster bright. */
const FLASH = 0.11;
/** Seconds that its health is shown after a hit (ART_DIRECTION, section 6). */
const BAR = 3;
const BAR_FADE = 0.4;
/** Seconds at the end of its death in which a body falls to dust, and how far it sinks, in metres. */
const CRUMBLES = 0.28;
const SINKS = 0.35;
const DUST = new Color(PALETTE.limestoneDark);
/** Metres above the feet, for the bar. */
const BAR_HEIGHT = 1.35;

/** How much of a warning has passed, from 0 to 1: the hit lands when it is full. */
export const progress = ({ seconds, length }: { seconds: number; length: number }): number =>
  length > 0 ? Math.min(1, seconds / length) : 0;

class Monster {
  readonly id: string;
  readonly figure: MonsterFigure;
  readonly #cover: Cover;
  readonly #rime: Skin;
  readonly #flat = new FlatMaterial({ adds: false });
  readonly #bar = healthBar();
  readonly #flash = new Color();
  readonly #particles: Particles;
  readonly #dust = new Rate();
  #flashFor = 0;
  #barFor = 0;

  constructor(scene: Scene, id: string, figure: MonsterFigure, particles: Particles) {
    this.id = id;
    this.#particles = particles;
    this.figure = figure;
    this.#cover = new Cover(figure.root);
    this.#rime = new Skin(figure.root);
    this.#rime.material.look(new Color(PALETTE.frost), { edge: 1.1, body: 0.22, cover: 1 });
    scene.add(figure.root, this.#bar);
  }

  hit(spell: Spell | null): void {
    this.#flashFor = FLASH;
    this.#barFor = BAR;
    // White with a little of the spell in it, so that it differs from every glow.
    this.#flash.copy(spell ? LIGHT_OF[spell] : LIGHT_OF.force).lerp(new Color(1, 1, 1), 0.5);
    this.#flat.look(this.#flash, { edge: 0.7, body: 0.9, cover: 1 });
  }

  update(
    from: MonsterState,
    to: MonsterState,
    blend: number,
    lanes: Lanes,
    eye: Camera,
    [world, seconds]: readonly [world: number, seconds: number],
  ): void {
    const shown = blendMonster(from, to, blend);
    const { root } = this.figure;
    root.position.set(shown.x, shown.y, shown.z);
    const gone = shown.phase === 'dead' && progress(shown) === 1;
    root.visible = !gone;
    if (gone) {
      this.#bar.visible = false;
      return;
    }
    this.figure.update(world, shown);
    if (shown.phase === 'dead') this.#fallToDust(shown, world);

    // The flash is over before the world moves on, so it follows the player's own time.
    this.#cover.wear(this.#flashFor > 0 ? this.#flat : null);
    this.#flashFor = Math.max(0, this.#flashFor - seconds);
    this.#rime.visible = to.slowTicks > 0 && this.#cover.worn === null;

    const lane = blendLane(from, to, blend);
    if (lane) lanes.add(lane, shown.phase === 'windup' ? progress(shown) : 1);

    this.#barFor = Math.max(0, this.#barFor - world);
    this.#bar.visible = this.#barFor > 0;
    if (!this.#bar.visible) return;
    this.#bar.position.set(shown.x, shown.y + BAR_HEIGHT, shown.z);
    this.#bar.quaternion.copy(eye.quaternion);
    const { share, cover } = this.#bar.material.uniforms;
    if (share) share.value = to.health / to.maxHealth;
    if (cover) cover.value = Math.min(1, this.#barFor / BAR_FADE);
  }

  /** It lies for a moment, and then nothing of it is left. */
  #fallToDust({ x, y, z, seconds, length }: ShownMonster, world: number): void {
    // Of the dead nobody needs to know the health.
    this.#barFor = Math.min(this.#barFor, BAR_FADE);
    const left = length - seconds;
    if (left > CRUMBLES) return;
    this.figure.root.position.y -= SINKS * (1 - left / CRUMBLES);
    this.#particles.emit({
      at: { x, y: y + 0.2, z },
      count: this.#dust.take(world, 90),
      sign: 'smoke',
      colour: DUST,
      light: 0.8,
      solid: 0.6,
      size: 0.45,
      life: 0.7,
      spread: 0.6,
      room: 0.55,
      grows: 2,
      weight: -0.3,
    });
  }

  /** Forgets everything, for monsters that are new again. */
  clear(): void {
    this.#flashFor = this.#barFor = 0;
    this.figure.startAfresh();
  }
}

/** All monsters of a level, with what shows their harm and their attacks. */
export class Monsters {
  readonly #monsters: readonly Monster[];

  /** `figures` are the bodies of `spawns`, in the same order. */
  constructor(
    scene: Scene,
    spawns: readonly MonsterSpawn[],
    figures: readonly MonsterFigure[],
    particles: Particles,
  ) {
    this.#monsters = figures.map(
      (figure, i) => new Monster(scene, spawns[i]?.id ?? '', figure, particles),
    );
  }

  get textures(): readonly Texture[] {
    // Bodies of one kind share theirs.
    return [...new Set(this.#monsters.flatMap(({ figure }) => figure.textures))];
  }

  handle(events: readonly GameEvent[]): void {
    for (const event of events) {
      if (event.type === 'hit') {
        this.#monsters.find(({ id }) => id === event.who)?.hit(event.spell);
      }
      if (event.type === 'rested' || (event.type === 'returned' && event.to === 'shrine')) {
        for (const monster of this.#monsters) monster.clear();
      }
    }
  }

  update(
    { previous, current, blend }: Moment,
    lanes: Lanes,
    eye: Camera,
    times: readonly [world: number, seconds: number],
  ): void {
    current.monsters.forEach((state, i) => {
      this.#monsters[i]?.update(previous.monsters[i] ?? state, state, blend, lanes, eye, times);
    });
  }
}

/** A small bar that faces the camera. Bone on basalt: red is for danger only. */
function healthBar(): Mesh<PlaneGeometry, ShaderMaterial> {
  const material = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      full: { value: new Color(PALETTE.bone) },
      empty: { value: new Color(PALETTE.basalt).multiplyScalar(0.4) },
      share: { value: 1 },
      cover: { value: 1 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 full;
      uniform vec3 empty;
      uniform float share;
      uniform float cover;
      varying vec2 vUv;
      void main() {
        vec2 rim = min(vUv, 1.0 - vUv) * vec2(0.9, 0.11);
        float inside = step(0.02, min(rim.x, rim.y));
        float along = (vUv.x - 0.0222) / 0.9556;
        gl_FragColor = vec4(mix(empty, full, inside * step(along, share)), cover * 0.95);
      }`,
  });
  const bar = new Mesh(new PlaneGeometry(0.9, 0.11), material);
  bar.name = 'health-bar';
  bar.visible = false;
  bar.renderOrder = 6;
  return bar;
}
