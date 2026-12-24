import {
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Matrix4,
  Uint16BufferAttribute,
  Vector3,
  type ColorRepresentation,
} from 'three';
import { spread, type Random } from './random.ts';

export interface BlockOptions {
  readonly size: readonly [x: number, y: number, z: number];
  /** The middle of the block. */
  readonly at: readonly [x: number, y: number, z: number];
  readonly colour: ColorRepresentation;
  /** How far each corner may be moved, in metres. */
  readonly wear?: number;
  readonly chamfer?: number;
  /** Shrinks the top, as a share of the bottom. */
  readonly taper?: number;
  readonly turn?: Matrix4;
  /** 0 for stone, more for things that shine by themselves. */
  readonly glow?: number;
  /** The one bone that moves this block. */
  readonly bone?: number;
}

const SIGNS = [-1, 1] as const;

/**
 * Collects worn stone blocks into one mesh with flat faces and colours baked into the vertices, so
 * that a whole kit piece or character is a single draw call.
 */
export class MeshBuilder {
  readonly #random: Random;
  readonly #positions: number[] = [];
  readonly #normals: number[] = [];
  readonly #colours: number[] = [];
  readonly #glows: number[] = [];
  readonly #bones: number[] = [];

  constructor(random: Random) {
    this.#random = random;
  }

  /** A box with every edge and corner cut off: 44 triangles. */
  block(options: BlockOptions): this {
    const { size, at, wear = 0.015, taper = 1 } = options;
    const half = new Vector3(...size).multiplyScalar(0.5);
    const cut = Math.min(options.chamfer ?? 0.05, half.x * 0.6, half.y * 0.6, half.z * 0.6);

    // Three points for each of the eight corners, one on each face that meets there.
    const corners = new Map<string, readonly [Vector3, Vector3, Vector3]>();
    for (const x of SIGNS) {
      for (const y of SIGNS) {
        for (const z of SIGNS) {
          const moved = new Vector3(
            spread(this.#random, wear),
            spread(this.#random, wear),
            spread(this.#random, wear),
          );
          const narrow = y > 0 ? taper : 1;
          const point = (cutX: number, cutY: number, cutZ: number): Vector3 =>
            new Vector3(
              x * (half.x * narrow - cutX),
              y * (half.y - cutY),
              z * (half.z * narrow - cutZ),
            ).add(moved);
          corners.set(`${x}${y}${z}`, [point(0, cut, cut), point(cut, 0, cut), point(cut, cut, 0)]);
        }
      }
    }
    const corner = (x: number, y: number, z: number, axis: 0 | 1 | 2): Vector3 => {
      const points = corners.get(`${x}${y}${z}`);
      if (!points) throw new Error('A block has eight corners');
      return points[axis];
    };

    const place = new Matrix4().makeTranslation(...at);
    if (options.turn) place.multiply(options.turn);
    const shade = 1 + spread(this.#random, 0.06);
    const face = (...points: Vector3[]): void => {
      this.#face(points, place, options, shade);
    };

    for (const a of SIGNS) {
      face(corner(a, -1, -1, 0), corner(a, 1, -1, 0), corner(a, 1, 1, 0), corner(a, -1, 1, 0));
      face(corner(-1, a, -1, 1), corner(1, a, -1, 1), corner(1, a, 1, 1), corner(-1, a, 1, 1));
      face(corner(-1, -1, a, 2), corner(1, -1, a, 2), corner(1, 1, a, 2), corner(-1, 1, a, 2));
      for (const b of SIGNS) {
        face(corner(a, b, -1, 0), corner(a, b, 1, 0), corner(a, b, 1, 1), corner(a, b, -1, 1));
        face(corner(a, -1, b, 0), corner(a, 1, b, 0), corner(a, 1, b, 2), corner(a, -1, b, 2));
        face(corner(-1, a, b, 1), corner(1, a, b, 1), corner(1, a, b, 2), corner(-1, a, b, 2));
        for (const c of SIGNS) face(corner(a, b, c, 0), corner(a, b, c, 1), corner(a, b, c, 2));
      }
    }
    return this;
  }

  /** A thin leaf from two triangles. Needs a material that shows both sides. */
  leaf(root: Vector3, tip: Vector3, width: number, colour: ColorRepresentation): this {
    const across = new Vector3(tip.z - root.z, 0, root.x - tip.x).normalize().multiplyScalar(width);
    const middle = root
      .clone()
      .lerp(tip, 0.45)
      .add(new Vector3(0, 0.12, 0));
    const [a, b] = [middle.clone().add(across), middle.clone().sub(across)];
    const place = new Matrix4();
    const options: BlockOptions = { size: [0, 0, 0], at: [0, 0, 0], colour };
    this.#triangle([root, a, b], new Vector3(0, 1, 0), place, options, 0.6);
    this.#triangle([a, tip, b], new Vector3(0, 1, 0), place, options, 1.1);
    return this;
  }

  /**
   * Finishes the mesh. Its lower part is darkened and its upward faces bleached, which grounds a
   * piece without any light being worked out for it.
   */
  build(options: { readonly darkBase?: number } = {}): BufferGeometry {
    const { darkBase = 0.45 } = options;
    let [low, high] = [Infinity, -Infinity];
    for (let i = 1; i < this.#positions.length; i += 3) {
      low = Math.min(low, this.#positions[i] ?? 0);
      high = Math.max(high, this.#positions[i] ?? 0);
    }
    const colours = this.#colours.map((value, i) => {
      const vertex = Math.floor(i / 3);
      if ((this.#glows[vertex] ?? 0) > 0) return value;
      const y = this.#positions[vertex * 3 + 1] ?? 0;
      const up = this.#normals[vertex * 3 + 1] ?? 0;
      const lift = Math.min(1, (y - low) / Math.min(1.2, Math.max(0.01, high - low)));
      return value * (1 - darkBase * (1 - lift) ** 2) * (1 + 0.14 * Math.max(0, up));
    });

    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(this.#positions, 3));
    geometry.setAttribute('normal', new Float32BufferAttribute(this.#normals, 3));
    geometry.setAttribute('color', new Float32BufferAttribute(colours, 3));
    geometry.setAttribute('_glow', new Float32BufferAttribute(this.#glows, 1));
    return geometry;
  }

  /** As `build`, for a mesh whose blocks follow bones. */
  buildSkinned(options: { readonly darkBase?: number } = {}): BufferGeometry {
    const geometry = this.build(options);
    geometry.setAttribute(
      'skinIndex',
      new Uint16BufferAttribute(
        this.#bones.flatMap((bone) => [bone, 0, 0, 0]),
        4,
      ),
    );
    geometry.setAttribute(
      'skinWeight',
      new Float32BufferAttribute(
        this.#bones.flatMap(() => [1, 0, 0, 0]),
        4,
      ),
    );
    return geometry;
  }

  /** Adds a flat face around the block's middle, turned outwards whatever the order of points. */
  #face(points: Vector3[], place: Matrix4, options: BlockOptions, shade: number): void {
    const [a, b, c] = points;
    if (!a || !b || !c) throw new Error('A face has at least three points');
    const normal = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
    if (normal.dot(a) < 0) {
      points.reverse();
      normal.negate();
    }
    const [first, ...rest] = points;
    for (let i = 0; i + 1 < rest.length; i++) {
      const [second, third] = [rest[i], rest[i + 1]];
      if (first && second && third) {
        this.#triangle([first, second, third], normal, place, options, shade);
      }
    }
  }

  #triangle(
    points: readonly Vector3[],
    normal: Vector3,
    place: Matrix4,
    options: BlockOptions,
    shade: number,
  ): void {
    const colour = new Color(options.colour).multiplyScalar(shade);
    const turned = normal.clone().transformDirection(place);
    for (const point of points) {
      this.#positions.push(...point.clone().applyMatrix4(place).toArray());
      this.#normals.push(...turned.toArray());
      this.#colours.push(colour.r, colour.g, colour.b);
      this.#glows.push(options.glow ?? 0);
      this.#bones.push(options.bone ?? 0);
    }
  }
}
