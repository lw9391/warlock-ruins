import { beforeAll, describe, expect, it } from 'vitest';
import type { GameEvent, NewEvent } from './events.ts';
import { Game } from './game.ts';
import { strikePlayer } from './hurt.ts';
import type { Action } from './intent.ts';
import type { MonsterSpawn } from './level.ts';
import { MONSTERS } from './monsters.ts';
import { SPELLS, type Spell } from './spells.ts';
import type { GameState } from './state.ts';
import { ahead, FLOOR, testLevel } from './test-level.ts';
import { hold, play, press, still, withPlayer } from './test-play.ts';
import {
  CAST_SPEED,
  HIT_INVULNERABLE_TICKS,
  PATIENCE_TICKS,
  PLAYER_RADIUS,
  ROLL_TICKS,
  ROLL_WAIT_TICKS,
  RUN_SPEED,
  SIGHT_CANCEL_TICK,
  SPRINT_SPEED,
  TICKS_PER_SECOND,
} from './tuning.ts';
import type { Turn } from './turn.ts';

let game: Game;
beforeAll(async () => {
  game = await Game.create(testLevel());
});

const jaguar = (x: number, z: number): MonsterSpawn => ({
  ...{ id: 'jaguar', kind: 'jaguar', x, y: 0, z, yaw: 0 },
  region: { minX: x, maxX: x, minZ: z, maxZ: z },
});

/** What an attack that reaches the player in this state does. */
function strike(state: GameState) {
  const events: NewEvent[] = [];
  const turn = { tell: (event: NewEvent) => events.push(event) } as unknown as Turn;
  return { ...strikePlayer(turn, state, { by: 'jaguar', damage: 1 }), events };
}

describe('a roll', () => {
  it('goes 4.5 m the way the player wants to go, and faces there', () => {
    const { states, state, events } = play(game, game.start, [
      { ...press('roll'), moveRight: 1 },
      // What is pressed meanwhile does not steer it.
      ...hold(ROLL_TICKS - 1, { moveForward: 1, aimYaw: 2 }),
    ]);
    expect(state.player.x).toBeCloseTo(4.5, 1);
    expect(state.player.z).toBeCloseTo(0);
    expect(state.player.yaw).toBeCloseTo(-Math.PI / 2);
    expect(state.player.doing?.tick).toBe(ROLL_TICKS);
    expect(states[2]?.player.speed).toBeGreaterThan(states[ROLL_TICKS]?.player.speed ?? 0);
    expect(events).toEqual([{ type: 'rolled', tick: 1, yaw: -Math.PI / 2, backwards: false }]);
  });

  it('goes backwards from standing still, without turning round', () => {
    const { state, events } = play(game, game.start, [press('roll'), ...still(ROLL_TICKS)]);
    expect(state.player.z).toBeCloseTo(4.5, 1);
    expect(state.player.yaw).toBe(0);
    expect(events).toMatchObject([{ type: 'rolled', backwards: true }]);
  });

  it('lets attacks pass on ticks 3 to 20 and on no other', () => {
    const { states } = play(game, game.start, [press('roll'), ...still(ROLL_TICKS + 5)]);
    const missed: number[] = [];
    for (const state of states) {
      const after = strike(state);
      expect(after.done).toBe(true);
      const { player } = state;
      if (after.state.player.health === player.health) {
        missed.push(player.doing?.tick ?? 0);
        expect(after.events).toEqual([{ type: 'roll-dodged', by: 'jaguar' }]);
      }
    }
    expect(missed).toEqual(Array.from({ length: 18 }, (_, i) => i + 3));
  });

  it('can be repeated 0.2 s after it ends, not earlier', () => {
    const rolls = hold(120, press('roll')).map((intent, i) => (i === 10 ? {} : intent));
    const { events } = play(game, game.start, rolls);
    expect(events.map(({ tick }) => tick)).toEqual([1, 49, 97]);
    expect(ROLL_TICKS + ROLL_WAIT_TICKS).toBe(48);
  });

  it('stops at an edge that leads to a pit, however it gets there', async () => {
    const pit = await Game.create(
      testLevel({ solids: [{ ...ahead(3, 1, 6), y: -1 }], fallBelow: -1 }),
    );
    for (let from = 0; from < 3; from += 0.17) {
      for (const aimYaw of [0, 0.7]) {
        const start = withPlayer(pit.start, { z: from, safe: { x: 0, y: 0, z: 2, yaw: 0 } });
        const roll = { ...press('roll'), moveForward: 1, aimYaw };
        const { state, types } = play(pit, start, [roll, ...still(60)]);
        expect(types).toEqual(['rolled']);
        expect(state.player.onGround).toBe(true);
      }
    }
    // Walking does not stop.
    expect(play(pit, pit.start, hold(120, { moveForward: 1 })).types).toContain('fell');
  });

  it('leads away from an edge that the player hangs over', async () => {
    const pit = await Game.create(
      testLevel({ solids: [{ ...ahead(3, 1, 6), y: -1 }], fallBelow: -1 }),
    );
    const edge = withPlayer(pit.start, { z: -3 - PLAYER_RADIUS * 0.8 });
    const { state } = play(pit, edge, [
      { ...press('roll'), moveForward: -1 },
      ...still(ROLL_TICKS),
    ]);
    expect(state.player.z).toBeGreaterThan(0);
  });

  it('goes over an edge with floor below', async () => {
    const steps = await Game.create(
      testLevel({
        solids: [FLOOR, { ...ahead(1, 1, 3) }],
        start: { x: 0, y: 1, z: -1, yaw: 0 },
      }),
    );
    const roll = { ...press('roll'), moveForward: 1 };
    const { state } = play(steps, steps.start, [roll, ...still(ROLL_TICKS)]);
    expect(state.player).toMatchObject({ y: expect.closeTo(0, 1) as number, onGround: true });
  });

  it('needs ground under the feet', () => {
    const falling = withPlayer(game.start, { y: 2, onGround: false });
    const { types } = play(game, falling, [press('roll'), ...still(5)]);
    expect(types).toEqual([]);
  });

  it('passes through a monster', async () => {
    const guarded = await Game.create(testLevel({ monsters: [jaguar(0, -2)] }));
    const roll = { ...press('roll'), moveForward: 1 };
    const { state } = play(guarded, guarded.start, [roll, ...still(ROLL_TICKS - 1)]);
    expect(state.player.x).toBeCloseTo(0);
    expect(state.player.z).toBeCloseTo(-4.5, 1);
  });

  it('is pushed out of a monster that it ends in, at once but not in a jump', async () => {
    const guarded = await Game.create(testLevel({ monsters: [jaguar(0.1, -4.5)] }));
    const roll = { ...press('roll'), moveForward: 1 };
    const { states } = play(guarded, guarded.start, [roll, ...still(ROLL_TICKS + 10)]);
    const apart = states.map(({ player, monsters: [monster] }) =>
      Math.hypot(player.x - (monster?.x ?? 0), player.z - (monster?.z ?? 0)),
    );
    expect(apart[ROLL_TICKS]).toBeLessThan(0.3);
    expect(apart.at(-1)).toBeGreaterThan(PLAYER_RADIUS + MONSTERS.jaguar.radius - 0.05);
    for (const { player } of states.slice(ROLL_TICKS)) expect(player.speed).toBeLessThan(10);
  });
});

describe('a cast', () => {
  const { windup, ticks, cancelTick } = SPELLS.ember;
  /** What happens after `cast`, and something else later. */
  const castThen = (pressedAt: number, what: Action, spell: Spell = 'ember') => {
    const from = withPlayer(game.start, { spell });
    const intents = [press('cast'), ...still(110)];
    intents[pressedAt - 1] = press(what);
    return play(game, from, intents);
  };
  const times = (events: readonly GameEvent[]) => events.map(({ type, tick }) => [type, tick]);

  it('begins with a wind-up, and only then the spell leaves and costs mana', () => {
    for (const [spell, seconds, whole] of [
      ['ember', 0.35, 0.9],
      ['force', 0.45, 1.1],
      ['frost', 0.6, 1.4],
    ] as const) {
      const row = SPELLS[spell];
      expect(row.windup / TICKS_PER_SECOND).toBeCloseTo(seconds);
      expect(row.ticks / TICKS_PER_SECOND).toBeCloseTo(whole);
      const { events, states } = castThen(100, 'use', spell);
      expect(events.slice(0, 2)).toMatchObject([
        { type: 'cast-started', tick: 1, spell },
        { type: 'spell-cast', tick: row.windup + 1, spell },
      ]);
      expect(states[row.windup]?.player.mana).toBe(100);
      expect(states[row.windup + 1]?.player.mana).toBe(100 - row.mana);
      expect(states[row.ticks]?.player.doing?.kind).toBe('cast');
      expect(states[row.ticks + 1]?.player.doing).toBeNull();
    }
  });

  it('casts the spell that it began with, though another is chosen meanwhile', () => {
    expect(castThen(5, 'spell-3').events).toMatchObject([
      ...[{ type: 'cast-started', spell: 'ember' }, { type: 'spell-chosen' }],
      { type: 'spell-cast', spell: 'ember' },
    ]);
  });

  it('is broken off by a roll at any time, and before the spell leaves that costs nothing', () => {
    for (const at of [2, windup, windup + 1]) {
      const { events, states } = castThen(at, 'roll');
      expect(times(events)).toEqual([
        ['cast-started', 1],
        ['cast-broken-off', at],
        ['rolled', at],
      ]);
      expect(states[at]?.player).toMatchObject({ mana: 100, waits: { cast: 0 } });
    }
    const late = castThen(windup + 2, 'roll');
    expect(times(late.events)).toEqual([
      ['cast-started', 1],
      ['spell-cast', windup + 1],
      ['rolled', windup + 2],
    ]);
    // A roll is no way to cast sooner.
    expect(late.states[windup + 2]?.player.waits.cast).toBe(ticks - windup - 1);
  });

  it('is not broken off by a hit', () => {
    const { state } = play(game, game.start, [press('cast'), ...still(9)]);
    const { state: hit, events } = strike(state);
    expect(events.map(({ type }) => type)).toEqual(['hit']);
    expect(play(game, hit, still(30)).types).toEqual(['spell-cast']);
  });

  it('is broken off by Sight at its end only', () => {
    expect(times(castThen(cancelTick, 'sight').events)[2]).toEqual(['sight-pulse', cancelTick]);
    const early = castThen(cancelTick - PATIENCE_TICKS, 'sight');
    expect(times(early.events)[2]).toEqual(['sight-pulse', cancelTick]);
    expect(castThen(3, 'sight').types).not.toContain('sight-pulse');
    for (const row of Object.values(SPELLS)) {
      expect(row.cancelTick).toBeGreaterThan(row.windup + 1);
      expect(row.cancelTick).toBeLessThan(row.ticks);
    }
  });

  it('that was asked for twice too early comes once', () => {
    const { events } = play(game, game.start, [
      ...[press('cast'), ...still(ticks - 10), press('cast'), press('cast')],
      ...still(90),
    ]);
    expect(times(events)).toEqual([
      ['cast-started', 1],
      ['spell-cast', windup + 1],
      ['cast-started', ticks + 1],
      ['spell-cast', ticks + windup + 1],
    ]);
  });

  it('of Sight is broken off by a roll at its end, too, but not at its start', () => {
    const { events } = play(game, game.start, [press('sight'), press('roll'), ...still(30)]);
    expect(events).toMatchObject([
      { type: 'sight-pulse', tick: 1 },
      { type: 'rolled', tick: SIGHT_CANCEL_TICK },
    ]);
  });

  it('of Sight can always be broken off by a roll that was pressed at its start', () => {
    expect(SIGHT_CANCEL_TICK - 1).toBeLessThanOrEqual(PATIENCE_TICKS);
  });

  it('tells the display how long each wait is', () => {
    const { state } = play(game, game.start, [press('cast'), ...still(33), press('roll')]);
    expect(state.player.waitLengths).toEqual({ cast: 54, roll: 48, sight: 0, mana: 48 });
    expect(state.player.waits).toEqual({ cast: 20, roll: 48, sight: 0, mana: 35 });
  });

  it('is slow walking from its first tick to its last', () => {
    const { states } = play(game, game.start, [
      { ...press('cast'), moveForward: 1, sprint: true },
      ...hold(ticks, { moveForward: 1, sprint: true }),
    ]);
    const speeds = states.slice(1).map(({ player }) => Math.round(player.speed * 1000) / 1000);
    expect(speeds).toEqual([...speeds.slice(1).map(() => CAST_SPEED), SPRINT_SPEED]);
    expect(CAST_SPEED).toBeLessThan(RUN_SPEED);
  });

  it('turns the player to where it aims until the spell leaves, and then not any more', () => {
    const look = (tick: number) => ({ aimYaw: tick / 50, moveRight: 1 });
    const { states } = play(game, game.start, [
      { ...press('cast'), ...look(1) },
      ...Array.from({ length: ticks - 1 }, (_, i) => look(i + 2)),
    ]);
    states.slice(1).forEach(({ player }, i) => {
      const yaw = Math.min(i + 1, windup + 1) / 50;
      expect(player.yaw).toBeCloseTo(yaw);
      expect(player.doing?.yaw).toBeCloseTo(yaw);
    });
    expect(states[1]?.player.speed).toBeGreaterThan(1);
  });
});

describe('a press that comes too early', () => {
  it('waits for a moment, and longer ones are lost', () => {
    const casts = (pressedAt: number): number => {
      const intents = [press('cast'), ...still(120)];
      intents[pressedAt - 1] = press('cast');
      const { types } = play(game, game.start, intents);
      return types.filter((type) => type === 'spell-cast').length;
    };
    const next = SPELLS.ember.ticks + 1;
    expect(casts(next - PATIENCE_TICKS)).toBe(2);
    expect(casts(next - PATIENCE_TICKS - 1)).toBe(1);
  });

  it('is used once however often it was made', () => {
    const { types } = play(game, game.start, [
      press('roll'),
      ...still(ROLL_TICKS),
      ...hold(10, press('roll')),
      ...still(90),
    ]);
    expect(types).toEqual(['rolled', 'rolled']);
  });

  it('is kept when it was made during hit-stop', () => {
    const { events } = play(game, { ...game.start, hitStop: 3 }, [
      {},
      { ...press('roll') },
      ...still(3),
    ]);
    expect(events).toMatchObject([{ type: 'rolled', tick: 1 }]);
  });
});

describe('a hit', () => {
  it('costs health, holds the world still and gives 0.8 s of safety', () => {
    const { state, events } = strike(game.start);
    expect(events).toMatchObject([{ type: 'hit', who: 'player', by: 'jaguar', damage: 1 }]);
    expect(state).toMatchObject({ hitStop: 5, player: { health: 4 } });
    expect(HIT_INVULNERABLE_TICKS).toBe(48);
    const { states } = play(game, state, still(60));
    // The attack is not over: whatever is still there when the blinking ends lands.
    const lands = states.map((now) => strike(now).done);
    expect(lands.indexOf(true)).toBe(5 + 48);
    expect(lands.slice(0, 5 + 48)).not.toContain(true);
  });

  it('kills with the last segment', () => {
    const { state, events } = strike(withPlayer(game.start, { health: 1 }));
    expect(events.map(({ type }) => type)).toEqual(['hit', 'died']);
    expect(state.player).toMatchObject({ health: 0, doing: { kind: 'die' } });
    // Nobody dies twice.
    expect(strike(state).events).toEqual([]);
  });
});
