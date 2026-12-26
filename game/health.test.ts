import { beforeAll, describe, expect, it } from 'vitest';
import type { NewEvent } from './events.ts';
import { Game } from './game.ts';
import { strikePlayer } from './hurt.ts';
import { MONSTERS } from './monsters.ts';
import type { GameState } from './state.ts';
import { ahead, box, FLOOR, testLevel } from './test-level.ts';
import { SPELLS } from './spells.ts';
import { hold, play, press, raised, still, withPlayer } from './test-play.ts';
import {
  DEATH_TICKS,
  HEAL_SIP_TICK,
  HEAL_SPEED,
  HEAL_TICKS,
  HIT_INVULNERABLE_TICKS,
  RETURN_TICKS,
  ROLL_TICKS,
  TICKS_PER_SECOND,
} from './tuning.ts';
import type { Turn } from './turn.ts';

let game: Game;
beforeAll(async () => {
  game = await Game.create(
    testLevel({
      solids: [FLOOR],
      objects: [
        {
          id: 'block',
          kind: 'block',
          ...ahead(-5, 1, 1, 1),
          groove: { axis: 'x', from: 0, to: 3 },
        },
        { id: 'vines', kind: 'vines', ...ahead(-8, 2, 1) },
        { id: 'brazier', kind: 'brazier', ...ahead(-12, 1, 1, 1) },
        { id: 'pool', kind: 'water', ...ahead(-15, 1, 1, 1) },
        { id: 'step', kind: 'step', hidden: true, ...ahead(-17, 0.3, 1, 1) },
      ],
      shrines: [
        {
          id: 'shrine',
          ...box([3, 4], [0, 2], [3, 4]),
          stand: { x: 3.5, y: 0, z: 2, yaw: 1 },
        },
      ],
      monsters: [
        {
          ...{ id: 'jaguar', kind: 'jaguar', x: 12, y: 0, z: 12, yaw: 0 },
          region: { minX: 11, maxX: 13, minZ: 11, maxZ: 13 },
        },
      ],
    }),
  );
});

const hurt = (health: number): GameState => withPlayer(game.start, { health });
const strike = (state: GameState, damage = 1) => {
  const events: NewEvent[] = [];
  const turn = { tell: (event: NewEvent) => events.push(event) } as unknown as Turn;
  return { ...strikePlayer(turn, state, { by: 'jaguar', damage }), events };
};

describe('drinking', () => {
  it('takes 1.6 s, and its sip after 1.1 s gives 2 segments for a charge', () => {
    expect(HEAL_TICKS / TICKS_PER_SECOND).toBe(1.6);
    expect((HEAL_SIP_TICK - 1) / TICKS_PER_SECOND).toBe(1.1);
    const { states, events } = play(game, hurt(2), [press('heal'), ...still(HEAL_TICKS)]);
    expect(states[HEAL_SIP_TICK - 1]?.player).toMatchObject({ health: 2, healCharges: 2 });
    expect(states[HEAL_SIP_TICK]?.player).toMatchObject({ health: 4, healCharges: 1 });
    expect(states[HEAL_TICKS]?.player.doing?.kind).toBe('heal');
    expect(states[HEAL_TICKS + 1]?.player).toMatchObject({ health: 4, doing: null });
    expect(events).toMatchObject([
      { type: 'heal-started', tick: 1 },
      { type: 'healed', tick: HEAL_SIP_TICK },
    ]);
  });

  it('never gives more than the greatest health', () => {
    const { state } = play(game, hurt(4), [press('heal'), ...still(HEAL_TICKS)]);
    expect(state.player).toMatchObject({ health: 5, healCharges: 1 });
  });

  it('does not begin without need or without a charge', () => {
    expect(play(game, game.start, [press('heal')]).events).toEqual([]);
    expect(play(game, withPlayer(hurt(1), { healCharges: 0 }), [press('heal')]).events).toEqual([]);
  });

  it('is slow walking', () => {
    const { state } = play(game, hurt(2), [
      press('heal'),
      ...hold(20, { moveForward: 1, sprint: true }),
    ]);
    expect(state.player.speed).toBeCloseTo(HEAL_SPEED);
  });

  it('is broken off by a hit and keeps the charge', () => {
    // Even in the very last tick before the sip.
    for (const ticks of [5, HEAL_SIP_TICK - 2]) {
      const drinks = play(game, hurt(3), [press('heal'), ...still(ticks)]).state;
      const { state, events } = strike(drinks);
      expect(events.map(({ type }) => type)).toEqual(['hit', 'heal-interrupted']);
      const { state: later, types } = play(game, state, still(60));
      expect(later.player).toMatchObject({ health: 2, healCharges: 2 });
      expect(types).toEqual([]);
    }
  });

  it('has nothing to lose after the sip', () => {
    const { state: drunk } = play(game, hurt(3), [press('heal'), ...still(HEAL_SIP_TICK - 1)]);
    const { state, events } = strike(drunk);
    expect(events.map(({ type }) => type)).toEqual(['hit']);
    expect(state.player).toMatchObject({ health: 4, healCharges: 1, doing: { kind: 'heal' } });
    expect(play(game, drunk, [press('roll')]).types).toEqual(['rolled']);
    // And it helps once.
    expect(play(game, drunk, still(60)).state.player).toMatchObject({ health: 5, healCharges: 1 });
  });

  it('is broken off by a roll, but not by a spell', () => {
    const { types } = play(game, hurt(3), [
      press('heal'),
      ...still(5),
      press('cast'),
      press('roll'),
      ...still(60),
    ]);
    expect(types).toEqual(['heal-started', 'heal-interrupted', 'rolled']);
  });
});

describe('falling', () => {
  const edge = async () =>
    Game.create(testLevel({ solids: [{ ...ahead(3, 1, 6), y: -1 }], fallBelow: -1 }));

  it('ends a roll', async () => {
    const pit = await edge();
    const rolls = { kind: 'roll', tick: 8, length: ROLL_TICKS, yaw: 0, spell: null } as const;
    const over = { z: -6, y: -0.95, onGround: false, fallSpeed: 5, doing: rolls };
    const { states } = play(pit, withPlayer(pit.start, over), still(30));
    const back = states.find(({ player }) => player.doing?.kind === 'return');
    expect(back?.player.rollInvulnerable).toBe(false);
  });

  it('is followed by half a second without control', async () => {
    const pit = await edge();
    const north = hold(400, { moveForward: 1 });
    const { states, events } = play(pit, pit.start, north);
    const back = events.find(({ type }) => type === 'returned')?.tick ?? 0;
    for (const { player } of states.slice(back, back + RETURN_TICKS)) {
      expect(player).toMatchObject({ doing: { kind: 'return' }, speed: 0, health: 4 });
      expect(player.hitInvulnerableTicks).toBeGreaterThan(0);
    }
    expect(states[back + RETURN_TICKS]?.player.speed).toBeGreaterThan(1);
    // A press near its end is not lost.
    const rolls = play(pit, states[back + RETURN_TICKS - 3] ?? pit.start, [
      press('roll'),
      ...still(5),
    ]);
    expect(rolls.types).toEqual(['rolled']);
  });

  it('breaks off a spell that has not left yet, which costs nothing', async () => {
    const pit = await edge();
    const falls = withPlayer(raised(pit.start, 'frost'), {
      ...{ z: -4, y: -0.9, fallSpeed: 9, onGround: false },
      doing: { kind: 'cast', tick: 5, length: SPELLS.frost.ticks, yaw: 0, spell: 'frost' },
    });
    const { state, types } = play(pit, falls, [{}]);
    expect(types).toEqual(['fell', 'cast-broken-off', 'returned']);
    expect(state.player.mana).toBe(pit.start.player.mana);
    expect(state.player.waits.cast).toBe(0);
  });

  it('breaks off a drink and is followed by a moment of safety', async () => {
    const pit = await edge();
    const falls = withPlayer(pit.start, {
      ...{ health: 3, z: -4, y: -0.9, fallSpeed: 9, onGround: false },
      // Neither of these helps against a fall.
      ...{ hitInvulnerableTicks: 40, rollInvulnerable: true },
      doing: { kind: 'heal', tick: 3, length: HEAL_TICKS, yaw: 0, spell: null },
    });
    const { state, types } = play(pit, falls, [{}]);
    expect(types).toEqual(['fell', 'heal-interrupted', 'returned']);
    expect(state.player).toMatchObject({
      ...{ health: 2, doing: { kind: 'return' }, z: 0, rollInvulnerable: false },
      hitInvulnerableTicks: HIT_INVULNERABLE_TICKS,
    });
  });

  it('that kills leaves the camera where it was', async () => {
    const pit = await edge();
    const falls = withPlayer(pit.start, {
      health: 1,
      z: -4,
      y: -0.9,
      fallSpeed: 9,
      onGround: false,
    });
    const { states } = play(pit, falls, still(DEATH_TICKS));
    expect(states[1]?.player.y).toBeLessThan(-1);
    expect(states[DEATH_TICKS]?.player.y).toBe(states[1]?.player.y);
  });
});

describe('a new beginning', () => {
  /** A game in which everything has changed. */
  const played = (change: Partial<GameState['player']>): GameState => {
    const from = withPlayer(game.start, { spell: 'frost', previousSpell: 'force', ...change });
    const everything = { lit: true, frozenTicks: 100, slidesTo: 3, x: 2.5, shownTicks: 9 };
    return {
      ...from,
      objects: from.objects.map((object) => ({
        ...object,
        ...everything,
        ...{ hidden: false, burnt: object.id === 'vines', solid: object.id !== 'vines' },
      })),
      monsters: from.monsters.map((monster) => ({ ...monster, health: 3, x: 11.5 })),
      projectiles: [
        {
          ...{ id: 1, spell: 'ember', x: 0, y: 1, z: 0, reach: 9, bend: 0 },
          velocity: ahead(0, 1, 1),
        },
      ],
    };
  };
  const fresh = (state: GameState): void => {
    expect(state).toMatchObject({ projectiles: [], shrine: 'shrine', hitStop: 0 });
    expect(state.monsters.map(({ health, x }) => [health, x])).toEqual([
      [MONSTERS.jaguar.health, 12],
    ]);
    // Puzzles go back to their start, but what has burnt is gone.
    expect(state.objects).toEqual(
      game.start.objects.map((object) =>
        object.id === 'vines' ? { ...object, burnt: true, solid: false } : object,
      ),
    );
    expect(state.player).toMatchObject({ health: 5, mana: 100, healCharges: 2, spell: 'frost' });
    expect(state.player.previousSpell).toBe('force');
  };

  it('comes with resting, wherever around the shrine that is', () => {
    const at = { x: 2, z: 3, health: 2, mana: 1, healCharges: 0 };
    const { state } = play(game, played(at), [press('use')]);
    fresh(state);
    expect(state.player).toMatchObject({ x: 2, z: 3 });
  });

  it('can be asked for a moment too early, as anything else', () => {
    const at = withPlayer(played({ x: 2, z: 3 }), {
      doing: { kind: 'roll', tick: ROLL_TICKS - 5, length: ROLL_TICKS, yaw: 0, spell: null },
    });
    const { types } = play(game, withPlayer(at, { x: 2, z: 4 }), [press('use'), ...still(10)]);
    expect(types).toEqual(['rested']);
  });

  it('closes nothing around the player that comes back to its place', async () => {
    const shrines = [{ id: 's', ...ahead(-1.7, 2, 0.6, 1), stand: { x: 0, y: 0, z: 3, yaw: 0 } }];
    const block = {
      ...{ id: 'block', kind: 'block' as const, ...box([-1, 1], [0, 1.2], [-1.6, 0.4]) },
      groove: { axis: 'x' as const, from: 0, to: 5 },
    };
    const begin = { x: 0, y: 0, z: 3, yaw: 0 };
    const moved = await Game.create(testLevel({ shrines, objects: [block], start: begin }));
    const objects = moved.start.objects.map((object) => ({ ...object, x: 5 }));
    const from = withPlayer({ ...moved.start, objects }, { z: 0 });
    const { state, types } = play(moved, from, [press('use')]);
    expect(types).toEqual(['rested']);
    expect(state.objects[0]).toMatchObject({ x: 0, solid: false });
    const south = play(moved, state, hold(60, { moveForward: -1 })).state;
    expect(south.player.z).toBeGreaterThan(2);
    expect(south.objects[0]?.solid).toBe(true);
  });

  it('comes with dying, at the last shrine and within 2 s', () => {
    const { state: dies } = strike({ ...played({ health: 1 }), shrine: 'shrine' });
    const { states, types } = play(game, dies, still(5 + DEATH_TICKS));
    expect(types).toContain('returned');
    expect((dies.hitStop + DEATH_TICKS) / TICKS_PER_SECOND).toBeLessThan(2);
    const back = states.find(({ player }) => player.doing === null);
    if (!back) throw new Error('Still dead');
    fresh(back);
    expect(back.player).toMatchObject({ x: 3.5, z: 2, yaw: 1 });
  });

  it('does not lose what was pressed in the tick of the return', () => {
    const dying = withPlayer(
      { ...game.start, shrine: 'shrine' },
      { health: 0, doing: { kind: 'die', tick: 1, length: DEATH_TICKS, yaw: 0, spell: null } },
    );
    const intents = still(DEATH_TICKS + 2);
    intents[DEATH_TICKS - 1] = press('cast');
    expect(play(game, dying, intents).types).toEqual(['returned', 'cast-started']);
    // The dead do nothing, not even choose.
    expect(play(game, dying, [press('spell-3', 'use', 'sight')]).types).toEqual([]);
  });

  it.each([
    ['too far away', { x: 3.5, z: 0.9 }],
    ['in the air', { x: 2, z: 3, y: 0.5, onGround: false }],
  ])('cannot be had %s', (_, at) => {
    expect(play(game, withPlayer(game.start, at), [press('use')]).types).not.toContain('rested');
  });

  it('cannot be had from behind a wall', async () => {
    const shrines = [{ id: 's', ...ahead(-1, 2, 0.6, 1), stand: { x: 0, y: 0, z: 1, yaw: 0 } }];
    const free = await Game.create(testLevel({ shrines }));
    expect(play(free, free.start, [press('use')]).types).toEqual(['rested']);
    const walled = await Game.create(
      testLevel({ shrines, solids: [FLOOR, ahead(-0.5, 3, 0.2, 6)] }),
    );
    expect(play(walled, walled.start, [press('use')]).types).toEqual([]);
  });

  it('does not make ice safe: whoever rests on it falls back to the shrine', async () => {
    const pool = { id: 'pool', kind: 'water' as const, ...box([-4, 4], [-3, -0.1], [-2, 1]) };
    const shrines = [{ id: 's', ...ahead(-2.2, 2, 1, 1), stand: { x: 2, y: 0, z: 4, yaw: 2 } }];
    const solids = [
      { ...FLOOR, z: 21 },
      { ...FLOOR, z: -22 },
    ];
    const icy = await Game.create(
      testLevel({
        solids,
        shrines,
        objects: [pool],
        fallBelow: -1,
        start: { x: 0, y: 0, z: 2, yaw: 0 },
      }),
    );
    const from = withPlayer(icy.start, { z: -0.9, y: -0.1 });
    const objects = from.objects.map((object) => ({ ...object, frozenTicks: 99, solid: true }));
    const { state, types } = play(icy, { ...from, objects }, [press('use'), ...still(60)]);
    expect(types).toEqual(['rested', 'fell', 'returned']);
    expect(state.player).toMatchObject({ x: 2, z: 4, yaw: 2 });
  });

  it('cannot be had while something else is being done', () => {
    const at = { x: 2, z: 3, health: 2 };
    const { types } = play(game, played(at), [press('heal', 'use')]);
    expect(types).toEqual(['heal-started']);
  });
});
