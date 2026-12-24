import type { Level } from '../game/level.ts';
import { box } from './boxes.ts';

/** Nothing but floor, for the stress scene, whose walls are only a picture. */
export const OPEN_FLOOR: Level = {
  solids: [box([-1000, 1000], [-1, 0], [-1000, 1000])],
  objects: [],
  monsters: [],
  traps: [],
  shrines: [],
  start: { x: 0, y: 0, z: 0, yaw: 0 },
  fallBelow: -10,
};
