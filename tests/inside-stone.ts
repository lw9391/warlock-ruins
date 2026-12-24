import type { Box, Point } from '../game/shapes.ts';
import type { GameState } from '../game/state.ts';
import { GREY_ROOM } from '../levels/grey-room.ts';

/** Round the pillar, over the terrace, through the corridor, into corners and along edges. */
export const EVERYWHERE = [
  [-3, -1.5],
  [-4.2, -3],
  [-3, -4.4],
  [-1.8, -3],
  [5, -0.2],
  [13.6, -0.2],
  [13.6, 8.6],
  [10.4, 7.2],
  [7, 7.2],
  [13.6, 11.6],
  [-12.7, 11.6],
  [-12.7, -3.3],
  [-13.6, -3.3],
  [-13.6, 11.6],
  [-9, 9],
  [-9, -7],
  [-6.5, -14],
  [-9.5, -14],
  [-13.6, -16],
  [-6, -17.2],
  [-4, -16],
  [-4, -19.6],
  [-4, -16.5],
  [2, -16.5],
  [1.5, -19.6],
  [7.1, -19.6],
  [7.1, -12],
  [13.6, -12.8],
  [13.6, -8.4],
] as const;

/** Whether a point is inside anything solid, worked out without the physics that is tested. */
export function insideStone({ x, y, z }: Point, state: GameState): boolean {
  const inBox = (box: Box): boolean =>
    Math.abs(x - box.x) < box.width / 2 &&
    Math.abs(z - box.z) < box.depth / 2 &&
    y > box.y &&
    y < box.y + box.height;
  const solids = GREY_ROOM.solids.filter((solid) => {
    if (!inBox(solid)) return false;
    if (solid.risesTo === undefined) return true;
    if (solid.risesTo !== 'east') throw new Error('Only ramps to the east are known here');
    return y - solid.y < ((x - solid.x) / solid.width + 0.5) * solid.height;
  });
  const objects = GREY_ROOM.objects.filter(
    (object, i) =>
      ['brazier', 'vines', 'block'].includes(object.kind) &&
      inBox({ ...object, ...state.objects[i] }),
  );
  return solids.length + objects.length + GREY_ROOM.shrines.filter(inBox).length > 0;
}
