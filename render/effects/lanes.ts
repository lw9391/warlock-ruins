import {
  BufferGeometry,
  Color,
  DoubleSide,
  DynamicDrawUsage,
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
/** Nearer to each other than this, in metres, two sides are on one line. */
const CLOSE = 1e-3;
/** Of all triangles of one shape. A lane that turns on stairs needs about a third of them. */
export const MOST_CORNERS = 900;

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

/** Lays a geometry over the floor that a lane covers. */
function shape(geometry: BufferGeometry, lane: Lane): void {
  const [position, uv] = [geometry.getAttribute('position'), geometry.getAttribute('uv')];
  const ahead = { x: -Math.sin(lane.yaw), z: -Math.cos(lane.yaw) };
  const pieces = lane.ground ?? [cornersOf(lane)];
  let used = 0;
  // No piece has a corner that points inwards, so triangles from its first corner cover it.
  for (const piece of [...pieces, ...frontsOf(pieces)]) {
    for (let i = 2; i < piece.length && used + 3 <= MOST_CORNERS; i++) {
      for (const corner of [piece[0], piece[i - 1], piece[i]]) {
        if (!corner) continue;
        const { x, y, z } = corner;
        const [toX, toZ] = [x - lane.x, z - lane.z];
        const far = toX * ahead.x + toZ * ahead.z;
        const aside = toZ * ahead.x - toX * ahead.z;
        position.setXYZ(used, x, y + ABOVE, z);
        uv.setXY(used, (2 * aside) / lane.width, (2 * far) / lane.length - 1);
        used++;
      }
    }
  }
  geometry.setDrawRange(0, used);
  position.needsUpdate = uv.needsUpdate = true;
}

/** The upright fronts of steps between two pieces, a little before the stone. */
export function frontsOf(pieces: readonly (readonly Point[])[]): readonly (readonly Point[])[] {
  const fronts: (readonly Point[])[] = [];
  const sides = pieces.map((piece) => piece.map((a, i) => [a, piece[(i + 1) % piece.length] ?? a]));
  for (const [i, uppers] of sides.entries()) {
    for (const [a, b] of uppers as [Point, Point][]) {
      const long = Math.hypot(b.x - a.x, b.z - a.z);
      const way = { x: (b.x - a.x) / long, z: (b.z - a.z) / long };
      const far = ({ x, z }: Point): number => (x - a.x) * way.x + (z - a.z) * way.z;
      const aside = ({ x, z }: Point): number => (x - a.x) * way.z - (z - a.z) * way.x;
      for (const [c, d] of sides.flatMap((side, j) => (j === i ? [] : side)) as [Point, Point][]) {
        // A lower side on the same line, which runs the other way round its own piece.
        if (Math.abs(aside(c)) > CLOSE || Math.abs(aside(d)) > CLOSE) continue;
        const [from, to] = [Math.max(0, far(d)), Math.min(long, far(c))];
        if (to - from < CLOSE) continue;
        const heights = [from, to].map((at) => [
          a.y + ((b.y - a.y) * at) / long,
          d.y + ((c.y - d.y) * (at - far(d))) / (far(c) - far(d)),
        ]) as [[number, number], [number, number]];
        const [[top1, foot1], [top2, foot2]] = heights;
        if (top1 + top2 - foot1 - foot2 < CLOSE) continue;
        const out = turnsLeft(pieces[i] ?? []) ? 1 : -1;
        const place = (at: number, y: number): Point => ({
          x: a.x + way.x * at + way.z * out * ABOVE,
          y,
          z: a.z + way.z * at - way.x * out * ABOVE,
        });
        fronts.push([place(from, top1), place(to, top2), place(to, foot2), place(from, foot1)]);
      }
    }
  }
  return fronts;
}

/** Which way round a piece goes, seen from above. */
const turnsLeft = (piece: readonly Point[]): boolean =>
  piece.reduce((sum, a, i) => {
    const b = piece[(i + 1) % piece.length] ?? a;
    return sum + a.x * b.z - b.x * a.z;
  }, 0) > 0;

/**
 * The red shapes on the ground: exactly the area that will be hit, filling from the middle until
 * the hit lands. The rim shows how far, the filling how soon.
 */
export class Lanes {
  readonly #meshes: readonly Mesh<BufferGeometry, ShaderMaterial>[];
  /** What each of them has the shape of. */
  readonly #drawn: Lane[] = [];
  #used = 0;

  constructor(scene: Scene) {
    this.#meshes = Array.from({ length: MOST }, () => {
      const geometry = new BufferGeometry();
      for (const [name, size] of [
        ['position', 3],
        ['uv', 2],
      ] as const) {
        const numbers = new Float32BufferAttribute(new Float32Array(MOST_CORNERS * size), size);
        geometry.setAttribute(name, numbers.setUsage(DynamicDrawUsage));
      }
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
    // Once it stands still there is nothing to work out again.
    if (this.#drawn[this.#used - 1] !== lane) shape(mesh.geometry, lane);
    this.#drawn[this.#used - 1] = lane;
    const { uniforms } = mesh.material;
    if (uniforms['filled']) uniforms['filled'].value = filled;
    (uniforms['extent']?.value as Vector2).set(lane.width / 2, lane.length / 2);
    mesh.visible = true;
  }
}
