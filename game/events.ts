import type { Reaction } from './reactions.ts';
import type { Point } from './shapes.ts';
import type { Spell } from './spells.ts';
import type { MonsterPhase, TrapPhase } from './state.ts';

/** Who takes part: an `id` from the level, or `player`. */
export type Who = string;

/**
 * What happened in one tick, for effects, sounds and the HUD. An event tells what cannot be seen by
 * comparing two states, or what something has to answer in the very tick it happens.
 */
export type GameEvent = { readonly tick: number } & (
  | { readonly type: 'spell-chosen'; readonly spell: Spell }
  /** The staff is raised. The spell follows as `spell-cast`, unless the cast is broken off. */
  | { readonly type: 'cast-started'; readonly spell: Spell }
  | { readonly type: 'cast-broken-off' }
  | {
      readonly type: 'spell-cast';
      readonly spell: Spell;
      readonly from: Point;
      /** What was under the reticle. */
      readonly to: Point;
      /** Metres and radians that it covers, or null for a spell that flies. */
      readonly cone: { readonly reach: number; readonly angle: number } | null;
    }
  | { readonly type: 'spell-refused'; readonly why: 'mana' | 'waiting' }
  /**
   * A spell touched something. `on` without `reacted` is the wrong spell, which fizzles. Null is
   * plain stone or something hidden, which must not be told apart.
   */
  | {
      readonly type: 'spell-landed';
      readonly spell: Spell;
      readonly at: Point;
      readonly on: Who | null;
      readonly reacted: boolean;
    }
  | { readonly type: 'sight-pulse'; readonly at: Point; readonly reach: number }
  /** `yaw` is the way it goes. Backwards, the body keeps facing the other way. */
  | { readonly type: 'rolled'; readonly yaw: number; readonly backwards: boolean }
  /** An attack passed through the player because of a roll. Once for each attack, which is over. */
  | { readonly type: 'roll-dodged'; readonly by: Who }
  /** Lost health to a spell, an attack or a trap. How long the world stops is in the state. */
  | {
      readonly type: 'hit';
      readonly who: Who;
      readonly by: Who;
      readonly damage: number;
      readonly at: Point;
      /** The spell that did it, for the colour of the sparks. */
      readonly spell: Spell | null;
    }
  | { readonly type: 'heal-started' }
  | { readonly type: 'healed' }
  /** Before the sip. After it nothing is lost any more. */
  | { readonly type: 'heal-interrupted' }
  /** Into a pit or deep water, at the place where it was noticed. */
  | { readonly type: 'fell'; readonly at: Point; readonly damage: number }
  | { readonly type: 'died' }
  /** Stands somewhere else at once: on safe ground after a fall, or at the shrine after dying. */
  | { readonly type: 'returned'; readonly to: 'safe ground' | 'shrine' }
  | { readonly type: 'rested'; readonly shrine: Who }
  /** A thing or a monster did one of its reactions. */
  | {
      readonly type: 'reacted';
      readonly who: Who;
      readonly did: Reaction['do'];
      readonly at: Point;
    }
  /** What lasted a while is over: it thawed, hid again or is no longer slow. */
  | {
      readonly type: 'wore-off';
      readonly who: Who;
      readonly did: 'freeze' | 'show' | 'slow';
      readonly at: Point;
    }
  /** Began a phase. `windup` and `warning` are the moment for the warning sounds. */
  | { readonly type: 'monster-phase'; readonly who: Who; readonly phase: MonsterPhase }
  | { readonly type: 'trap-phase'; readonly who: Who; readonly phase: TrapPhase }
);

/** An event as the rules write it down, before it is given its tick. */
export type NewEvent = GameEvent extends infer E
  ? E extends GameEvent
    ? Omit<E, 'tick'>
    : never
  : never;
