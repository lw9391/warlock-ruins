import type { Level } from './level.ts';
import { OBJECTS } from './objects.ts';
import { overlaps } from './shapes.ts';

/** Refuses mistakes in a level that would only show as something strange while playing. */
export function checkLevel({ solids, objects, monsters, traps, shrines }: Level): void {
  const ids = [...objects, ...monsters, ...traps, ...shrines].map(({ id }) => id);
  const twice = ids.find((id, i) => ids.indexOf(id) !== i);
  if (twice !== undefined) throw new Error(`Two things in the level are called "${twice}"`);

  for (const { id, kind, hidden } of objects) {
    if (hidden && !OBJECTS[kind].reactions.some(({ on }) => on === 'reveal')) {
      throw new Error(`"${id}" is hidden, and nothing could ever reveal it`);
    }
  }
  const things = [...objects, ...shrines];
  for (const [i, thing] of things.entries()) {
    const other = things.slice(i + 1).find((one) => overlaps(thing, one));
    if (other) throw new Error(`"${thing.id}" and "${other.id}" are in the same place`);
    // Around a ramp there is more room than its box says.
    const isInStone = solids.some((one) => one.risesTo === undefined && overlaps(thing, one));
    if (isInStone) throw new Error(`"${thing.id}" is inside of stone`);
  }
}
