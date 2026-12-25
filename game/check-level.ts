import type { Level } from './level.ts';
import { OBJECTS } from './objects.ts';
import { overlaps, type Box, type Standing } from './shapes.ts';
import { PLAYER_HEIGHT, PLAYER_RADIUS } from './tuning.ts';

/** Refuses mistakes in a level that would only show as something strange while playing. */
export function checkLevel({ solids, objects, monsters, traps, shrines, start }: Level): void {
  const ids = [...objects, ...monsters, ...traps, ...shrines].map(({ id }) => id);
  const twice = ids.find((id, i) => ids.indexOf(id) !== i);
  if (twice !== undefined) throw new Error(`Two things in the level are called "${twice}"`);

  for (const { id, kind, hidden } of objects) {
    if (hidden && !OBJECTS[kind].reactions.some(({ on }) => on === 'reveal')) {
      throw new Error(`"${id}" is hidden, and nothing could ever reveal it`);
    }
  }
  // Around a ramp there is more room than its box says.
  const isInStone = (box: Box): boolean =>
    solids.some((one) => one.risesTo === undefined && overlaps(box, one));
  const things = [...objects, ...shrines];
  for (const [i, thing] of things.entries()) {
    const other = things.slice(i + 1).find((one) => overlaps(thing, one));
    if (other) throw new Error(`"${thing.id}" and "${other.id}" are in the same place`);
    if (isInStone(thing)) throw new Error(`"${thing.id}" is inside of stone`);
  }
  const places = [start, ...shrines.map(({ stand }) => stand)].map(bodyAt);
  if (places.some((body) => isInStone(body) || things.some((thing) => overlaps(body, thing)))) {
    throw new Error('Somebody would begin or come back inside of something');
  }
}

const bodyAt = ({ x, y, z }: Standing): Box => ({
  ...{ x, y, z, height: PLAYER_HEIGHT },
  ...{ width: PLAYER_RADIUS * 2, depth: PLAYER_RADIUS * 2 },
});
