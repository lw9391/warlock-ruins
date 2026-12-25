import type { Who } from './events.ts';
import type { Level, LevelObject } from './level.ts';
import { MONSTERS } from './monsters.ts';
import { wantsSolid } from './objects.ts';
import type { ObjectReaction, Touch } from './reactions.ts';
import { forwards, overlaps, type Box, type Point } from './shapes.ts';
import type { GameState, ObjectState } from './state.ts';
import { CELL, PLAYER_HEIGHT, PLAYER_RADIUS, SLIDE_ALONG, SLIDE_TICKS } from './tuning.ts';
import type { Turn } from './turn.ts';

/** What one row does to an object. */
export function touchObject(
  turn: Turn,
  state: GameState,
  on: Who,
  row: ObjectReaction,
  touch: Touch,
): GameState {
  const objects = state.objects.map((object) => {
    if (object.id !== on) return object;
    const after = change(turn.level, state, object, row, touch);
    const { x, y, z } = object;
    if (after !== object) turn.tell({ type: 'reacted', who: on, did: row.do, at: { x, y, z } });
    return after;
  });
  return { ...state, objects };
}

/** The same object when there is nothing to do. */
function change(
  level: Level,
  state: GameState,
  object: ObjectState,
  row: ObjectReaction,
  touch: Touch,
): ObjectState {
  switch (row.do) {
    case 'light':
      return object.lit ? object : { ...object, lit: true };
    case 'burn-away':
      return object.burnt ? object : { ...object, burnt: true };
    case 'freeze':
      return { ...object, frozenTicks: row.ticks };
    case 'show':
      // What anybody can see is not revealed, and neither is what was revealed for good.
      if (!object.hidden && object.shownTicks === 0) return object;
      return { ...object, hidden: false, shownTicks: row.ticks };
    case 'slide': {
      const slidesTo = nextCell(level, state, object, touch);
      // Once moved, a hidden block stays revealed, even if it was just about to hide.
      return slidesTo === null ? object : { ...object, slidesTo, shownTicks: 0, hidden: false };
    }
  }
}

/** The middle of the next cell away from the push, or null when the block cannot go there. */
function nextCell(
  level: Level,
  { objects }: GameState,
  object: ObjectState,
  { yaw }: Touch,
): number | null {
  const spec = level.objects.find(({ id }) => id === object.id);
  if (!spec?.groove || object.slidesTo !== null) return null;
  const { axis, from, to } = spec.groove;
  const push = forwards(yaw)[axis];
  if (Math.abs(push) < SLIDE_ALONG) return null;
  const next = object[axis] + Math.sign(push) * CELL;
  if (next < from || next > to) return null;
  const there = boxOf(spec, { ...object, [axis]: next });
  const taken = level.objects.some((other, i) => {
    const now = objects[i];
    if (!now?.solid || other === spec) return false;
    const goal = other.groove && now.slidesTo !== null ? { [other.groove.axis]: now.slidesTo } : {};
    return overlaps(there, boxOf(other, now)) || overlaps(there, boxOf(other, { ...now, ...goal }));
  });
  return taken ? null : next;
}

const boxOf = ({ width, height, depth }: LevelObject, { x, y, z }: Point): Box => ({
  x,
  y,
  z,
  width,
  height,
  depth,
});

/** What lasts for a while grows older. */
export function passObjects(turn: Turn, state: GameState): GameState {
  const objects = state.objects.map((object) => {
    const { id, x, y, z, frozenTicks, shownTicks } = object;
    if (frozenTicks === 0 && shownTicks === 0) return object;
    const over = (did: 'freeze' | 'show'): void => {
      turn.tell({ type: 'wore-off', who: id, did, at: { x, y, z } });
    };
    if (frozenTicks === 1) over('freeze');
    if (shownTicks === 1) over('show');
    return {
      ...object,
      frozenTicks: Math.max(0, frozenTicks - 1),
      shownTicks: Math.max(0, shownTicks - 1),
      hidden: object.hidden || shownTicks === 1,
    };
  });
  return { ...state, objects };
}

/** Blocks slide on, and things turn solid or stop being so. Comes after everybody has moved. */
export function settleObjects(turn: Turn, state: GameState): GameState {
  const objects = state.objects.map((before, i) => {
    const spec = turn.level.objects[i];
    if (!spec) return before;
    const object = slide(spec, before, state);
    const solid =
      wantsSolid(spec.kind, object) && (object.solid || !isInTheWay(boxOf(spec, object), state));
    return solid === object.solid ? object : { ...object, solid };
  });
  return { ...state, objects };
}

/** After somebody was put somewhere, nothing may be solid around them. */
export const makeRoom = (level: Level, state: GameState): readonly ObjectState[] =>
  state.objects.map((object, i) => {
    const spec = level.objects[i];
    const isFree = !object.solid || !spec || !isInTheWay(boxOf(spec, object), state);
    return isFree ? object : { ...object, solid: false };
  });

/** A block waits for whoever stands in its way. */
function slide(spec: LevelObject, object: ObjectState, state: GameState): ObjectState {
  const { slidesTo } = object;
  if (!spec.groove || slidesTo === null) return object;
  const { axis } = spec.groove;
  const left = slidesTo - object[axis];
  const step = CELL / SLIDE_TICKS;
  const arrives = Math.abs(left) <= step * 1.001;
  const at = arrives ? slidesTo : object[axis] + Math.sign(left) * step;
  const moved = { ...object, [axis]: at, slidesTo: arrives ? null : slidesTo };
  return isInTheWay(boxOf(spec, moved), state) ? object : moved;
}

/** Whether somebody stands there, or would after a fall. Nothing may turn solid around them. */
function isInTheWay(box: Box, { player, monsters }: GameState): boolean {
  const size = { width: PLAYER_RADIUS * 2, depth: PLAYER_RADIUS * 2, height: PLAYER_HEIGHT };
  const { x, y, z } = player;
  return [
    { x, y, z, ...size },
    { x: player.safe.x, y: player.safe.y, z: player.safe.z, ...size },
    ...monsters
      .filter(({ phase }) => phase !== 'dead')
      .map((monster) => {
        const { radius, height } = MONSTERS[monster.kind];
        const wide = radius * 2;
        const { x, y, z } = monster;
        return { x, y, z, width: wide, depth: wide, height };
      }),
  ].some((body) => overlaps(body, box));
}
