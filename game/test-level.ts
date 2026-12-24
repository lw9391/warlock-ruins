import type { Level } from './level.ts';
import type { Box } from './shapes.ts';

/** Flat floor, 40 by 40 m, whose top is at 0. */
export const FLOOR: Box = { x: 0, y: -1, z: 0, width: 40, height: 1, depth: 40 };

/** A small level for a test. The player starts in the middle and looks north. */
export function testLevel(change: Partial<Level> = {}): Level {
  return {
    solids: [FLOOR],
    objects: [],
    monsters: [],
    traps: [],
    shrines: [],
    start: { x: 0, y: 0, z: 0, yaw: 0 },
    fallBelow: -3,
    ...change,
  };
}

/** A box whose south side is at `z`, across the way north from the start. */
export const ahead = (z: number, height: number, depth: number, width = 8): Box => ({
  x: 0,
  y: 0,
  z: z - depth / 2,
  width,
  height,
  depth,
});

/** Steps that rise to the north from `z` on, and a floor at their top. */
export const stairs = (z: number, rise: number, run: number, count: number): readonly Box[] =>
  Array.from({ length: count }, (_, i) =>
    ahead(z - i * run, (i + 1) * rise, (count - i) * run + 6),
  );
