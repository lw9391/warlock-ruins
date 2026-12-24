import type { LevelObject, ObjectKind } from './level.ts';
import type { Reaction } from './reactions.ts';
import type { ObjectState } from './state.ts';

interface ObjectRow {
  /** When nothing can pass through it. `intact` is until it has burnt. */
  readonly solid: 'always' | 'intact' | 'frozen' | 'shown';
  readonly reactions: readonly Reaction[];
}

export const OBJECTS: Readonly<Record<ObjectKind, ObjectRow>> = {
  brazier: { solid: 'always', reactions: [{ on: 'burn', do: 'light' }] },
  vines: { solid: 'intact', reactions: [{ on: 'burn', do: 'burn-away' }] },
  block: { solid: 'always', reactions: [{ on: 'push', do: 'slide' }] },
  water: { solid: 'frozen', reactions: [{ on: 'freeze', do: 'freeze', ticks: 720 }] },
  step: { solid: 'shown', reactions: [{ on: 'reveal', do: 'show', ticks: 300 }] },
};

export function isSolid(kind: ObjectKind, state: ObjectState): boolean {
  switch (OBJECTS[kind].solid) {
    case 'always':
      return true;
    case 'intact':
      return !state.burnt;
    case 'frozen':
      return state.frozenTicks > 0;
    case 'shown':
      return !state.hidden;
  }
}

export function startObject({ id, x, y, z, hidden }: LevelObject): ObjectState {
  return {
    id,
    x,
    y,
    z,
    hidden: hidden ?? false,
    shownTicks: 0,
    lit: false,
    burnt: false,
    frozenTicks: 0,
  };
}
