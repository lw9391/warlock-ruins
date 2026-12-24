import type { Level } from '../game/level.ts';
import { box, stairsEast } from './boxes.ts';

const SOUTH = Math.PI;
const EAST = -Math.PI / 2;

const FLOOR = [-6, 0] as const;
const WALL = [0, 5] as const;

/**
 * Milestone 1's room, 28 by 32 m, with one of everything that has to feel right before more is
 * built. The player starts in the south and looks north, along -Z.
 *
 * - in the middle, open floor for the fight with the jaguar, and a pillar for the camera;
 * - in the east, a terrace with a ramp and stairs of 0.2, 0.3 and 0.38 m;
 * - in the west, a roofed corridor with darts, dry vines at its end and a brazier outside;
 * - behind that a pit, a ledge that is just too high and a block in its groove;
 * - in the north, a ledge that only a hidden step leads to, and water in front of an alcove.
 */
export const GREY_ROOM: Level = {
  solids: [
    // The floor, around the pit and the pool, and what lies under both.
    box([-14, 14], FLOOR, [-20, -17]),
    box([-14, 8], FLOOR, [-17, -13.5]),
    box([-14, 14], FLOOR, [-13.5, -12]),
    box([-14, -12], FLOOR, [-12, -8.5]),
    box([-8, 14], FLOOR, [-12, -8.5]),
    box([-14, 14], FLOOR, [-8.5, -1]),
    { ...box([-14, -11.5], FLOOR, [-1, 2]), unsafe: true },
    box([-11.5, 14], FLOOR, [-1, 2]),
    box([-14, 14], FLOOR, [2, 12]),
    box([-14, 14], [-7, -6], [-20, 12]),

    box([-15, 15], [-7, 5], [-21, -20]),
    box([-15, 15], [-7, 5], [12, 13]),
    box([-15, -14], [-7, 5], [-20, 12]),
    box([14, 15], [-7, 5], [-20, 12]),

    // The pillar.
    box([-3.6, -2.4], WALL, [-3.6, -2.4]),

    // The terrace. Between its two heights lies one more step, of 0.32 m.
    box([10, 14], [0, 1.2], [-2, 9]),
    box([10, 14], [0, 1.52], [-8, -2]),
    ...stairsEast(10, [6, 8.5], { rise: 0.2, run: 0.35, count: 6 }),
    ...stairsEast(10, [2.5, 5], { rise: 0.3, run: 0.35, count: 4 }),
    ...stairsEast(10, [-5, -2.5], { rise: 0.38, run: 0.4, count: 4 }),
    { ...box([6.7, 10], [0, 1.2], [-1.5, 1]), risesTo: 'east' },

    // The corridor.
    box([-11.5, -11], [0, 3.3], [-4, 8]),
    box([-14, -11.5], [3, 3.3], [-4, 6]),

    // Two ledges: one a little too high, and one that needs the hidden step.
    box([-14, -10], [0, 0.45], [-20, -17.5]),
    box([-3, 1], [0, 0.7], [-20, -17]),

    // The wall beside the pool.
    box([7.5, 8], WALL, [-20, -13]),
  ],
  objects: [
    { id: 'brazier-corridor', kind: 'brazier', ...box([-10.6, -9.8], [0, 1.1], [-5.6, -4.8]) },
    { id: 'brazier-floor', kind: 'brazier', ...box([4.6, 5.4], [0, 1.1], [-12.4, -11.6]) },
    { id: 'vines', kind: 'vines', ...box([-14, -11.5], [0, 3], [-4, -3.7]) },
    {
      id: 'block',
      kind: 'block',
      ...box([-8.5, -7.5], [0, 1.2], [-16.5, -15.5]),
      groove: { axis: 'x', from: -10, to: -6 },
    },
    // Ice lies a little under both banks.
    { id: 'pool', kind: 'water', ...box([8, 14], [-3, -0.15], [-17, -13.5]) },
    {
      id: 'hidden-step',
      kind: 'step',
      ...box([-1.6, -0.4], [0, 0.35], [-17, -16.2]),
      hidden: true,
    },
  ],
  monsters: [
    {
      id: 'jaguar',
      kind: 'jaguar',
      x: 0,
      y: 0,
      z: -11,
      yaw: SOUTH,
      region: { minX: -7.5, maxX: 6.5, minZ: -14.5, maxZ: 4 },
    },
  ],
  traps: [
    {
      id: 'darts',
      kind: 'darts',
      ...box([-14, -13.9], [0.6, 1.6], [-1, 1]),
      plate: { minX: -14, maxX: -11.5, minZ: 1, maxZ: 2 },
      lane: { x: -14, y: 0, z: 0, yaw: EAST, length: 2.5, width: 2 },
    },
  ],
  shrines: [
    {
      id: 'shrine',
      ...box([-3.5, -2.5], [0, 1.6], [8.5, 9.5]),
      stand: { x: -3, y: 0, z: 7.3, yaw: 0 },
    },
  ],
  start: { x: 0, y: 0, z: 7, yaw: 0 },
  fallBelow: -1.5,
};
