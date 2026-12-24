import type { Box } from '../game/shapes.ts';

type Range = readonly [from: number, to: number];

/** A box by its sides, which fit together more easily than middles and sizes. */
export function box([minX, maxX]: Range, [minY, maxY]: Range, [minZ, maxZ]: Range): Box {
  return {
    x: (minX + maxX) / 2,
    y: minY,
    z: (minZ + maxZ) / 2,
    width: maxX - minX,
    height: maxY - minY,
    depth: maxZ - minZ,
  };
}

/** Steps that rise to the east and end at `endX`, level with a floor `count * rise` high. */
export function stairsEast(
  endX: number,
  z: Range,
  { rise, run, count }: { readonly rise: number; readonly run: number; readonly count: number },
): readonly Box[] {
  return Array.from({ length: count }, (_, i) =>
    box([endX - (count - i) * run, endX], [i * rise, (i + 1) * rise], z),
  );
}
