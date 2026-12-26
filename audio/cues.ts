import type { GameEvent } from '../game/events.ts';
import type { Level } from '../game/level.ts';
import type { Reaction } from '../game/reactions.ts';
import type { Point } from '../game/shapes.ts';
import type { GameState, MonsterPhase } from '../game/state.ts';
import type { SoundName } from './sounds.ts';

/** One sound that has to be played now. */
export interface Cue {
  readonly sound: SoundName;
  /** Where it comes from, or null for the player's own, which are always near. */
  readonly at: Point | null;
  /** dB louder or softer than the sound is by itself. */
  readonly louder?: number;
  /** How much higher it is played: 1 is as it was made. */
  readonly higher?: number;
  /** Who does what is heard, if it can be slowed down or broken off: a monster, or `player`. */
  readonly of?: string;
}

const CAST = { ember: 'cast-ember', force: 'cast-force', frost: 'cast-frost' } as const;
/** Light gathers for longer the lower it sounds: about as long as the staff is raised for a spell. */
const GATHERING = { ember: 1, force: 0.8, frost: 0.62 } as const;
const PHASE: Readonly<Partial<Record<MonsterPhase, SoundName>>> = {
  notice: 'notice',
  windup: 'windup-jaguar',
  strike: 'pounce',
  stagger: 'stagger',
  dead: 'monster-death',
};
/** What hurts, staggers or pushes is heard by its hit or its phase already. */
const REACTION: Readonly<Partial<Record<Reaction['do'], SoundName>>> = {
  light: 'ignite',
  'burn-away': 'burn',
  slide: 'grind',
  freeze: 'freeze',
  show: 'reveal',
  slow: 'slowed',
};
const WORN_OFF = { freeze: 'thaw', show: 'hide', slow: null } as const;

/** Metres per second downwards from which landing is heard. A step down is not a fall. */
const FALL = 2.5;
/** Metres per second at which steps sound as they were made. */
const RUNNING = 5;

/** What is heard of a tick, from what happened in it. Every event that can be seen has its own. */
export function cuesOf(
  events: readonly GameEvent[],
  previous: GameState,
  current: GameState,
  level: Level,
): readonly Cue[] {
  const cues = events.flatMap((event, i) => {
    const cue = cueOf(event, previous, current, level);
    // Whoever begins something and breaks it off in the same tick is not heard doing it.
    const isOver = cue?.of !== undefined && brokenOff(events.slice(i + 1)).includes(cue.of);
    return cue && !isOver ? [cue] : [];
  });
  const [before, now] = [previous.player, current.player];
  for (const monster of current.monsters) {
    // A rush is announced. Whoever has just noticed somebody or is woken by a hit growls anyway.
    const was = previous.monsters.find(({ id }) => id === monster.id);
    const growled = was?.phase === 'idle' || was?.phase === 'notice';
    if (monster.rushes && was?.rushes === false && !growled)
      cues.push({ sound: 'notice', at: monster });
  }
  if (!before.onGround && now.onGround && before.fallSpeed > FALL) {
    cues.push({ sound: 'touch-down', at: null });
  }
  return cues;
}

/** Whose sound ends with what they were doing: see `Cue.of`. */
export function brokenOff(events: readonly GameEvent[]): readonly string[] {
  return events.flatMap((event) => {
    if (OWN_ENDS.includes(event.type)) return ['player'];
    const ends = event.type === 'monster-phase' && ENDS.includes(event.phase);
    return ends ? [event.who] : [];
  });
}
const OWN_ENDS: readonly GameEvent['type'][] = ['heal-interrupted', 'cast-broken-off', 'died'];
const ENDS: readonly MonsterPhase[] = ['stagger', 'dead'];

/** How fast someone's time goes. A warning lasts longer while Frost slows the monster. */
export const paceOf = ({ monsters }: GameState, who: string): number =>
  monsters.find(({ id }) => id === who)?.pace ?? 1;

function cueOf(
  event: GameEvent,
  previous: GameState,
  { monsters }: GameState,
  level: Level,
): Cue | null {
  const own = (sound: SoundName): Cue => ({ sound, at: null });
  switch (event.type) {
    case 'spell-chosen':
      return own('choose');
    case 'cast-started':
      return { ...own('gather'), higher: GATHERING[event.spell], of: 'player' };
    case 'cast-broken-off':
      // Its gathering stops, and the roll that broke it off is heard.
      return null;
    case 'spell-cast':
      return own(CAST[event.spell]);
    case 'spell-refused':
      return own('refused');
    case 'spell-landed': {
      const { on, reacted, at } = event;
      // What it did is heard by itself. Null is stone or something hidden: both sound the same.
      if (on === null) return { sound: 'land', at };
      return reacted ? null : { sound: 'fizzle', at };
    }
    case 'sight-pulse':
      return own('sight');
    case 'rolled':
      return own('roll');
    case 'roll-dodged':
      return own('dodge');
    case 'hit':
      return event.who === 'player' ? own('hit-taken') : { sound: 'hit-given', at: event.at };
    case 'heal-started':
      return { ...own('drink'), of: 'player' };
    case 'healed':
      return own('healed');
    case 'heal-interrupted':
      return own('spilled');
    case 'fell':
      return own('fell');
    case 'died':
      return own('death');
    case 'returned':
      return event.to === 'shrine' ? own('return') : null;
    case 'rested': {
      const shrine = level.shrines.find(({ id }) => id === event.shrine);
      return { sound: 'shrine', at: shrine ?? null };
    }
    case 'reacted': {
      const sound = REACTION[event.did];
      return sound ? { sound, at: event.at } : null;
    }
    case 'wore-off': {
      const sound = WORN_OFF[event.did];
      return sound ? { sound, at: event.at } : null;
    }
    case 'monster-phase': {
      const before = previous.monsters.find(({ id }) => id === event.who)?.phase;
      const monster = monsters.find(({ id }) => id === event.who);
      // One that is hit from afar comes at once, but not without a growl.
      const growls = event.phase === 'approach' && before === 'idle';
      const sound = growls ? 'notice' : PHASE[event.phase];
      // Like a roll of the player, but of something heavier.
      if (event.phase === 'dodge' && monster) return { sound: 'roll', at: monster, higher: 0.7 };
      if (!sound || !monster) return null;
      return event.phase === 'windup'
        ? { sound, at: monster, of: event.who }
        : { sound, at: monster };
    }
    case 'trap-phase': {
      const trap = level.traps.find(({ id }) => id === event.who);
      if (!trap || (event.phase !== 'warning' && event.phase !== 'strike')) return null;
      return { sound: event.phase === 'warning' ? 'warn-darts' : 'darts', at: trap };
    }
  }
}

/** A foot that takes over the weight: softer and lower when walking, harder when sprinting. */
export function stepCue(speed: number): Cue {
  const share = Math.max(0.3, speed / RUNNING);
  return {
    sound: 'step',
    at: null,
    louder: 14 * Math.log10(share),
    higher: 0.85 + 0.15 * share,
  };
}
