import type { TestHook } from '../app/test-hook.ts';
import { groundOf } from '../game/ground.ts';
import { along, forwards, yawTo, type Lane, type Point } from '../game/shapes.ts';
import type { NewEvent } from '../game/events.ts';
import { SPELLS, type Spell } from '../game/spells.ts';
import type {
  GameState,
  MonsterState,
  ObjectState,
  Player,
  PlayerAction,
  TrapState,
} from '../game/state.ts';
import { MONSTERS, startMonster } from '../game/monsters.ts';
import { TRAPS } from '../game/traps.ts';
import {
  HEAL_TICKS,
  ROLL_TICKS,
  SIGHT_REACH,
  SIGHT_TICKS,
  TICKS_PER_SECOND,
} from '../game/tuning.ts';
import { GREY_ROOM } from '../levels/grey-room.ts';

/**
 * Made-up moments of a fight and of everything that spells change, for `npm run shots`. They show
 * what the picture makes of a state and an event, whether or not the rules get there yet.
 */
export interface Moment {
  readonly name: string;
  /** Where the player stands and looks. */
  readonly at: Pick<Player, 'x' | 'y' | 'z' | 'yaw'>;
  readonly pitch?: number;
  /** What is so from the beginning on. */
  readonly given?: Change;
  /** One after another. The last is what is photographed. */
  readonly then: readonly Scene[];
}

export interface Change {
  readonly player?: Partial<Player>;
  readonly jaguar?: Partial<MonsterState>;
  readonly darts?: Partial<TrapState>;
  readonly objects?: Readonly<Record<string, Partial<ObjectState>>>;
  readonly hitStop?: number;
  readonly projectiles?: GameState['projectiles'];
  readonly pulse?: GameState['pulse'];
}

interface Scene {
  readonly events?: readonly NewEvent[];
  /** So many ticks go by after the events. */
  readonly ticks: number;
  /** The state after `tick` of them. */
  readonly state?: (tick: number) => Change;
}

const EYE = 1.4;
/** The place of the fight: open floor, with the sun from behind the jaguar. */
const FIGHT = { x: 1.5, y: 0, z: 1.5, yaw: 0 };
const FOE = { x: 3.2, y: 0, z: -2.8, yaw: Math.atan2(3.2 - FIGHT.x, -2.8 - FIGHT.z) };
const TO_FOE = FOE.yaw - Math.PI;
const LANE: Lane = { ...FOE, ...MONSTERS.jaguar.attacks.pounce.lane };
const BY_VINES = { x: -12.75, y: 0, z: 0.9, yaw: 0 };
const BY_PLATE = { x: -13, y: 0, z: 3.2, yaw: 0 };
const BY_POOL = { x: 9.2, y: 0, z: -11.4, yaw: -0.25 };
const BY_BLOCK = { x: -7.6, y: 0, z: -12, yaw: 0.05 };
const BY_STEP = { x: -2.2, y: 0, z: -13, yaw: -0.05 };
const BY_BRAZIER = { x: 3.9, y: 0, z: -7.8, yaw: 0 };
const BY_SHRINE = { x: -2.3, y: 0, z: 7.2, yaw: Math.PI - 0.5 };
/** With so little room behind that the camera comes close. */
const BY_WALL = { x: 4, y: 0, z: 11.2, yaw: 0 };
const NEAR_WALL = { x: 4.6, y: 0, z: 7.2, yaw: Math.PI + 0.13 };
const BY_PILLAR = { x: -4.3, y: 0, z: 2, yaw: -0.15 };

const action =
  (kind: PlayerAction['kind'], length: number, yaw = 0) =>
  (tick: number) => ({
    player: { doing: { kind, tick, length, yaw, spell: null } },
  });
const chest = ({ x, y, z }: Point): Point => ({ x, y: y + EYE, z });

type From = Point & { readonly yaw: number };
const casting = (spell: Spell, { yaw }: From, tick: number) =>
  ({
    doing: { kind: 'cast', tick, length: SPELLS[spell].ticks, yaw, spell },
    waits: { cast: SPELLS[spell].ticks - tick + 1, roll: 0, sight: 0, mana: 40 },
    waitLengths: { cast: SPELLS[spell].ticks, roll: 0, sight: 0, mana: 48 },
  }) as const;

/** The staff is raised for a spell, so many ticks long. */
const raise = (spell: Spell, from: From, ticks = SPELLS[spell].windup): Scene => ({
  events: [{ type: 'cast-started', spell }],
  ticks,
  state: (tick) => ({ player: casting(spell, from, tick) }),
});
/** The spell leaves the staff, so many ticks ago. */
const cast = (spell: Spell, from: From, ticks: number): Scene => ({
  events: [
    {
      type: 'spell-cast',
      spell,
      from: chest(from),
      to: along(chest(from), forwards(from.yaw), 10),
      cone: SPELLS[spell].cone,
    },
  ],
  ticks,
  state: (tick) => ({
    player: {
      ...casting(spell, from, SPELLS[spell].windup + tick),
      mana: 100 - SPELLS[spell].mana,
    },
    projectiles:
      spell === 'ember'
        ? [
            {
              id: 1,
              spell,
              ...along(chest(from), forwards(from.yaw), (tick * 28) / 60),
              velocity: along({ x: 0, y: 0, z: 0 }, forwards(from.yaw), 28),
              reach: 30,
              bend: 0,
            },
          ]
        : [],
  }),
});

const { lasts, attacks, dodge } = MONSTERS.jaguar;
const LASTS = {
  ...lasts,
  dodge: lasts.dodge ?? 1,
  windup: attacks.pounce.windup,
  strike: attacks.pounce.strike,
};
const jaguar = (phase: MonsterState['phase'], tick: number, more: Partial<MonsterState> = {}) => ({
  jaguar: { ...FOE, phase, tick, length: LASTS[phase] ?? 0, ...more },
});
/** Out of the picture. */
const away = { jaguar: { x: 5, z: 2 } };
const facing = { jaguar: { ...FOE, phase: 'approach' as const } };
const windUp = (ticks: number): Scene => ({
  events: [{ type: 'monster-phase', who: 'jaguar', phase: 'windup' }],
  ticks,
  state: (tick) => jaguar('windup', tick, { lane: LANE }),
});
const pounce = (tick: number) =>
  jaguar('strike', tick, {
    ...along(FOE, forwards(FOE.yaw), (LANE.length * tick) / LASTS.strike),
    lane: LANE,
    speed: 10,
  });
const hurt = (spell: Spell, damage: number): NewEvent => ({
  type: 'hit',
  who: 'jaguar',
  by: 'player',
  damage,
  at: { ...FOE, y: 1, z: FOE.z + 0.6 },
  spell,
});
const landed = (spell: Spell, on: string | null, at: Point, reacted: boolean): NewEvent => ({
  type: 'spell-landed',
  spell,
  on,
  at,
  reacted,
});
const reacted = (
  who: string,
  did: Extract<NewEvent, { type: 'reacted' }>['did'],
  at: Point,
): NewEvent => ({ type: 'reacted', who, did, at });

/** A roll towards the jaguar, so many ticks long. */
const roll = (ticks: number, more: (tick: number) => Change = () => ({})): Scene => ({
  events: [{ type: 'rolled', yaw: TO_FOE, backwards: false }],
  ticks,
  state: (tick) => ({
    ...more(tick),
    player: {
      ...along(FIGHT, forwards(TO_FOE), 4.5 * (tick / ROLL_TICKS)),
      yaw: TO_FOE,
      speed: 7.5,
      rollInvulnerable: tick >= 3 && tick <= 20,
      ...action('roll', ROLL_TICKS, TO_FOE)(tick).player,
    },
  }),
});

const PILLAR = { x: -2.55, y: 1.4, z: -2.4 };
const POOL = { x: 11, y: -0.15, z: -15.25 };
const BLOCK = { x: -8, y: 0.6, z: -16 };

/** A wind-up on uneven ground, where the red shape has to follow the floor. */
const uneven = (name: string, from: Point, to: Point): Moment => {
  const foe = { ...from, yaw: yawTo(from, to) };
  const lane = { ...foe, length: LANE.length, width: LANE.width };
  const ground = groundOf(GREY_ROOM.solids, lane);
  return {
    name,
    at: { ...to, yaw: yawTo(to, from) },
    pitch: -0.1,
    then: [
      { ticks: 18, state: (tick) => jaguar('windup', tick, { ...foe, lane: { ...lane, ground } }) },
    ],
  };
};

export const MOMENTS: readonly Moment[] = [
  uneven('windup-stairs-up', { x: 6.6, y: 0, z: 3.7 }, { x: 9.9, y: 1.2, z: 3.9 }),
  uneven('windup-stairs-down', { x: 10.4, y: 1.2, z: 3.75 }, { x: 7.2, y: 0, z: 3.6 }),
  uneven('windup-ramp', { x: 10.4, y: 1.2, z: -0.3 }, { x: 7.3, y: 0.22, z: -0.2 }),
  uneven('windup-edge', { x: 13.2, y: 1.2, z: 8.6 }, { x: 10.7, y: 1.2, z: 8.6 }),
  { name: 'raise-ember', at: FIGHT, given: facing, then: [raise('ember', FIGHT, 18)] },
  {
    name: 'raise-force',
    at: FIGHT,
    given: { ...facing, player: { spell: 'force' } },
    then: [raise('force', FIGHT, 24)],
  },
  {
    name: 'raise-frost',
    at: FIGHT,
    given: { ...facing, player: { spell: 'frost' } },
    then: [raise('frost', FIGHT, 28)],
  },
  {
    name: 'cast-ember',
    at: FIGHT,
    given: facing,
    then: [raise('ember', FIGHT), cast('ember', FIGHT, 5)],
  },
  {
    name: 'cast-ember-flight',
    at: FIGHT,
    given: facing,
    then: [raise('ember', FIGHT), cast('ember', FIGHT, 9)],
  },
  {
    name: 'landed-ember',
    at: BY_PILLAR,
    then: [{ events: [landed('ember', null, PILLAR, false)], ticks: 6 }],
  },
  {
    name: 'landed-scorch',
    at: BY_PILLAR,
    then: [{ events: [landed('ember', null, PILLAR, false)], ticks: 90 }],
  },
  {
    name: 'fizzle',
    at: { ...BY_BRAZIER, z: -9 },
    given: { player: { spell: 'frost', previousSpell: 'ember' } },
    then: [
      { events: [landed('frost', 'brazier-floor', { x: 5, y: 0.9, z: -11.6 }, false)], ticks: 8 },
    ],
  },
  {
    name: 'cast-force',
    at: FIGHT,
    given: { ...facing, player: { spell: 'force' } },
    then: [raise('force', FIGHT), cast('force', FIGHT, 8)],
  },
  {
    name: 'cast-frost',
    at: FIGHT,
    given: { ...facing, player: { spell: 'frost' } },
    then: [raise('frost', FIGHT), cast('frost', FIGHT, 10)],
  },
  {
    name: 'cast-sight',
    at: FIGHT,
    given: facing,
    then: [
      {
        events: [{ type: 'sight-pulse', at: FIGHT, reach: SIGHT_REACH }],
        ticks: 14,
        state: (tick) => ({
          ...action('sight', SIGHT_TICKS)(tick),
          pulse: { x: FIGHT.x, y: 0, z: FIGHT.z, tick, length: SIGHT_TICKS, reach: SIGHT_REACH },
        }),
      },
    ],
  },
  { name: 'windup-early', at: FIGHT, given: facing, then: [windUp(8)] },
  { name: 'windup-late', at: FIGHT, given: facing, then: [windUp(LASTS.windup - 2)] },
  {
    name: 'pounce',
    at: { ...FIGHT, x: 3 },
    given: facing,
    then: [
      windUp(LASTS.windup),
      {
        events: [{ type: 'monster-phase', who: 'jaguar', phase: 'strike' }],
        ticks: 9,
        state: pounce,
      },
    ],
  },
  {
    name: 'dodge',
    at: FIGHT,
    given: facing,
    then: [
      raise('ember', FIGHT),
      cast('ember', FIGHT, 5),
      {
        events: [{ type: 'monster-phase', who: 'jaguar', phase: 'dodge' }],
        ticks: 11,
        state: (tick) =>
          jaguar('dodge', tick, {
            ...along(FOE, forwards(FOE.yaw + Math.PI / 2), (dodge.metres * tick) / LASTS.dodge),
            dodgeYaw: FOE.yaw + Math.PI / 2,
          }),
      },
    ],
  },
  { name: 'roll-outline', at: FIGHT, given: facing, then: [roll(11)] },
  {
    name: 'roll-dodge',
    at: FIGHT,
    given: facing,
    then: [
      roll(12, (tick) => pounce(tick + 4)),
      {
        events: [{ type: 'roll-dodged', by: 'jaguar' }],
        ticks: 5,
        state: (tick) => {
          const { state } = roll(0, (now) => pounce(now + 4));
          return state?.(tick + 12) ?? {};
        },
      },
    ],
  },
  {
    name: 'player-hit',
    at: FIGHT,
    given: pounce(20),
    then: [
      {
        events: [
          { type: 'hit', who: 'player', by: 'jaguar', damage: 1, at: chest(FIGHT), spell: null },
        ],
        ticks: 2,
        state: () => ({ player: { health: 4, hitInvulnerableTicks: 48 } }),
      },
    ],
  },
  {
    name: 'player-blinks',
    at: FIGHT,
    given: facing,
    then: [{ ticks: 1, state: () => ({ player: { health: 4, hitInvulnerableTicks: 28 } }) }],
  },
  {
    name: 'monster-hit',
    at: FIGHT,
    given: facing,
    then: [
      {
        events: [landed('ember', 'jaguar', { ...FOE, y: 1 }, true), hurt('ember', 10)],
        ticks: 3,
        state: () => ({ jaguar: { ...facing.jaguar, health: 30 } }),
      },
    ],
  },
  {
    name: 'monster-bar',
    at: FIGHT,
    given: facing,
    then: [
      {
        events: [hurt('ember', 10)],
        ticks: 40,
        state: () => ({ jaguar: { ...facing.jaguar, health: 20 } }),
      },
    ],
  },
  {
    name: 'monster-staggers',
    at: FIGHT,
    given: { ...facing, player: { spell: 'force' } },
    then: [
      {
        events: [hurt('force', 5), { type: 'monster-phase', who: 'jaguar', phase: 'stagger' }],
        ticks: 12,
        state: (tick) => jaguar('stagger', tick, { health: 25 }),
      },
    ],
  },
  {
    name: 'monster-slowed',
    at: FIGHT,
    given: { player: { spell: 'frost' }, jaguar: { ...facing.jaguar, slowTicks: 200, speed: 2.7 } },
    then: [{ ticks: 10 }],
  },
  {
    name: 'monster-dies',
    at: FIGHT,
    given: facing,
    then: [
      {
        events: [hurt('ember', 10), { type: 'monster-phase', who: 'jaguar', phase: 'dead' }],
        ticks: 24,
        state: (tick) => jaguar('dead', tick, { health: 0 }),
      },
    ],
  },
  {
    name: 'monster-crumbles',
    at: FIGHT,
    given: facing,
    then: [{ ticks: 90, state: (tick) => jaguar('dead', tick, { health: 0 }) }],
  },
  {
    name: 'back-to-wall',
    at: BY_WALL,
    then: [
      {
        ticks: 20,
        state: (tick) => jaguar('windup', tick, { ...NEAR_WALL, lane: { ...LANE, ...NEAR_WALL } }),
      },
    ],
  },
  {
    name: 'darts-warning',
    at: BY_PLATE,
    then: [
      {
        events: [{ type: 'trap-phase', who: 'darts', phase: 'warning' }],
        ticks: 14,
        state: (tick) => ({
          darts: { phase: 'warning', tick, length: TRAPS.darts.lasts.warning ?? 0 },
        }),
      },
    ],
  },
  {
    name: 'darts-strike',
    at: BY_PLATE,
    given: { darts: { phase: 'strike', tick: 1, length: 9 } },
    then: [{ events: [{ type: 'trap-phase', who: 'darts', phase: 'strike' }], ticks: 3 }],
  },
  {
    name: 'darts-frozen',
    at: BY_PLATE,
    given: { player: { spell: 'frost' }, darts: { frozenTicks: 300 } },
    then: [{ ticks: 2 }],
  },
  {
    name: 'drinking',
    at: { ...FIGHT, yaw: 0 },
    given: { player: { health: 2 } },
    then: [{ events: [{ type: 'heal-started' }], ticks: 56, state: action('heal', HEAL_TICKS) }],
  },
  {
    name: 'healed',
    at: FIGHT,
    given: { player: { health: 4, healCharges: 1 } },
    then: [{ events: [{ type: 'healed' }], ticks: 9 }],
  },
  {
    name: 'dying',
    at: FIGHT,
    given: { ...facing, player: { health: 0 } },
    then: [{ events: [{ type: 'died' }], ticks: 52, state: action('die', 90) }],
  },
  {
    name: 'returns',
    at: { x: -3, y: 0, z: 7.3, yaw: 0 },
    then: [{ events: [{ type: 'returned', to: 'shrine' }], ticks: 18 }],
  },
  {
    name: 'rests',
    at: BY_SHRINE,
    then: [{ events: [{ type: 'rested', shrine: 'shrine' }], ticks: 14 }],
  },
  { name: 'reticle-ember', at: { ...BY_BRAZIER, x: 4.4 }, pitch: -0.1, then: [{ ticks: 1 }] },
  {
    name: 'brazier-lit',
    at: BY_BRAZIER,
    given: { objects: { 'brazier-floor': { lit: true } } },
    then: [{ ticks: 60 }],
  },
  {
    name: 'vines-burn',
    at: BY_VINES,
    then: [
      {
        events: [reacted('vines', 'burn-away', { x: -12.75, y: 1.4, z: -3.7 })],
        ticks: 27,
        state: () => ({ objects: { vines: { burnt: true } } }),
      },
    ],
  },
  {
    name: 'pool-frozen',
    at: BY_POOL,
    pitch: -0.25,
    given: { player: { spell: 'frost' } },
    then: [
      {
        events: [reacted('pool', 'freeze', POOL)],
        ticks: 30,
        state: (tick) => ({ objects: { pool: { frozenTicks: 720 - tick, solid: true } } }),
      },
    ],
  },
  {
    name: 'pool-cracks',
    at: BY_POOL,
    pitch: -0.25,
    given: { player: { spell: 'frost' }, objects: { pool: { frozenTicks: 40, solid: true } } },
    then: [{ ticks: 30 }],
  },
  {
    name: 'block-slides',
    at: BY_BLOCK,
    pitch: -0.15,
    given: { player: { spell: 'force' } },
    then: [
      {
        events: [landed('force', 'block', BLOCK, true), reacted('block', 'slide', BLOCK)],
        ticks: 11,
        state: () => ({ objects: { block: { x: -9 } } }),
      },
    ],
  },
  {
    name: 'step-revealed',
    at: BY_STEP,
    pitch: -0.2,
    given: away,
    then: [
      {
        events: [reacted('hidden-step', 'show', { x: -1, y: 0, z: -16.6 })],
        ticks: 10,
        state: () => ({
          objects: { 'hidden-step': { hidden: false, shownTicks: 290, solid: true } },
        }),
      },
    ],
  },
  {
    name: 'step-solid',
    at: BY_STEP,
    pitch: -0.2,
    given: { ...away, objects: { 'hidden-step': { hidden: false, shownTicks: 200, solid: true } } },
    then: [{ ticks: 40 }],
  },
];

/** One call of the hook's `show`. */
export type Frame = Parameters<TestHook['show']>;

/** Ticks between two pictures on the way to the last one. */
const EVERY = 2;

/** The pictures of a moment, from the state in which the game begins. */
export function framesOf(moment: Moment, start: GameState): Frame[] {
  const merge = (state: GameState, change: Change = {}, tick = state.tick): GameState => ({
    ...state,
    tick,
    hitStop: change.hitStop ?? 0,
    player: { ...state.player, ...change.player },
    projectiles: change.projectiles ?? [],
    pulse: change.pulse ?? null,
    monsters: state.monsters.map((monster) => ({ ...monster, ...change.jaguar })),
    traps: state.traps.map((trap) => ({ ...trap, ...change.darts })),
    objects: state.objects.map((object) => ({ ...object, ...change.objects?.[object.id] })),
  });
  const { at, given, then } = moment;
  const placed = { ...at, feetY: at.y };
  const rested = merge(
    { ...start, monsters: GREY_ROOM.monsters.map(startMonster) },
    { player: placed },
  );
  const begin = merge(rested, given);
  const frames: Frame[] = [[begin, [], 0]];
  let tick = begin.tick;
  for (const { events = [], ticks, state } of then) {
    for (let done = 1; ; done = Math.min(ticks, done + EVERY)) {
      const now = tick + done;
      const passed = now - (frames.at(-1)?.[0].tick ?? now);
      frames.push([
        merge(begin, state?.(done), now),
        done === 1 ? events.map((event) => ({ ...event, tick: now })) : [],
        passed / TICKS_PER_SECOND,
      ]);
      if (done === ticks) break;
    }
    tick += ticks;
  }
  return frames;
}
