import {
  BoxGeometry,
  Color,
  Float32BufferAttribute,
  Mesh,
  type BufferGeometry,
  type Material,
} from 'three';
import type { Solid } from '../../game/level.ts';
import type { Box } from '../../game/shapes.ts';

export function solidMesh(geometry: BufferGeometry, material: Material): Mesh {
  const mesh = new Mesh(geometry, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** A box of one colour that stands on the point it is placed at. */
export function boxGeometry(
  { width, height, depth }: Pick<Box, 'width' | 'height' | 'depth'>,
  colour: string,
  glow = 0,
): BufferGeometry {
  const geometry = new BoxGeometry(width, height, depth).translate(0, height / 2, 0).toNonIndexed();
  const { count } = geometry.getAttribute('position');
  const { r, g, b } = new Color(colour);
  const colours = Array.from({ length: count }, () => [r, g, b]).flat();
  geometry.setAttribute('color', new Float32BufferAttribute(colours, 3));
  geometry.setAttribute('_glow', new Float32BufferAttribute(new Float32Array(count).fill(glow), 1));
  return geometry;
}

export function solidGeometry(solid: Solid, colour: string, glow = 0): BufferGeometry {
  const geometry = boxGeometry(solid, colour, glow);
  if (solid.risesTo !== undefined) {
    // Lowers the side of the top opposite to the one that stays.
    const corners = geometry.getAttribute('position');
    for (let i = 0; i < corners.count; i++) {
      const [x, z] = [corners.getX(i), corners.getZ(i)];
      if ({ north: z > 0, south: z < 0, west: x > 0, east: x < 0 }[solid.risesTo]) {
        corners.setY(i, 0);
      }
    }
    geometry.computeVertexNormals();
  }
  return geometry.translate(solid.x, solid.y, solid.z);
}
