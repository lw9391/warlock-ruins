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

type Things = Pick<GameState, 'objects' | 'monsters'>;

/** Everything that a spell does goes through here, and all of it is written in the rows. */
export function touch(turn: Turn, state: GameState, on: Who, touch: Touch): GameState {
  let next = state;
  for (const row of reactions(turn.level, state, on)) {
    if (row.on === touch.element) next = react(turn, next, on, row, touch);
  }
  return next;
}

/** Whether this is the right spell for it, even if there is nothing left to do. */
export const reactsTo = (turn: Turn, state: Things, on: Who, element: Element): boolean =>
  reactions(turn.level, state, on).some((row) => row.on === element);

/** For the reticle. What is no longer hidden has nothing left to reveal. */
export function affectedBy(level: Level, state: Things, on: Who | null): readonly Element[] {
  if (on === null || state.objects.some(({ id, hidden }) => id === on && hidden)) return [];
  const elements = new Set(reactions(level, state, on).map((row) => row.on));
  if (level.objects.some(({ id }) => id === on)) elements.delete('reveal');
  return [...elements];
}

/** Something hidden only reacts to what reveals it. */
function reactions(level: Level, { objects, monsters }: Things, on: Who): readonly Reaction[] {
  const monster = monsters.find(({ id }) => id === on);
  if (monster) return monster.phase === 'dead' ? [] : MONSTERS[monster.kind].reactions;
  const trap = level.traps.find(({ id }) => id === on);
  if (trap) return TRAPS[trap.kind].reactions;
  const object = level.objects.find(({ id }) => id === on);
  if (!object) return [];
  const rows = OBJECTS[object.kind].reactions;
  const hidden = objects.some(({ id, hidden }) => id === on && hidden);
  return hidden ? rows.filter((row) => row.on === 'reveal') : rows;
}

function react(turn: Turn, state: GameState, on: Who, row: Reaction, touch: Touch): GameState {
  if (state.monsters.some(({ id }) => id === on)) return touchMonster(turn, state, on, row, touch);
  if (state.traps.some(({ id }) => id === on)) return touchTrap(turn, state, on, row, touch);
  return touchObject(turn, state, on, row, touch);
}
