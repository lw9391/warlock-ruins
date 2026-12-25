import type { LevelObject, ObjectKind } from './level.ts';
import type { ObjectReaction } from './reactions.ts';
import type { ObjectState } from './state.ts';

interface ObjectRow {
  /** When nothing can pass through it. `intact` is until it has burnt. */
  readonly solid: 'always' | 'intact' | 'frozen' | 'shown';
  readonly reactions: readonly ObjectReaction[];
}

export const OBJECTS: Readonly<Record<ObjectKind, ObjectRow>> = {
  brazier: { solid: 'always', reactions: [{ on: 'burn', do: 'light' }] },
  vines: { solid: 'intact', reactions: [{ on: 'burn', do: 'burn-away' }] },
  block: {
    solid: 'always',
    reactions: [
      { on: 'push', do: 'slide' },
      { on: 'reveal', do: 'show', ticks: 300 },
    ],
  },
  water: { solid: 'frozen', reactions: [{ on: 'freeze', do: 'freeze', ticks: 720 }] },
  step: { solid: 'shown', reactions: [{ on: 'reveal', do: 'show', ticks: 300 }] },
};

/** Whether nothing should pass through it. It only turns solid once nobody is in its place. */
export function wantsSolid(kind: ObjectKind, state: Omit<ObjectState, 'solid'>): boolean {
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

export function startObject({ id, kind, x, y, z, hidden }: LevelObject): ObjectState {
  const state = {
    id,
    x,
    y,
    z,
    hidden: hidden ?? false,
    shownTicks: 0,
    lit: false,
    burnt: false,
    frozenTicks: 0,
    slidesTo: null,
    solid: false,
  };
  return { ...state, solid: wantsSolid(kind, state) };
}
