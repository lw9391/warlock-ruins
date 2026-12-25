import type { Point } from './shapes.ts';
import type { Spell } from './spells.ts';

/** What a spell applies to whatever it touches. */
export type Element = 'burn' | 'reveal' | 'push' | 'freeze';

/** One spell touching one thing. */
export interface Touch {
  readonly element: Element;
  /** Only means something to a thing that reacts with `hurt`. */
  readonly damage: number;
  /** The way the spell went over the ground. */
  readonly yaw: number;
  readonly at: Point;
  /** For the event. No rule may look at it. */
  readonly spell: Spell | null;
}

/**
 * What a thing does when an element touches it. Everything lists its reactions as rows of data, and
 * the rules know these rows only: never a spell and an object together. A thing may have several
 * rows for one element. Each of the three kinds of things knows its own ways to react, and a row
 * that would do nothing does not pass the type check.
 */
export type Reaction = ObjectReaction | MonsterReaction | TrapReaction;

interface On {
  readonly on: Element;
}

export type ObjectReaction = On &
  (
    | { readonly do: 'light' }
    /** Burns up and is gone. */
    | { readonly do: 'burn-away' }
    /** One cell along its groove, away from the spell. */
    | { readonly do: 'slide' }
    | { readonly do: 'freeze'; readonly ticks: number }
    /** A hidden thing can be seen, touched and aimed at for a while. */
    | { readonly do: 'show'; readonly ticks: number }
  );

/** `hurt` is by the damage of the spell. */
export type MonsterReaction = On &
  (
    | { readonly do: 'hurt' }
    /** Whatever it was doing is broken off. */
    | { readonly do: 'stagger' }
    /** Pushed away from the spell, this many metres. */
    | { readonly do: 'shove'; readonly metres: number }
    /** Everything it does goes on this many times as fast. */
    | { readonly do: 'slow'; readonly ticks: number; readonly factor: number }
  );

/** It does nothing while it is frozen. */
export type TrapReaction = On & { readonly do: 'freeze'; readonly ticks: number };
