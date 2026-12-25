import type { Who } from './events.ts';
import type { Level } from './level.ts';
import { MONSTERS } from './monsters.ts';
import { OBJECTS } from './objects.ts';
import { touchMonster } from './prowling.ts';
import type { Element, Reaction, Touch } from './reactions.ts';
import type { GameState } from './state.ts';
import { touchObject } from './things.ts';
import { touchTrap } from './trapping.ts';
import { TRAPS } from './traps.ts';
import type { Turn } from './turn.ts';

type Things = Pick<GameState, 'monsters'>;

/** Everything that a spell does goes through here, and all of it is written in the rows. */
export function touch(turn: Turn, state: GameState, on: Who, touch: Touch): GameState {
  const { monster, trap, object } = find(turn.level, state, on);
  let next = state;
  for (const row of monster ? MONSTERS[monster.kind].reactions : []) {
    if (row.on === touch.element) next = touchMonster(turn, next, on, row, touch);
  }
  for (const row of trap ? TRAPS[trap.kind].reactions : []) {
    if (row.on === touch.element) next = touchTrap(turn, next, on, row, touch);
  }
  for (const row of object ? OBJECTS[object.kind].reactions : []) {
    if (row.on === touch.element) next = touchObject(turn, next, on, row, touch);
  }
  return next;
}

/** Whether this is the right spell for it, even if there is nothing left to do. */
export const reactsTo = (turn: Turn, state: Things, on: Who, element: Element): boolean =>
  reactions(turn.level, state, on).some((row) => row.on === element);

/** For the reticle. That something can be revealed is not told. */
export function affectedBy(level: Level, state: Things, on: Who | null): readonly Element[] {
  if (on === null) return [];
  const elements = new Set(reactions(level, state, on).map((row) => row.on));
  if (find(level, state, on).object) elements.delete('reveal');
  return [...elements];
}

/** Nothing hidden and nothing dead is ever named by a ray, so nobody can ask for those here. */
function reactions(level: Level, state: Things, on: Who): readonly Reaction[] {
  const { monster, trap, object } = find(level, state, on);
  if (monster) return MONSTERS[monster.kind].reactions;
  if (trap) return TRAPS[trap.kind].reactions;
  return object ? OBJECTS[object.kind].reactions : [];
}

const find = ({ objects, traps }: Level, { monsters }: Things, on: Who) => ({
  monster: monsters.find(({ id }) => id === on),
  trap: traps.find(({ id }) => id === on),
  object: objects.find(({ id }) => id === on),
});
