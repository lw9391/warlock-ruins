import type { MonsterSpawn } from './level.ts';
import type { Reaction } from './reactions.ts';
import type { MonsterKind, MonsterPhase, MonsterState } from './state.ts';

interface MonsterRow {
  readonly health: number;
  /** Metres per second while it approaches. */
  readonly speed: number;
  readonly damage: number;
  /** The upright cylinder that spells and the reticle find. */
  readonly radius: number;
  readonly height: number;
  /** Ticks. The phases that are not here last until something happens. */
  readonly lasts: Readonly<Partial<Record<MonsterPhase, number>>>;
  /** The strip that the attack covers. The wind-up shows it, and the strike runs along it. */
  readonly lane: { readonly length: number; readonly width: number };
  readonly reactions: readonly Reaction[];
}

/** DESIGN, section 6. All are starting values, to be tuned by playing. */
export const MONSTERS: Readonly<Record<MonsterKind, MonsterRow>> = {
  jaguar: {
    health: 40,
    speed: 5.5,
    damage: 1,
    radius: 0.5,
    height: 1.2,
    lasts: { notice: 36, windup: 30, strike: 27, recover: 42, stagger: 48, dead: 60 },
    lane: { length: 5, width: 1.2 },
    reactions: [
      { on: 'burn', do: 'hurt' },
      { on: 'push', do: 'hurt' },
      { on: 'push', do: 'stagger', metres: 2 },
      { on: 'freeze', do: 'slow', ticks: 240, factor: 0.5 },
    ],
  },
};

export function startMonster({ id, kind, x, y, z, yaw }: MonsterSpawn): MonsterState {
  const { health } = MONSTERS[kind];
  return {
    id,
    kind,
    x,
    y,
    z,
    yaw,
    speed: 0,
    phase: 'idle',
    tick: 1,
    length: MONSTERS[kind].lasts.idle ?? 0,
    lane: null,
    health,
    maxHealth: health,
    slowTicks: 0,
    pace: 1,
    pushed: null,
  };
}
