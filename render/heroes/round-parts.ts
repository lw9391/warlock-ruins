import {
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Matrix4,
  Mesh,
  Vector3,
  type Material,
} from 'three';

/** The outline of a round part, from below: height and radius in metres. */
export type Outline = readonly (readonly [height: number, radius: number])[];

/**
 * What a hero carries, put together from round parts along +Y into one mesh. Built from plain
 * triangles: Three's own shapes would add to what every player downloads.
 */
export class RoundParts {
  readonly #positions: number[] = [];
  readonly #colours: number[] = [];
  readonly #glows: number[] = [];

  add(outline: Outline, sides: number, colour: string, place = new Matrix4(), glow = 0): void {
    const { r, g, b } = new Color(colour);
    const point = ([height, radius]: readonly [number, number], side: number): Vector3 => {
      const angle = (side / sides) * 2 * Math.PI;
      return new Vector3(Math.sin(angle) * radius, height, Math.cos(angle) * radius).applyMatrix4(
        place,
      );
    };
    outline.slice(1).forEach((upper, i) => {
      const lower = outline[i] ?? upper;
      for (let side = 0; side < sides; side++) {
        const [a, c] = [point(lower, side), point(upper, side)];
        const [b1, d] = [point(lower, side + 1), point(upper, side + 1)];
        // At the end of a round part, one of the two triangles has no size.
        const faces = [lower[1] > 0 ? [a, b1, d] : [], upper[1] > 0 ? [a, d, c] : []];
        for (const corner of faces.flat()) {
          this.#positions.push(...corner.toArray());
          this.#colours.push(r, g, b);
          this.#glows.push(glow);
        }
      }
    });
  }

  mesh(material: Material): Mesh {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(this.#positions, 3));
    geometry.setAttribute('color', new Float32BufferAttribute(this.#colours, 3));
    geometry.setAttribute('_glow', new Float32BufferAttribute(this.#glows, 1));
    geometry.computeVertexNormals();
    const mesh = new Mesh(geometry, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }
}
