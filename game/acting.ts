import { cast, pulse, windsUp } from './casting.ts';
import { breakOffDrink } from './hurt.ts';
import type { Action, Intent } from './intent.ts';
import { waitFor, wishedWay } from './player.ts';
import { SPELLS, type Spell } from './spells.ts';
import type { GameState, Player, Timed } from './state.ts';
import {
  HEAL_AMOUNT,
  HEAL_SIP_TICK,
  HEAL_TICKS,
  MANA_PER_SECOND,
  PATIENCE_TICKS,
  ROLL_SAFE,
  ROLL_TICKS,
  ROLL_WAIT_TICKS,
  SIGHT_CANCEL_TICK,
  TICKS_PER_SECOND,
} from './tuning.ts';
import type { Turn } from './turn.ts';

const SPELL_OF: Partial<Record<Action, Spell>> = {
  'spell-1': 'ember',
  'spell-2': 'force',
  'spell-3': 'frost',
};

/** Whether this is the last tick that has it. */
export const isLast = ({ tick, length }: Timed): boolean => tick >= length;

/** Time passes for the player: waits get shorter, and what is being done goes on or is over. */
export function goOn(turn: Turn, before: Player): Player {
  const { doing, waits } = before;
  const player: Player = {
    ...before,
    waits: {
      cast: countDown(waits.cast),
      roll: countDown(waits.roll),
      sight: countDown(waits.sight),
      mana: countDown(waits.mana),
    },
    mana: waits.mana > 1 ? before.mana : Math.min(before.maxMana, refilled(before.mana)),
    hitInvulnerableTicks: countDown(before.hitInvulnerableTicks),
  };
  if (!doing) return player;
  if (isLast(doing)) return { ...player, doing: null };
  const next = { ...doing, tick: doing.tick + 1 };
  const goes = withRoll({ ...player, doing: next });
  return next.kind === 'heal' && next.tick === HEAL_SIP_TICK ? healed(turn, goes) : goes;
}

const countDown = (ticks: number): number => Math.max(0, ticks - 1);

/** In whole parts of a tick's worth, or 25 would sometimes be a hair less than it costs. */
const refilled = (mana: number): number =>
  Math.round((mana + MANA_PER_SECOND / TICKS_PER_SECOND) * TICKS_PER_SECOND) / TICKS_PER_SECOND;

function healed(turn: Turn, player: Player): Player {
  turn.tell({ type: 'healed' });
  return {
    ...player,
    health: Math.min(player.maxHealth, player.health + HEAL_AMOUNT),
    healCharges: player.healCharges - 1,
  };
}

/** Works out whether attacks pass through in this tick. */
function withRoll(player: Player): Player {
  const { doing } = player;
  const rollInvulnerable =
    doing?.kind === 'roll' && doing.tick >= ROLL_SAFE.first && doing.tick <= ROLL_SAFE.last;
  return { ...player, rollInvulnerable };
}

/** One press, except `use`. */
export function press(turn: Turn, state: GameState, action: Action, intent: Intent): GameState {
  const { player } = state;
  if (player.doing?.kind === 'die') return state;
  const spell = action === 'spell-previous' ? player.previousSpell : SPELL_OF[action];
  if (spell !== undefined) {
    if (spell === player.spell) return state;
    turn.tell({ type: 'spell-chosen', spell });
    return { ...state, player: { ...player, spell, previousSpell: player.spell } };
  }
  if (action !== 'cast' && action !== 'sight' && action !== 'roll' && action !== 'heal') {
    return state;
  }

  const later = putOff(turn, state, action);
  if (later) return later;
  switch (action) {
    case 'cast':
      return cast(turn, state, intent);
    case 'sight':
      return pulse(turn, state, intent);
    case 'roll':
      return { ...state, player: roll(turn, player, intent) };
    case 'heal':
      return { ...state, player: drink(turn, player) };
  }
}

type Doing = 'cast' | 'sight' | 'roll' | 'heal' | 'use';

/** A press that cannot be used yet is kept for a moment, or forgotten. Null when it can be used. */
export function putOff(turn: Turn, state: GameState, action: Doing): GameState | null {
  const wait = ticksUntil(action, state.player);
  if (wait === 0) return null;
  if (wait <= PATIENCE_TICKS && !state.waiting.includes(action)) {
    return { ...state, waiting: [...state.waiting, action] };
  }
  // The wait for a cast is too short to be told about.
  if (wait > PATIENCE_TICKS && action === 'sight') {
    turn.tell({ type: 'spell-refused', why: 'waiting' });
  }
  return state;
}

/** How long until this may begin, as far as anyone can tell now. */
function ticksUntil(action: Doing, player: Player): number {
  const { doing, waits } = player;
  const rested = action === 'heal' || action === 'use' ? 0 : waits[action];
  if (!doing) return rested;
  const left = doing.length - doing.tick + 1;
  switch (doing.kind) {
    case 'die':
      return Infinity;
    // A roll gets out of a cast at any time. All else can only break off its end.
    case 'cast':
      if (action === 'roll') return rested;
      return Math.max(rested, (doing.spell ? SPELLS[doing.spell].cancelTick : 0) - doing.tick);
    case 'sight':
      return Math.max(rested, SIGHT_CANCEL_TICK - doing.tick);
    // Only a roll breaks off a drink.
    case 'heal':
      return action === 'roll' ? rested : left;
    case 'roll':
    case 'return':
      return Math.max(rested, left);
  }
}

/** Nothing has been cast yet, so nothing has to be waited for. */
export function breakOffCast(turn: Turn, player: Player): Player {
  if (!windsUp(player.doing)) return player;
  turn.tell({ type: 'cast-broken-off' });
  return { ...player, doing: null, ...waitFor(player, { cast: 0 }) };
}

/** The way the player wants to go, or backwards when standing still. */
function roll(turn: Turn, from: Player, intent: Intent): Player {
  if (!from.onGround) return from;
  const player = breakOffDrink(turn, breakOffCast(turn, from));
  const way = wishedWay(intent);
  const yaw = way ?? player.yaw + Math.PI;
  turn.tell({ type: 'rolled', yaw, backwards: way === null });
  return withRoll({
    ...player,
    yaw: way ?? player.yaw,
    doing: { kind: 'roll', tick: 1, length: ROLL_TICKS, yaw, spell: null },
    ...waitFor(player, { roll: ROLL_TICKS + ROLL_WAIT_TICKS }),
  });
}

function drink(turn: Turn, player: Player): Player {
  if (player.healCharges === 0 || player.health === player.maxHealth) return player;
  turn.tell({ type: 'heal-started' });
  return {
    ...player,
    doing: { kind: 'heal', tick: 1, length: HEAL_TICKS, yaw: player.yaw, spell: null },
  };
}
