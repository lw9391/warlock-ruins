import {
  AdditiveBlending,
  BufferGeometry,
  Color,
  DoubleSide,
  DynamicDrawUsage,
  Float32BufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  Quaternion,
  ShaderMaterial,
  Vector3,
  type Scene,
} from 'three';
import type { Spell } from '../../game/spells.ts';
import type { Point } from '../../game/shapes.ts';
import type { Projectile } from '../../game/state.ts';
import { blendPoint, type Moment } from '../blend.ts';
import { fade } from '../camera-rig.ts';
import type { Particles } from './particles.ts';
import { LIGHT_OF, SIGN_OF } from './signs.ts';

const MOST = 8;
/** Metres of glow behind a bolt. */
const TRAIL = 1.7;
/**
 * The rules let a bolt begin in the middle of the player. It is drawn from the orb, and after this
 * many seconds it is where the rules have it.
 */
const FROM_ORB = 0.12;
/** A bolt first seen further from the orb than this was not just cast, in metres. */
const NEAR_ORB = 2.5;
/** Metres between the places where a bolt loses sparks. */
const SPARK_EVERY = 0.45;

const NORTH = new Vector3(0, 0, -1);

interface Bolt {
  id: number;
  spell: Spell;
  readonly at: Vector3;
  /** The way it flies, 1 m long. */
  readonly way: Vector3;
  /** Where its trail begins. */
  readonly from: Vector3;
  /** From where the rules had it to where it was drawn, when it began. */
  readonly offset: Vector3;
  seconds: number;
  sinceSpark: number;
  /** Whether the last state still has it. */
  there: boolean;
}

const newBolt = (): Bolt => ({
  id: 0,
  spell: 'ember',
  at: new Vector3(),
  way: new Vector3(),
  from: new Vector3(),
  offset: new Vector3(),
  seconds: 0,
  sinceSpark: 0,
  there: false,
});

/** The spells that fly: a glowing three-sided shard with a trail. Two draw calls for all. */
export class Bolts {
  /** Those in the air. */
  readonly flying: Bolt[] = [];
  readonly #spare = Array.from({ length: MOST }, newBolt);
  readonly #shards: InstancedMesh;
  readonly #trails: InstancedMesh;
  readonly #particles: Particles;
  readonly #matrix = new Matrix4();
  readonly #turn = new Quaternion();
  readonly #size = new Vector3();
  readonly #colour = new Color();
  readonly #before = new Vector3();

  constructor(scene: Scene, particles: Particles) {
    this.#particles = particles;
    const add = (name: string, mesh: InstancedMesh): InstancedMesh => {
      mesh.name = name;
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.setColorAt(0, this.#colour);
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.renderOrder = 4;
      scene.add(mesh);
      return mesh;
    };
    const plain = new MeshBasicMaterial({ side: DoubleSide });
    this.#shards = add('bolts', new InstancedMesh(shardGeometry(), plain, MOST));
    this.#trails = add('trails', new InstancedMesh(trailGeometry(), trailMaterial(), MOST));
  }

  /** `orb` is where the staff's orb is now. */
  update({ previous, current, blend }: Moment, orb: Vector3, seconds: number): void {
    for (const bolt of this.flying) bolt.there = false;
    for (const projectile of current.projectiles) {
      const last = previous.projectiles.find(({ id }) => id === projectile.id) ?? projectile;
      this.#follow(projectile, blendPoint(last, projectile, blend), orb, seconds);
    }
    for (let i = this.flying.length - 1; i >= 0; i--) {
      if (!this.flying[i]?.there) this.#spare.push(...this.flying.splice(i, 1));
    }

    this.flying.forEach(({ at, way, from, spell }, i) => {
      this.#turn.setFromUnitVectors(NORTH, way);
      this.#matrix.compose(at, this.#turn, this.#size.set(1, 1, 1));
      this.#shards.setMatrixAt(i, this.#matrix);
      this.#shards.setColorAt(i, this.#colour.copy(LIGHT_OF[spell]).multiplyScalar(5));
      const length = Math.max(0.01, Math.min(TRAIL, at.distanceTo(from)));
      this.#matrix.compose(at, this.#turn, this.#size.set(1, 1, length));
      this.#trails.setMatrixAt(i, this.#matrix);
      this.#trails.setColorAt(i, this.#colour.copy(LIGHT_OF[spell]).multiplyScalar(2.4));
    });
    for (const mesh of [this.#shards, this.#trails]) {
      mesh.count = this.flying.length;
      mesh.visible = mesh.count > 0;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  #follow({ id, spell, velocity }: Projectile, at: Point, orb: Vector3, seconds: number): void {
    let bolt = this.flying.find((one) => one.id === id);
    if (!bolt) {
      bolt = this.#spare.pop();
      if (!bolt) return;
      this.flying.push(bolt);
      Object.assign(bolt, { id, spell, seconds: 0, sinceSpark: 0 });
      bolt.way.copy(velocity).normalize();
      bolt.offset.copy(orb).sub(at);
      bolt.from.copy(orb);
      if (bolt.offset.length() > NEAR_ORB) {
        bolt.offset.set(0, 0, 0);
        bolt.from.copy(at).addScaledVector(bolt.way, -TRAIL);
      }
      bolt.at.copy(at).add(bolt.offset);
    }
    bolt.there = true;
    bolt.seconds += seconds;
    bolt.way.copy(velocity).normalize();
    this.#before.copy(bolt.at);
    bolt.at.copy(at).addScaledVector(bolt.offset, fade(bolt.seconds, FROM_ORB));
    bolt.sinceSpark += this.#before.distanceTo(bolt.at);
    if (bolt.sinceSpark < SPARK_EVERY) return;
    bolt.sinceSpark = 0;
    this.#particles.emit({
      at: bolt.at,
      count: 2,
      sign: SIGN_OF[spell],
      colour: LIGHT_OF[spell],
      light: 2.5,
      size: 0.12,
      life: 0.35,
      spread: 0.7,
      weight: 1,
    });
  }
}

/** Two long pyramids on one triangle, with the point ahead at -Z. */
function shardGeometry(): BufferGeometry {
  const [front, back, radius] = [-0.26, 0.2, 0.085];
  const rim = [0, 1, 2].map((i) => {
    const angle = (i / 3) * Math.PI * 2;
    return [Math.sin(angle) * radius, Math.cos(angle) * radius, 0] as const;
  });
  const positions = rim.flatMap((corner, i) => {
    const next = rim[(i + 1) % 3] ?? corner;
    return [0, 0, front, ...corner, ...next, 0, 0, back, ...next, ...corner];
  });
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  return geometry;
}

/** Two crossed strips from the head at 0 to the tail at 1 along +Z. In `uv`, y goes that way. */
function trailGeometry(): BufferGeometry {
  const half = 0.1;
  const [positions, uvs]: [number[], number[]] = [[], []];
  for (const upright of [false, true]) {
    for (const [side, far] of [
      [-1, 0],
      [1, 0],
      [1, 1],
      [-1, 0],
      [1, 1],
      [-1, 1],
    ] as const) {
      positions.push(upright ? 0 : side * half, upright ? side * half : 0, far);
      uvs.push(side, far);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  return geometry;
}

function trailMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    blending: AdditiveBlending,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vColour;
      void main() {
        vUv = uv;
        vColour = instanceColor;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vColour;
      void main() {
        float left = 1.0 - vUv.y;
        float share = left * left * (1.0 - abs(vUv.x));
        gl_FragColor = vec4(vColour * share, share);
      }`,
  });
}
