import {
  BufferGeometry,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  Mesh,
  ShaderMaterial,
  Vector2,
  type Scene,
} from 'three';
import type { Lane, Point } from '../../game/shapes.ts';
import { PALETTE } from '../palette.ts';

/** More attacks at once are not shown. DESIGN, section 6, allows two monsters, and traps besides. */
const MOST = 6;
/** Metres above the ground, so that the shape is not lost in it. */
const ABOVE = 0.03;

/** The four corners of the ground that an attack covers, going round. */
export function cornersOf({ x, y, z, yaw, length, width }: Lane): readonly Point[] {
  const [ahead, right] = [
    { x: -Math.sin(yaw), z: -Math.cos(yaw) },
    { x: Math.cos(yaw), z: -Math.sin(yaw) },
  ];
  const corner = (side: number, far: number): Point => ({
    x: x + right.x * side * (width / 2) + ahead.x * far,
    y,
    z: z + right.z * side * (width / 2) + ahead.z * far,
  });
  return [corner(-1, 0), corner(1, 0), corner(1, length), corner(-1, length)];
}

/**
 * The red shapes on the ground: exactly the area that will be hit, filling from the middle until
 * the hit lands. The rim shows how far, the filling how soon.
 */
export class Lanes {
  readonly #meshes: readonly Mesh<BufferGeometry, ShaderMaterial>[];
  #used = 0;

  constructor(scene: Scene) {
    this.#meshes = Array.from({ length: MOST }, () => {
      const geometry = new BufferGeometry();
      geometry.setAttribute('position', new Float32BufferAttribute(new Float32Array(12), 3));
      geometry.setAttribute('uv', new Float32BufferAttribute([-1, -1, 1, -1, 1, 1, -1, 1], 2));
      geometry.setIndex([0, 1, 2, 0, 2, 3]);
      const material = new ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
        uniforms: {
          colour: { value: new Color(PALETTE.danger) },
          filled: { value: 0 },
          /** Half the width and half the length, in metres. */
          extent: { value: new Vector2() },
        },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          uniform vec3 colour;
          uniform float filled;
          uniform vec2 extent;
          varying vec2 vUv;
          void main() {
            vec2 inside = (1.0 - abs(vUv)) * extent;
            float rim = 1.0 - smoothstep(0.05, 0.08, min(inside.x, inside.y));
            float middle = max(abs(vUv.x), abs(vUv.y));
            float full = step(middle, filled);
            float front = full * smoothstep(filled - 0.12, filled, middle) * step(filled, 0.999);
            float cover = max(rim, 0.22 + 0.5 * full);
            gl_FragColor = vec4(colour * (0.9 + 0.8 * rim + 0.6 * front), cover);
          }`,
      });
      const mesh = new Mesh(geometry, material);
      mesh.name = 'lane';
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.renderOrder = 1;
      scene.add(mesh);
      return mesh;
    });
  }

  /** The shapes shown at present. */
  get shown(): readonly Mesh<BufferGeometry, ShaderMaterial>[] {
    return this.#meshes.slice(0, this.#used);
  }

  /** Call before the lanes of a picture are added. */
  begin(): void {
    this.#used = 0;
    for (const mesh of this.#meshes) mesh.visible = false;
  }

  /** `filled` goes from 0 to 1, when the hit lands. */
  add(lane: Lane, filled: number): void {
    const mesh = this.#meshes[this.#used];
    if (!mesh) return;
    this.#used++;
    const position = mesh.geometry.getAttribute('position');
    cornersOf(lane).forEach(({ x, y, z }, i) => position.setXYZ(i, x, y + ABOVE, z));
    position.needsUpdate = true;
    const { uniforms } = mesh.material;
    if (uniforms['filled']) uniforms['filled'].value = filled;
    (uniforms['extent']?.value as Vector2).set(lane.width / 2, lane.length / 2);
    mesh.visible = true;
  }
}
