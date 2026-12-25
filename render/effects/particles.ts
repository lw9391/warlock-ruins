import type { Color } from 'three';
import {
  BufferAttribute,
  BufferGeometry,
  CustomBlending,
  DynamicDrawUsage,
  OneFactor,
  OneMinusSrcAlphaFactor,
  Points,
  ShaderMaterial,
  type Scene,
} from 'three';
import type { Point } from '../../game/shapes.ts';
import { seededRandom, spread } from '../random.ts';
import { SIGN_GLSL, SIGNS, type SignName } from './signs.ts';

/** All sparks, flakes, dust and flames together. The oldest make room for new ones. */
const MOST = 900;
/** The place after them is kept for the light at the orb. */
const LIGHT = MOST;

export interface Burst {
  readonly at: Point;
  readonly count: number;
  readonly sign: SignName;
  readonly colour: Color;
  /** 1 is the colour itself; brighter shines and blooms. */
  readonly light?: number;
  /** 0 adds light like a spark, 1 covers like dust. */
  readonly solid?: number;
  /** Metres. */
  readonly size: number;
  /** Seconds until it is gone, give or take a third. */
  readonly life: number;
  /** Metres per second: straight on, and in any direction. */
  readonly along?: Point;
  readonly spread?: number;
  /** Metres around the place in which they begin. */
  readonly room?: number;
  /** Metres per second gained downwards in every second. Below 0 it rises. */
  readonly weight?: number;
  /** Share of the speed that is left after a second. */
  readonly glide?: number;
  /** How many times its size it has in the end. */
  readonly grows?: number;
}

/** Counts how many particles are due, whatever the length of a picture. */
export class Rate {
  #owed = 0;

  take(seconds: number, perSecond: number): number {
    this.#owed = Math.min(this.#owed + seconds * perSecond, 30);
    const now = Math.floor(this.#owed);
    this.#owed -= now;
    return now;
  }
}

/** A pool of small flat shapes that always face the camera. One draw call, and none when empty. */
export class Particles {
  readonly #random = seededRandom(77);
  readonly #points: Points<BufferGeometry, ShaderMaterial>;
  readonly #position = new Float32Array((MOST + 1) * 3);
  readonly #velocity = new Float32Array((MOST + 1) * 3);
  readonly #colour = new Float32Array((MOST + 1) * 4);
  /** Size in metres, sign, share of its life, turn. */
  readonly #look = new Float32Array((MOST + 1) * 4);
  readonly #life = new Float32Array(MOST);
  readonly #size = new Float32Array(MOST);
  readonly #weight = new Float32Array(MOST);
  readonly #glide = new Float32Array(MOST);
  readonly #grows = new Float32Array(MOST);
  #next = 0;
  #alive = 0;
  #lit = false;

  constructor(scene: Scene) {
    const geometry = new BufferGeometry();
    const attribute = (name: string, array: Float32Array, size: number): void => {
      // Not one of the typed ones, which copy what they are given.
      const made = new BufferAttribute(array, size);
      made.setUsage(DynamicDrawUsage);
      geometry.setAttribute(name, made);
    };
    attribute('position', this.#position, 3);
    attribute('velocity', this.#velocity, 3);
    attribute('colour', this.#colour, 4);
    attribute('look', this.#look, 4);
    const material = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      // Whatever covers takes light away by its alpha, and whatever shines has none.
      blending: CustomBlending,
      blendSrc: OneFactor,
      blendDst: OneMinusSrcAlphaFactor,
      uniforms: { height: { value: 720 } },
      vertexShader: /* glsl */ `
        attribute vec3 velocity;
        attribute vec4 colour;
        attribute vec4 look;
        uniform float height;
        varying vec4 vColour;
        varying vec3 vLook;
        varying vec2 vTurn;
        void main() {
          vec4 place = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * place;
          // As far away as its nearest side, or the ground would cut it off in a straight line.
          vec4 near = projectionMatrix * vec4(place.xy, min(place.z + look.x * 0.5, -0.1), 1.0);
          gl_Position.z = near.z / near.w * gl_Position.w;
          float gone = look.z;
          gl_PointSize = gone >= 1.0 ? 0.0 : look.x * projectionMatrix[1][1] * height * 0.5 / gl_Position.w;
          vColour = colour;
          // One right in front of the eyes would cover everything.
          vLook = vec3(look.y, gone, smoothstep(0.5, 1.6, gl_Position.w));
          float turn = look.w * (1.0 + gone * 3.0);
          vec4 ahead = projectionMatrix * modelViewMatrix * vec4(position + velocity * 0.02, 1.0);
          vec2 way = ahead.xy / ahead.w - gl_Position.xy / gl_Position.w;
          // A streak points the way it flies.
          if (look.y > 3.5 && look.y < 4.5 && length(way) > 0.0) turn = atan(way.x, way.y);
          vTurn = vec2(cos(turn), sin(turn));
        }`,
      fragmentShader: /* glsl */ `
        varying vec4 vColour;
        varying vec3 vLook;
        varying vec2 vTurn;
        ${SIGN_GLSL}
        void main() {
          vec2 p = vec2(gl_PointCoord.x, 1.0 - gl_PointCoord.y) * 2.0 - 1.0;
          p = vec2(p.x * vTurn.x - p.y * vTurn.y, p.x * vTurn.y + p.y * vTurn.x);
          float gone = vLook.y;
          float share = shapeAt(vLook.x, p) * (1.0 - gone * gone) * vLook.z;
          if (share <= 0.002) discard;
          gl_FragColor = vec4(vColour.rgb * share, vColour.a * share);
        }`,
    });
    this.#look.fill(1);
    this.#points = new Points(geometry, material);
    this.#points.name = 'particles';
    this.#points.frustumCulled = false;
    this.#points.visible = false;
    // After the danger shapes and other flat things.
    this.#points.renderOrder = 5;
    scene.add(this.#points);
  }

  get alive(): number {
    return this.#alive;
  }

  /** In pixels, for the size of the points. */
  set height(height: number) {
    const uniform = this.#points.material.uniforms['height'];
    if (uniform) uniform.value = height;
  }

  /** One soft light that stays until it is put out, with a `size` of 0. */
  light({ x, y, z }: Point, colour: Color, size: number): void {
    this.#position.set([x, y, z], LIGHT * 3);
    this.#colour.set([colour.r, colour.g, colour.b, 0], LIGHT * 4);
    this.#look.set([size, SIGNS.dot, size > 0 ? 0 : 1, 0], LIGHT * 4);
    this.#lit = size > 0;
  }

  emit(burst: Burst): void {
    const { at, along, colour, light = 1, solid = 0, spread: wild = 0, room = 0 } = burst;
    const random = this.#random;
    for (let n = 0; n < burst.count; n++) {
      const i = this.#next;
      this.#next = (i + 1) % MOST;
      // Any direction alike, and any speed up to the greatest.
      const up = spread(random, 1);
      const around = random() * Math.PI * 2;
      const speed = wild * (0.35 + 0.65 * random());
      const flat = Math.sqrt(1 - up * up) * speed;
      this.#position[i * 3] = at.x + spread(random, room);
      this.#position[i * 3 + 1] = at.y + spread(random, room);
      this.#position[i * 3 + 2] = at.z + spread(random, room);
      this.#velocity[i * 3] = (along?.x ?? 0) + Math.cos(around) * flat;
      this.#velocity[i * 3 + 1] = (along?.y ?? 0) + up * speed;
      this.#velocity[i * 3 + 2] = (along?.z ?? 0) + Math.sin(around) * flat;
      this.#colour[i * 4] = colour.r * light;
      this.#colour[i * 4 + 1] = colour.g * light;
      this.#colour[i * 4 + 2] = colour.b * light;
      this.#colour[i * 4 + 3] = solid;
      this.#life[i] = burst.life * (1 + spread(random, 1 / 3));
      this.#size[i] = burst.size * (0.7 + 0.6 * random());
      this.#look[i * 4] = this.#size[i] ?? 0;
      this.#look[i * 4 + 1] = SIGNS[burst.sign];
      this.#look[i * 4 + 2] = 0;
      this.#look[i * 4 + 3] = random() * Math.PI * 2;
      this.#weight[i] = burst.weight ?? 0;
      this.#glide[i] = burst.glide ?? 1;
      this.#grows[i] = burst.grows ?? 1;
    }
    this.#alive = Math.max(this.#alive, 1);
  }

  update(seconds: number): void {
    // Once more after the last is gone, so that nothing stays on the graphics card.
    if (!this.#points.visible && this.#alive === 0 && !this.#lit) return;
    const [position, velocity, look] = [this.#position, this.#velocity, this.#look];
    let alive = 0;
    for (let i = 0; i < MOST; i++) {
      const gone = look[i * 4 + 2] ?? 1;
      if (gone >= 1) continue;
      const now = gone + seconds / (this.#life[i] ?? 1);
      look[i * 4 + 2] = Math.min(1, now);
      if (now >= 1) continue;
      alive++;
      const kept = (this.#glide[i] ?? 1) ** seconds;
      const size = this.#size[i] ?? 0;
      look[i * 4] = size * (1 + ((this.#grows[i] ?? 1) - 1) * now);
      for (let axis = 0; axis < 3; axis++) {
        const k = i * 3 + axis;
        const speed =
          (velocity[k] ?? 0) * kept - (axis === 1 ? (this.#weight[i] ?? 0) * seconds : 0);
        velocity[k] = speed;
        position[k] = (position[k] ?? 0) + speed * seconds;
      }
    }
    this.#alive = alive;
    this.#points.visible = alive > 0 || this.#lit;
    if (!this.#points.visible) return;
    for (const attribute of Object.values(this.#points.geometry.attributes)) {
      attribute.needsUpdate = true;
    }
  }

  clear(): void {
    for (let i = 0; i <= LIGHT; i++) this.#look[i * 4 + 2] = 1;
    this.#alive = 0;
    this.#lit = false;
    this.#points.visible = false;
  }
}

export const above = ({ x, y, z }: Point, height: number): Point => ({ x, y: y + height, z });
