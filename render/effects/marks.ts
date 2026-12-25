import {
  Color,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  PlaneGeometry,
  Quaternion,
  ShaderMaterial,
  Vector3,
  type Scene,
} from 'three';
import type { Box, Point } from '../../game/shapes.ts';
import { seededRandom } from '../random.ts';

/** The oldest mark makes room for a new one. */
const MOST = 24;
/** Seconds that a mark stays, and how long it fades in the end. */
const LASTS = 20;
const FADES = 4;
/** Metres above the surface. */
const ABOVE = 0.012;
/** Metres within which a surface counts as the one that was hit. */
const TOUCHES = 0.35;

const FACING = new Vector3(0, 0, 1);

/** Soot that Ember leaves on stone. One draw call. */
export class Marks {
  readonly #mesh: InstancedMesh<PlaneGeometry, ShaderMaterial>;
  readonly #age = new Float32Array(MOST).fill(LASTS);
  readonly #strength = new InstancedBufferAttribute(new Float32Array(MOST), 1);
  readonly #random = seededRandom(3);
  readonly #turn = new Quaternion();
  readonly #matrix = new Matrix4();
  readonly #normal = new Vector3();
  readonly #place = new Vector3();
  readonly #size = new Vector3();
  #next = 0;

  constructor(scene: Scene) {
    const geometry = new PlaneGeometry(1, 1);
    this.#strength.setUsage(DynamicDrawUsage);
    geometry.setAttribute('strength', this.#strength);
    const material = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
      uniforms: { soot: { value: new Color('#0E0A08') }, ember: { value: new Color('#FF9A3C') } },
      vertexShader: /* glsl */ `
        attribute float strength;
        varying float vStrength;
        varying vec2 vUv;
        void main() {
          vStrength = strength;
          vUv = uv * 2.0 - 1.0;
          gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 soot;
        uniform vec3 ember;
        varying float vStrength;
        varying vec2 vUv;
        void main() {
          float angle = atan(vUv.x, vUv.y);
          float ragged = 0.62 + 0.16 * sin(angle * 5.0) + 0.12 * sin(angle * 11.0 + 2.0);
          float away = length(vUv) / ragged;
          float cover = (1.0 - smoothstep(0.35, 1.0, away)) * min(1.0, vStrength);
          // Above 1 it still glows from the hit.
          float hot = max(0.0, vStrength - 1.0) * (1.0 - smoothstep(0.0, 0.6, away));
          gl_FragColor = vec4(mix(soot, ember * 2.0, hot), 0.88 * cover);
        }`,
    });
    this.#mesh = new InstancedMesh(geometry, material, MOST);
    this.#mesh.name = 'marks';
    this.#mesh.frustumCulled = false;
    this.#mesh.visible = false;
    for (let i = 0; i < MOST; i++) this.#mesh.setMatrixAt(i, new Matrix4().makeScale(0, 0, 0));
    scene.add(this.#mesh);
  }

  /** `normal` is the way the surface faces. */
  add(at: Point, normal: Point, size: number): void {
    const i = this.#next;
    this.#next = (i + 1) % MOST;
    this.#age[i] = 0;
    this.#normal.set(normal.x, normal.y, normal.z);
    this.#turn.setFromUnitVectors(FACING, this.#normal);
    this.#turn.multiply(new Quaternion().setFromAxisAngle(FACING, this.#random() * Math.PI * 2));
    this.#place.set(at.x, at.y, at.z).addScaledVector(this.#normal, ABOVE);
    this.#size.setScalar(size * (0.85 + 0.3 * this.#random()));
    this.#mesh.setMatrixAt(i, this.#matrix.compose(this.#place, this.#turn, this.#size));
    this.#mesh.instanceMatrix.needsUpdate = true;
    this.#mesh.visible = true;
  }

  update(seconds: number): void {
    if (!this.#mesh.visible) return;
    let left = false;
    for (let i = 0; i < MOST; i++) {
      const age = Math.min(LASTS, (this.#age[i] ?? LASTS) + seconds);
      this.#age[i] = age;
      this.#strength.setX(i, Math.min(1, (LASTS - age) / FADES) + Math.max(0, 1 - age / 0.8));
      left ||= age < LASTS;
    }
    this.#strength.needsUpdate = true;
    this.#mesh.visible = left;
  }

  clear(): void {
    this.#age.fill(LASTS);
    this.#mesh.visible = false;
  }
}

/**
 * The way the surface of the nearest box faces at a point that was hit, or null in the air. Events
 * name the point only.
 */
export function surfaceAt(boxes: readonly Box[], { x, y, z }: Point): Point | null {
  let best: { readonly away: number; readonly normal: Point } | null = null;
  for (const box of boxes) {
    const [dx, dy, dz] = [x - box.x, y - (box.y + box.height / 2), z - box.z];
    // How far outside each pair of sides, and below 0 how far inside.
    const out = [
      Math.abs(dx) - box.width / 2,
      Math.abs(dy) - box.height / 2,
      Math.abs(dz) - box.depth / 2,
    ] as const;
    const most = Math.max(...out);
    if (Math.abs(most) > (best?.away ?? TOUCHES)) continue;
    const normal = {
      x: most === out[0] ? Math.sign(dx) : 0,
      y: most === out[1] ? Math.sign(dy) : 0,
      z: most === out[2] ? Math.sign(dz) : 0,
    };
    best = { away: Math.abs(most), normal };
  }
  return best?.normal ?? null;
}
