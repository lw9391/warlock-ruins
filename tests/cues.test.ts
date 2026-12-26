import { describe, expect, it } from 'vitest';
import type { NewEvent } from '../game/events.ts';
import type { GameState, MonsterPhase, Player } from '../game/state.ts';
import { GREY_ROOM } from '../levels/grey-room.ts';
import { brokenOff, cuesOf, paceOf, stepCue } from '../audio/cues.ts';
import { SOUND_NAMES } from '../audio/sounds.ts';

const AT = { x: 1, y: 2, z: 3 };
const JAGUAR = { id: 'jaguar', x: 4, y: 0, z: 5 };
const state = (player: Partial<Player> = {}): GameState =>
  ({
    player: { onGround: true, fallSpeed: 0, ...player },
    monsters: [JAGUAR],
  }) as unknown as GameState;

const heard = (...events: NewEvent[]) =>
  cuesOf(
    events.map((event) => ({ ...event, tick: 1 })),
    state(),
    state(),
    GREY_ROOM,
  );
const names = (...events: NewEvent[]) => heard(...events).map(({ sound }) => sound);

const landed = (on: string | null, reacted: boolean): NewEvent => ({
  ...{ type: 'spell-landed', spell: 'ember', at: AT, on, reacted },
});
const hit = (who: string): NewEvent => ({
  ...{ type: 'hit', who, by: 'x', damage: 1, at: AT, spell: null },
});
const phase = (now: MonsterPhase): NewEvent => ({
  type: 'monster-phase',
  who: 'jaguar',
  phase: now,
});
const reacted = (did: Extract<NewEvent, { type: 'reacted' }>['did']): NewEvent => ({
  ...{ type: 'reacted', who: 'x', did, at: AT },
});
const cone = { reach: 6, angle: 1 };
const cast = { type: 'spell-cast', from: AT, to: AT, cone } as const;

/** Everything that the player has to tell apart by ear, and the sound for it. */
const TOLD_APART: readonly (readonly [sound: string, event: NewEvent])[] = [
  ['gather', { type: 'cast-started', spell: 'force' }],
  ['cast-ember', { ...cast, spell: 'ember' }],
  ['cast-force', { ...cast, spell: 'force' }],
  ['cast-frost', { ...cast, spell: 'frost' }],
  ['sight', { type: 'sight-pulse', at: AT, reach: 14 }],
  ['land', landed(null, false)],
  ['fizzle', landed('pool', false)],
  ['refused', { type: 'spell-refused', why: 'mana' }],
  ['choose', { type: 'spell-chosen', spell: 'frost' }],
  ['hit-taken', hit('player')],
  ['hit-given', hit('jaguar')],
  ['dodge', { type: 'roll-dodged', by: 'jaguar' }],
  ['roll', { type: 'rolled', yaw: 0, backwards: false }],
  ['drink', { type: 'heal-started' }],
  ['healed', { type: 'healed' }],
  ['spilled', { type: 'heal-interrupted' }],
  ['fell', { type: 'fell', at: AT, damage: 1 }],
  ['death', { type: 'died' }],
  ['return', { type: 'returned', to: 'shrine' }],
  ['shrine', { type: 'rested', shrine: 'shrine' }],
  ['ignite', reacted('light')],
  ['burn', reacted('burn-away')],
  ['grind', reacted('slide')],
  ['freeze', reacted('freeze')],
  ['reveal', reacted('show')],
  ['slowed', reacted('slow')],
  ['thaw', { type: 'wore-off', who: 'pool', did: 'freeze', at: AT }],
  ['hide', { type: 'wore-off', who: 'hidden-step', did: 'show', at: AT }],
  ['notice', phase('notice')],
  ['windup-jaguar', phase('windup')],
  ['pounce', phase('strike')],
  ['stagger', phase('stagger')],
  ['monster-death', phase('dead')],
  ['warn-darts', { type: 'trap-phase', who: 'darts', phase: 'warning' }],
  ['darts', { type: 'trap-phase', who: 'darts', phase: 'strike' }],
];

describe('what is heard', () => {
  it.each(TOLD_APART)('%s has a sound of its own', (sound, event) => {
    expect(names(event)).toEqual([sound]);
  });

  it('leaves no sound without a use', () => {
    const used = new Set([...TOLD_APART.map(([sound]) => sound), 'step', 'touch-down']);
    expect([...used].sort()).toEqual([...SOUND_NAMES].sort());
  });

  it('comes from where it happens, and from nowhere for the player', () => {
    expect(heard(phase('windup'))[0]?.at).toMatchObject({ x: 4, z: 5 });
    expect(heard({ type: 'trap-phase', who: 'darts', phase: 'warning' })[0]?.at).toMatchObject({
      x: GREY_ROOM.traps[0]?.x,
      z: GREY_ROOM.traps[0]?.z,
    });
    expect(heard(hit('jaguar'))[0]?.at).toEqual(AT);
    expect(heard(hit('player'))[0]?.at).toBeNull();
  });

  it('is one sound for a hit that also does something, not three', () => {
    expect(names(landed('jaguar', true), hit('jaguar'), reacted('hurt'))).toEqual(['hit-given']);
    expect(names(landed('jaguar', true), reacted('stagger'), phase('stagger'))).toEqual([
      'stagger',
    ]);
  });

  it('growls also when it is hit from afar and comes at once', () => {
    const comes = [{ ...phase('approach'), tick: 1 }];
    const after = (before: MonsterPhase, rushes = false, did = false) => {
      const was = { ...JAGUAR, phase: before, rushes: did };
      const previous = { ...state(), monsters: [was] };
      const now = { ...state(), monsters: [{ ...JAGUAR, rushes }] };
      const [from, to] = [previous, now] as unknown as [GameState, GameState];
      return cuesOf(comes, from, to, GREY_ROOM);
    };
    expect(after('idle')).toMatchObject([{ sound: 'notice', at: { x: 4, z: 5 } }]);
    expect(after('notice')).toEqual([]);
    expect(after('recover')).toEqual([]);
    // Every rush is announced, once: right after it has noticed somebody it has growled already.
    expect(after('recover', true)).toMatchObject([{ sound: 'notice' }]);
    expect(after('approach', true)).toMatchObject([{ sound: 'notice' }]);
    expect(after('idle', true)).toHaveLength(1);
    expect(after('notice', true)).toEqual([]);
    expect(after('approach', true, true)).toEqual([]);
    // Lower than the player's own roll.
    expect(heard(phase('dodge'))).toMatchObject([{ sound: 'roll', at: { x: 4, z: 5 } }]);
    expect(heard(phase('dodge'))[0]?.higher).toBeLessThan(0.8);
  });

  it('lasts as long as what is done, and ends with it', () => {
    expect(heard(phase('windup'))[0]?.of).toBe('jaguar');
    expect(heard({ type: 'heal-started' })[0]?.of).toBe('player');
    const ended = (event: NewEvent) => brokenOff([{ ...event, tick: 1 }]);
    expect(ended(phase('stagger'))).toEqual(['jaguar']);
    expect(ended(phase('dead'))).toEqual(['jaguar']);
    expect(ended({ type: 'heal-interrupted' })).toEqual(['player']);
    expect(heard({ type: 'cast-started', spell: 'frost' })[0]?.of).toBe('player');
    expect(ended({ type: 'cast-broken-off' })).toEqual(['player']);
    expect(ended({ type: 'died' })).toEqual(['player']);
    // The end of the sound belongs to the beginning of the strike.
    expect([ended(phase('strike')), ended({ type: 'healed' })]).toEqual([[], []]);
  });

  it('is not heard of what is broken off in the tick in which it begins', () => {
    const cast: NewEvent = { type: 'cast-started', spell: 'ember' };
    const broken: NewEvent = { type: 'cast-broken-off' };
    expect(names(cast, broken)).toEqual([]);
    expect(names(broken, cast)).toEqual(['gather']);
    expect(names(cast, phase('stagger'))).toContain('gather');
  });

  it('is slower for as long as the monster is slowed down', () => {
    const slow = { ...state(), monsters: [{ ...JAGUAR, pace: 0.5 }] } as unknown as GameState;
    expect(paceOf(slow, 'jaguar')).toBe(0.5);
    expect(paceOf(slow, 'player')).toBe(1);
  });

  it('tells a landing after a fall from a step down', () => {
    const land = (fallSpeed: number) =>
      cuesOf([], state({ onGround: false, fallSpeed }), state(), GREY_ROOM).length;
    expect(land(1)).toBe(0);
    expect(land(5)).toBe(1);
  });

  it('has louder and harder steps the faster they are', () => {
    const [walk, run, sprint] = [2, 5, 7].map((speed) => stepCue(speed));
    expect(run?.louder).toBeCloseTo(0);
    expect(walk?.louder).toBeLessThan(-4);
    expect(sprint?.louder).toBeGreaterThan(1);
    expect(sprint?.higher).toBeGreaterThan(walk?.higher ?? 9);
  });
});
