import type { BufferGeometry } from 'three';
import {
  AdditiveBlending,
  CircleGeometry,
  Color,
  DoubleSide,
  Mesh,
  RingGeometry,
  ShaderMaterial,
  SphereGeometry,
  type Scene,
} from 'three';
import type { Point } from '../../game/shapes.ts';
import { PALETTE } from '../palette.ts';
import { LIGHT_OF } from './signs.ts';

/** Seconds that each wave takes to reach its full size, and then to fade (ART_DIRECTION, 6). */
const FORCE = { grows: 0.22, fades: 0.16 };
const FROST = { grows: 0.25, fades: 0.5 };
/** How far Sight has grown is in the state. */
const SIGHT = { grows: 0, fades: 0.35 };
/** Radians missing from Force's ring, in sum. Never complete: that is for secrets. */
const GAP = 1.3;
/** Metres above the ground at which the ring of Force leaves the hand. */
const HAND = 1.2;

export interface Cone {
  readonly reach: number;
  readonly angle: number;
}

interface Lasts {
  /** Seconds. */
  readonly grows: number;
  readonly fades: number;
}

/** One thing that grows once and then fades. It keeps its place in the scene while unseen. */
class Wave {
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>;
  readonly #lasts: Lasts;
  /** Places the mesh for a share of its growth, from 0 to 1. */
  #place: (grown: number) => void = () => undefined;
  #age = Infinity;

  constructor(
    scene: Scene,
    name: string,
    geometry: BufferGeometry,
    lasts: Lasts,
    colour: Color,
    /** GLSL that sets `share`, how bright a point is. It knows vUv, vNormal, vView and grown. */
    looks: string,
  ) {
    this.#lasts = lasts;
    const material = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      blending: AdditiveBlending,
      uniforms: { colour: { value: colour }, strength: { value: 1 }, grown: { value: 0 } },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vNormal;
        varying vec3 vView;
        varying vec3 vPlace;
        void main() {
          vUv = uv;
          vPlace = position;
          vNormal = normalize(normalMatrix * normal);
          vec4 place = modelViewMatrix * vec4(position, 1.0);
          vView = normalize(-place.xyz);
          gl_Position = projectionMatrix * place;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 colour;
        uniform float strength;
        uniform float grown;
        varying vec2 vUv;
        varying vec3 vNormal;
        varying vec3 vView;
        varying vec3 vPlace;
        void main() {
          float share = 0.0;
          ${looks}
          gl_FragColor = vec4(colour * share * strength, share * strength);
        }`,
    });
    this.mesh = new Mesh(geometry, material);
    this.mesh.name = name;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 3;
    scene.add(this.mesh);
  }

  start(place: (grown: number) => void): void {
    this.#place = place;
    this.#age = 0;
    this.#show();
  }

  update(seconds: number): void {
    if (!this.mesh.visible) return;
    this.#age += seconds;
    this.#show();
  }

  /** Shows it at full strength for this picture. Afterwards it fades. */
  hold(): void {
    this.start(() => undefined);
  }

  stop(): void {
    this.#age = Infinity;
    this.#show();
  }

  #show(): void {
    const { grows, fades } = this.#lasts;
    const { uniforms } = this.mesh.material;
    const left = 1 - Math.max(0, this.#age - grows) / fades;
    this.mesh.visible = left > 0;
    if (left <= 0) return;
    // Fast at first, so that it answers the key at once.
    const grown = 1 - (1 - (grows > 0 ? Math.min(1, this.#age / grows) : 1)) ** 2;
    if (uniforms['strength']) uniforms['strength'].value = left;
    if (uniforms['grown']) uniforms['grown'].value = grown;
    this.#place(grown);
  }
}

/** Force's ring and its push over the ground, the breath of Frost, and the sphere of Sight. */
export class Waves {
  readonly #ring: Wave;
  readonly #push: Wave;
  readonly #breath: Wave;
  readonly #sphere: Wave;

  constructor(scene: Scene) {
    this.#ring = new Wave(
      scene,
      'force-ring',
      new RingGeometry(0.86, 1, 48, 1, Math.PI / 2 + GAP / 2, Math.PI * 2 - GAP),
      FORCE,
      LIGHT_OF.force,
      'share = 0.9 * smoothstep(0.86, 0.97, length(vPlace.xy));',
    );
    this.#push = new Wave(
      scene,
      'force-push',
      fan(1),
      FORCE,
      LIGHT_OF.force,
      /* glsl */ `
        float away = length(vPlace.xz);
        share = 0.55 * smoothstep(0.72, 0.98, away);`,
    );
    this.#breath = new Wave(
      scene,
      'frost-breath',
      fan(1),
      FROST,
      LIGHT_OF.frost,
      /* glsl */ `
        float away = length(vPlace.xz);
        float side = atan(vPlace.x, -vPlace.z);
        float spikes = 0.12 * abs(sin(side * 34.0)) + 0.08 * abs(sin(side * 13.0 + 1.0));
        float front = away + spikes;
        share = (0.25 + 0.75 * smoothstep(0.75, 0.98, front)) * step(front, 1.0) * 0.8;`,
    );
    this.#sphere = new Wave(
      scene,
      'sight-sphere',
      new SphereGeometry(1, 48, 24),
      SIGHT,
      new Color(PALETTE.sight),
      /* glsl */ `
        float rim = 1.0 - abs(dot(normalize(vNormal), normalize(vView)));
        float lines = smoothstep(0.92, 1.0, abs(sin(vPlace.y * 22.0)));
        share = 0.16 + 1.4 * rim * rim * rim + 0.45 * lines;`,
    );
  }

  force({ x, z }: Point, floor: number, yaw: number, { reach, angle }: Cone): void {
    const widest = reach * Math.tan(angle / 2);
    const [ring, push] = [this.#ring.mesh, this.#push.mesh];
    this.#ring.start((grown) => {
      const away = 0.6 + (reach - 0.6) * grown;
      ring.position.set(x - Math.sin(yaw) * away, floor + HAND, z - Math.cos(yaw) * away);
      ring.rotation.set(0, yaw, 0);
      ring.scale.setScalar(0.35 + (widest - 0.35) * grown);
    });
    fit(this.#push.mesh, angle);
    this.#push.start((grown) => {
      push.position.set(x, floor + 0.05, z);
      push.rotation.set(0, yaw, 0);
      push.scale.setScalar(Math.max(0.05, reach * grown));
    });
  }

  frost({ x, z }: Point, floor: number, yaw: number, { reach, angle }: Cone): void {
    const { mesh } = this.#breath;
    fit(mesh, angle);
    this.#breath.start((grown) => {
      mesh.position.set(x, floor + 0.06, z);
      mesh.rotation.set(0, yaw, 0);
      mesh.scale.setScalar(Math.max(0.05, reach * grown));
    });
  }

  /** For every picture while it grows. */
  sight({ x, y, z }: Point, radius: number): void {
    const { mesh } = this.#sphere;
    mesh.position.set(x, y + HAND, z);
    mesh.scale.setScalar(Math.max(0.05, radius));
    this.#sphere.hold();
  }

  update(seconds: number): void {
    for (const wave of this.#all) wave.update(seconds);
  }

  clear(): void {
    for (const wave of this.#all) wave.stop();
  }

  get #all(): readonly Wave[] {
    return [this.#ring, this.#push, this.#breath, this.#sphere];
  }
}

/** A flat piece of a circle with its point at 0, open towards -Z. */
const fan = (angle: number): BufferGeometry =>
  new CircleGeometry(1, 24, Math.PI / 2 - angle / 2, angle).rotateX(-Math.PI / 2);

/** Makes a fan of another angle, if it has to be. Cones differ by spell and hardly ever change. */
function fit(mesh: Mesh<BufferGeometry, ShaderMaterial>, angle: number): void {
  if (mesh.userData['angle'] === angle) return;
  mesh.userData['angle'] = angle;
  mesh.geometry.dispose();
  mesh.geometry = fan(angle);
}
