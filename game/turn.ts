import type { NewEvent } from './events.ts';
import type { Level } from './level.ts';
import type { Physics } from './physics.ts';
import type { MonsterKind } from './state.ts';
import type { Walker } from './walker.ts';

/** What every rule needs while one tick is played. */
export interface Turn {
  readonly tick: number;
  readonly level: Level;
  /** Shows the world as it was before the tick. */
  readonly physics: Physics;
  readonly walkers: Readonly<Record<'player' | MonsterKind, Walker>>;
  readonly tell: (event: NewEvent) => void;
}
