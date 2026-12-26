import { beforeAll, describe, expect, it } from 'vitest';
import type { GameEvent } from './events.ts';
import { Game } from './game.ts';
import type { Intent } from './intent.ts';
import type { Level, LevelObject, LevelTrap, MonsterSpawn } from './level.ts';
import { MONSTERS } from './monsters.ts';
import { OBJECTS } from './objects.ts';
import type { Reaction } from './reactions.ts';
import { forwards } from './shapes.ts';
import { SPELLS } from './spells.ts';
import type { GameState, MonsterState, ObjectState } from './state.ts';
import { ahead, box, FLOOR, testLevel } from './test-level.ts';
import { hold, play, press, raised, still, withPlayer } from './test-play.ts';
import { TRAPS } from './traps.ts';
import {
  BEND,
  CAST_HEIGHT,
  MANA_WAIT_TICKS,
  SHOVE_TICKS,
  SIGHT_REACH,
  SIGHT_WAIT_TICKS,
} from './tuning.ts';

const HEALTH = MONSTERS.jaguar.health;
/** All that lies ahead of the player, who is outside, so the monsters mind their own business. */
const AHEAD = { minX: -20, maxX: 20, minZ: -20, maxZ: -1.1 };
const jaguar = (x: number, z: number): MonsterSpawn => ({
  ...{ id: 'jaguar', kind: 'jaguar', x, y: 0, z, yaw: 0 },
  region: z < 0 ? AHEAD : { ...AHEAD, minZ: 1.1, maxZ: 20 },
});
const brazier = (x: number, z: number, id = 'brazier'): LevelObject => ({
  ...{ id, kind: 'brazier' },
  ...box([x - 0.5, x + 0.5], [0, 2], [z - 0.5, z + 0.5]),
});
const BLOCK: LevelObject = {
  ...{ id: 'block', kind: 'block', ...box([-0.5, 0.5], [0, 2], [-4.5, -3.5]) },
  groove: { axis: 'z', from: -6, to: -3 },
};
const DARTS: LevelTrap = {
  ...{ id: 'darts', kind: 'darts', ...box([-1, 1], [0, 2], [-5, -4.9]) },
  plate: { minX: 10, maxX: 11, minZ: 10, maxZ: 11 },
  lane: { x: 0, y: 0, z: -4.9, yaw: Math.PI, length: 2, width: 2 },
};

/** From the shoulder, so that the reticle is on something straight ahead of the player. */
const AT_MIDDLE: Partial<Intent> = { aimYaw: Math.atan2(0.6, 4) };

const start = async (level: Partial<Level>): Promise<Game> => Game.create(testLevel(level));
const objectOf = ({ objects }: GameState, id: string): ObjectState => {
  const found = objects.find((object) => object.id === id);
  if (!found) throw new Error(`No "${id}"`);
  return found;
};
const monsterOf = ({ monsters: [first] }: GameState): MonsterState => {
  if (!first) throw new Error('No monster');
  return first;
};
const landed = (events: readonly GameEvent[]) =>
  events.filter((event) => event.type === 'spell-landed');
const only = (events: readonly GameEvent[], type: GameEvent['type']) =>
  events.filter((event) => event.type === type);

describe('spells and things meet through rows of data only', () => {
  it('so another row makes another spell do it', async () => {
    const row = OBJECTS.brazier as { reactions: readonly Reaction[] };
    const before = row.reactions;
    const game = await start({ objects: [brazier(0, -4)] });
    const from = raised(game.start, 'frost');
    expect(objectOf(play(game, from, [AT_MIDDLE]).state, 'brazier').lit).toBe(false);
    try {
      row.reactions = [{ on: 'freeze', do: 'light' }];
      const { state, events } = play(game, from, [AT_MIDDLE]);
      expect(objectOf(state, 'brazier').lit).toBe(true);
      expect(landed(events)).toMatchObject([{ on: 'brazier', reacted: true }]);
    } finally {
      row.reactions = before;
    }
  });
});

describe('Ember Bolt', () => {
  let game: Game;
  beforeAll(async () => {
    game = await start({
      objects: [brazier(0, -4), { ...brazier(3, -4), id: 'v', kind: 'vines' }],
    });
  });

  it('flies to a brazier and lights it', () => {
    const intents = [AT_MIDDLE, ...still(20)];
    const { states, state, events } = play(game, raised(game.start), intents);
    expect(states[1]?.projectiles).toMatchObject([{ spell: 'ember' }]);
    expect(state.projectiles).toEqual([]);
    expect(objectOf(state, 'brazier').lit).toBe(true);
    expect(events).toMatchObject([
      { type: 'spell-cast', from: { x: 0, y: CAST_HEIGHT, z: 0 } },
      { type: 'spell-landed', on: 'brazier', reacted: true },
      { type: 'reacted', who: 'brazier', did: 'light' },
    ]);
    // 3.5 m at 28 m/s.
    expect(events[1]?.tick).toBe(8);
  });

  it('burns vines away, and then the way is free', () => {
    const right = Math.atan2(-2.4, 4);
    const { state } = play(game, raised(game.start), [{ aimYaw: right }, ...still(30)]);
    expect(objectOf(state, 'v')).toMatchObject({ burnt: true, solid: false });
  });

  it('comes to rest where the reticle was, though it starts beside it', async () => {
    const wall = await start({ solids: [FLOOR, ahead(-10, 5, 1, 40)] });
    for (const intent of [{}, { aimYaw: 0.5, aimPitch: 0.1 }, { aimPitch: -0.3 }]) {
      const { state } = play(wall, wall.start, [intent]);
      const { events } = play(wall, raised(state), [intent, ...still(40)]);
      const [hit] = landed(events);
      if (hit?.type !== 'spell-landed') throw new Error('It never landed');
      expect(hit).toMatchObject({ on: null, reacted: false });
      for (const axis of ['x', 'y', 'z'] as const) {
        expect(hit.at[axis]).toBeCloseTo(state.aim[axis], 2);
      }
    }
  });

  it('goes out after 30 m without a word', async () => {
    const open = await start({ solids: [{ ...FLOOR, width: 100, depth: 100 }] });
    const { states, events } = play(open, raised(open.start), [{ aimPitch: 0.1 }, ...still(80)]);
    expect(landed(events)).toEqual([]);
    const flying = states.filter(({ projectiles }) => projectiles.length > 0);
    expect(flying).toHaveLength(Math.floor((30 / 28) * 60));
  });

  it('hurts a monster by 10, until none is left', async () => {
    const hunt = await start({ monsters: [jaguar(0, -6)] });
    // It has just dodged, so it does not do that now.
    const monsters = hunt.start.monsters.map((one) => ({ ...one, dodgeWait: 9999 }));
    let state: GameState = { ...hunt.start, monsters };
    for (let health = HEALTH - 10; health >= 0; health -= 10) {
      const aim = { aimYaw: Math.atan2(0.6, 6), aimPitch: -0.15 };
      state = withPlayer(play(hunt, raised(state), [aim]).state, { mana: 100 });
      const events: GameEvent[] = [];
      while (state.projectiles.length > 0) {
        const next = play(hunt, state, [{}]);
        state = next.state;
        events.push(...next.events);
      }
      expect(only(events, 'hit')).toMatchObject([
        { who: 'jaguar', by: 'player', damage: 10, spell: 'ember' },
      ]);
      expect(state.hitStop).toBe(2);
      expect(monsterOf(state).health).toBe(health);
      // Where it was, so that the next one can be aimed the same way.
      const spawn = monsterOf(hunt.start);
      const monsters = [{ ...monsterOf(state), x: spawn.x, z: spawn.z }];
      state = { ...state, hitStop: 0, monsters, player: hunt.start.player };
    }
    expect(monsterOf(state).phase).toBe('dead');
  });

  describe('bends towards a monster near the reticle', () => {
    /** Aims beside a monster 10 m away and returns whether it was hit. */
    const hits = async (degrees: number, level: Partial<Level> = {}): Promise<boolean> => {
      const hunt = await start({ monsters: [jaguar(0, -10)], ...level });
      const spawn = monsterOf(hunt.start);
      // Where a bolt that leaves the body has to go, seen from the shoulder: the aim is 30 m off.
      const angle = (degrees * Math.PI) / 180;
      const height = MONSTERS.jaguar.height / 2;
      const far = { x: 25 * Math.sin(angle), z: -25 * Math.cos(angle) };
      const pitch = Math.atan2(height - CAST_HEIGHT, 10) * 0.9;
      const intent = {
        aimYaw: Math.atan2(0.6 - far.x, -far.z),
        aimPitch: pitch,
      };
      let { state, events } = play(hunt, raised(hunt.start), [intent]);
      while (state.projectiles.length > 0) {
        // It stands still, so that only the bend decides.
        const next = play(hunt, { ...state, monsters: [spawn] }, [{}]);
        state = next.state;
        events = [...events, ...next.events];
      }
      return events.some(({ type }) => type === 'hit');
    };

    it('up to 4 degrees, not more', async () => {
      expect(await hits(0)).toBe(true);
      // The body alone covers 2.9 degrees at 10 m.
      expect(await hits(3.7)).toBe(true);
      expect(await hits(-3.7)).toBe(true);
      expect(await hits(9)).toBe(false);
    });

    it('never through a wall', async () => {
      const solids = [FLOOR, { ...ahead(-5, 3, 1, 2) }];
      expect(await hits(3.7, { solids })).toBe(false);
    });

    /** A bolt that flies north, 3 degrees beside a monster 10 m away. */
    const aside = (from: GameState): GameState => {
      const height = MONSTERS.jaguar.height / 2;
      const bolt = { id: 1, spell: 'ember' as const, x: 0, y: height, z: 0, reach: 30 };
      const flying = { ...bolt, velocity: { x: 0, y: 0, z: -24 }, bend: BEND.most };
      return { ...from, projectiles: [flying] };
    };
    const BESIDE = [jaguar(10 * Math.tan((3 * Math.PI) / 180), -10)];
    const turnedBy = ({ projectiles: [bolt] }: GameState): number =>
      bolt ? Math.atan2(bolt.velocity.x, -bolt.velocity.z) : NaN;

    it('a little in each tick, and never in all by more than it may', async () => {
      const hunt = await start({ monsters: BESIDE });
      const spawn = monsterOf(hunt.start);
      expect(turnedBy(play(hunt, aside(hunt.start), [{}]).state)).toBeCloseTo(BEND.perTick, 5);
      // One that always stays a little further to the side is not followed for ever.
      let state = aside(hunt.start);
      let most = 0;
      for (let i = 0; i < 30; i++) {
        const [bolt] = state.projectiles;
        if (!bolt) break;
        const ahead = turnedBy(state) + 0.5 * BEND.perTick;
        const x = bolt.x + 5 * Math.sin(ahead);
        const runs = { ...spawn, x, z: bolt.z - 5 * Math.cos(ahead) };
        state = play(hunt, { ...state, monsters: [runs] }, [{}]).state;
        most = Math.max(most, turnedBy(state));
      }
      expect(most).toBeGreaterThan(BEND.most / 2);
      expect(most).toBeLessThanOrEqual(BEND.most + 1e-9);
    });

    it('neither towards the dead nor towards one behind a wall', async () => {
      const hunt = await start({ monsters: BESIDE });
      const dead = { ...monsterOf(hunt.start), phase: 'dead' as const, tick: 60, length: 60 };
      const after = play(hunt, { ...aside(hunt.start), monsters: [dead] }, [{}]).state;
      expect(turnedBy(after)).toBeCloseTo(0);
      // Nor towards one that it does not come to.
      const short = aside(hunt.start);
      const projectiles = short.projectiles.map((bolt) => ({ ...bolt, reach: 5 }));
      expect(turnedBy(play(hunt, { ...short, projectiles }, [{}]).state)).toBeCloseTo(0);
      const walled = await start({ monsters: BESIDE, solids: [FLOOR, ahead(-5, 3, 1)] });
      expect(turnedBy(play(walled, aside(walled.start), [{}]).state)).toBeCloseTo(0);
    });
  });

  it('flies straight at a thing that is aimed at, whoever stands beside it', async () => {
    const both = await start({ objects: [brazier(0, -8)], monsters: [jaguar(0.9, -7)] });
    const aim = { aimYaw: Math.atan2(0.75, 7.5) };
    const { events } = play(both, raised(both.start), [aim, ...still(20)]);
    expect(landed(events)).toMatchObject([{ on: 'brazier' }]);
    // Even one that runs in just now does not draw it away.
    expect(play(both, raised(both.start), [aim]).state.projectiles[0]?.bend).toBe(0);
  });
});

describe('Force', () => {
  it('hurts, breaks off and pushes away what is in its cone', async () => {
    const game = await start({ monsters: [jaguar(0, -4)] });
    const { state, states, events } = play(game, raised(game.start, 'force'), [
      AT_MIDDLE,
      ...still(40),
    ]);
    expect(monsterOf(state)).toMatchObject({ health: HEALTH - 5, phase: 'stagger', shove: null });
    // Quickly at first, over 0.4 s, and not as if it walked.
    const places = states.map((one) => monsterOf(one).z);
    expect(new Set(places).size).toBe(SHOVE_TICKS + 1);
    expect(places[10]).toBeLessThan(-4.9);
    expect(state.monsters[0]?.z).toBeCloseTo(-6, 2);
    expect(states.every((one) => monsterOf(one).speed === 0)).toBe(true);
    // The dead lie where they fell.
    const shove = { yaw: 0, metres: 2, tick: 1, length: SHOVE_TICKS };
    const dead = { ...monsterOf(state), shove, phase: 'dead' as const, tick: 60, length: 60 };
    const lies = play(game, { ...state, monsters: [dead] }, still(20)).state;
    expect(monsterOf(lies).z).toBe(dead.z);
    expect(monsterOf(state).z).toBeLessThan(-5.5);
    expect(events.map((event) => event.type)).toEqual([
      ...['spell-cast', 'spell-landed', 'hit', 'reacted', 'monster-phase', 'reacted'],
    ]);
  });

  it('touches the one under the reticle once, and the dead not at all', async () => {
    const game = await start({ monsters: [{ ...jaguar(0, -4), y: 0.6 }] });
    expect(game.start.aim.on).toBe(null);
    const { state, events } = play(game, raised(game.start, 'force'), [AT_MIDDLE]);
    expect(state.aim.on).toBe('jaguar');
    expect(landed(events)).toHaveLength(1);
    expect(monsterOf(state).health).toBe(HEALTH - 5);
    const dead = { ...monsterOf(game.start), phase: 'dead' as const, tick: 60, length: 60 };
    const again = play(game, raised({ ...game.start, monsters: [dead] }, 'force'), [AT_MIDDLE]);
    expect(landed(again.events).filter(({ on }) => on !== null)).toEqual([]);
  });

  it('covers 8 m and 60 degrees, not what is behind a wall', async () => {
    const caught = async (x: number, z: number, level: Partial<Level> = {}): Promise<boolean> => {
      const game = await start({ monsters: [jaguar(x, z)], ...level });
      return play(game, raised(game.start, 'force'), [{}]).types.includes('hit');
    };
    const at = (metres: number, degrees: number): [number, number] => {
      const { x, z } = forwards((degrees * Math.PI) / 180);
      return [x * metres, z * metres];
    };
    expect(await caught(...at(8.4, 0))).toBe(true);
    expect(await caught(...at(8.6, 0))).toBe(false);
    expect(await caught(...at(6, 33))).toBe(true);
    expect(await caught(...at(6, 37))).toBe(false);
    expect(await caught(...at(2, 180))).toBe(false);
    expect(await caught(0, -4, { solids: [FLOOR, ahead(-2, 3, 0.5, 2)] })).toBe(false);
  });

  it('pushes nobody into a pit', async () => {
    const pit = await start({
      ...{ monsters: [jaguar(0, -4)], solids: [{ ...ahead(6, 1, 11), y: -1 }], fallBelow: -1 },
    });
    expect(
      monsterOf(play(pit, raised(pit.start, 'force'), [AT_MIDDLE, ...still(45)]).state).y,
    ).toBeCloseTo(0);
  });

  it('slides the block under the reticle by one cell, away from the player', async () => {
    const game = await start({ objects: [BLOCK] });
    const { states, state, events } = play(game, raised(game.start, 'force'), [
      AT_MIDDLE,
      ...still(30),
    ]);
    expect(landed(events)).toMatchObject([{ on: 'block', reacted: true }]);
    expect(objectOf(state, 'block')).toMatchObject({ z: -5, slidesTo: null, solid: true });
    // It glides instead of jumping.
    const places = states.map((one) => objectOf(one, 'block').z);
    expect(places[5]).toBeGreaterThan(-4.5);
    expect(new Set(places).size).toBe(19);
    // At the end of its groove it stays.
    const end = play(game, raised(state, 'force'), [AT_MIDDLE, ...still(40)]).state;
    expect(objectOf(end, 'block').z).toBe(-6);
    const more = play(game, raised(end, 'force'), [AT_MIDDLE, ...still(40)]);
    expect(objectOf(more.state, 'block').z).toBe(-6);
    // It is still the right spell.
    expect(landed(more.events)).toMatchObject([{ on: 'block', reacted: true }]);
  });

  it('slides no other block than that one, and none across its groove', async () => {
    const [left, right] = [-2.2, 2.2].map((x) => ({ ...BLOCK, id: `beside ${x}`, x }));
    if (!left || !right) throw new Error('Two of them');
    const game = await start({ objects: [BLOCK, left, right] });
    const { state } = play(game, raised(game.start, 'force'), [AT_MIDDLE, ...still(30)]);
    expect(state.objects.map(({ z }) => z)).toEqual([-5, -4, -4]);

    const across = await start({
      objects: [{ ...BLOCK, groove: { axis: 'x', from: -2, to: 2 } }],
    });
    const after = play(across, raised(across.start, 'force'), [AT_MIDDLE, ...still(30)]).state;
    expect(objectOf(after, 'block')).toMatchObject({ x: 0, z: -4 });
  });

  it('slides no block into another, even into one that is on its way', async () => {
    const other = { ...BLOCK, id: 'other', z: -5, y: 0 };
    const game = await start({ objects: [BLOCK, other] });
    const { state } = play(game, raised(game.start, 'force'), [AT_MIDDLE, ...still(30)]);
    expect(objectOf(state, 'block').z).toBe(-4);
    const objects = game.start.objects.map((object) =>
      object.id === 'other' ? { ...object, z: -6, slidesTo: -5 } : object,
    );
    const later = play(game, raised({ ...game.start, objects }, 'force'), [
      AT_MIDDLE,
      ...still(30),
    ]).state;
    expect(objectOf(later, 'block').z).toBe(-4);
    expect(objectOf(later, 'other').z).toBe(-5);
    // One that is just leaving is still there, too.
    const leaves = game.start.objects.map((object) =>
      object.id === 'other' ? { ...object, z: -5, slidesTo: -6 } : object,
    );
    const soon = play(game, raised({ ...game.start, objects: leaves }, 'force'), [
      AT_MIDDLE,
      ...still(30),
    ]).state;
    expect(objectOf(soon, 'block').z).toBe(-4);
  });

  it('slides a block over the place of what has burnt', async () => {
    const vines: LevelObject = {
      ...{ id: 'vines', kind: 'vines', ...box([-0.5, 0.5], [0, 2], [-5.7, -4.7]) },
    };
    const game = await start({ objects: [BLOCK, vines] });
    expect(
      objectOf(play(game, raised(game.start, 'force'), [AT_MIDDLE, ...still(30)]).state, 'block').z,
    ).toBe(-4);
    const objects = game.start.objects.map((object) =>
      object.id === 'vines' ? { ...object, burnt: true, solid: false } : object,
    );
    const { state } = play(game, raised({ ...game.start, objects }, 'force'), [
      AT_MIDDLE,
      ...still(30),
    ]);
    expect(objectOf(state, 'block').z).toBe(-5);
  });

  it('does not push a block that is on its way', async () => {
    const game = await start({ objects: [BLOCK] });
    const objects = game.start.objects.map((object) => ({ ...object, z: -4.4, slidesTo: -5 }));
    const { state } = play(game, raised({ ...game.start, objects }, 'force'), [
      AT_MIDDLE,
      ...still(40),
    ]);
    expect(objectOf(state, 'block').z).toBe(-5);
  });
});

describe('Frost', () => {
  it('slows a monster by half for 4 s', async () => {
    const game = await start({ monsters: [jaguar(0, -4)] });
    const { states, events } = play(game, raised(game.start, 'frost'), [AT_MIDDLE, ...still(241)]);
    expect(monsterOf(states[1] ?? game.start)).toMatchObject({ slowTicks: 240, pace: 0.5 });
    expect(monsterOf(states[240] ?? game.start).pace).toBe(0.5);
    expect(monsterOf(states[241] ?? game.start)).toMatchObject({ slowTicks: 0, pace: 1 });
    expect(only(events, 'wore-off')).toMatchObject([{ tick: 241, who: 'jaguar', did: 'slow' }]);
  });

  it('freezes traps for 8 s', async () => {
    const game = await start({ traps: [DARTS] });
    const { states, events } = play(game, raised(game.start, 'frost'), [AT_MIDDLE, ...still(480)]);
    expect(states[1]?.traps).toMatchObject([{ frozenTicks: 480 }]);
    expect(states[480]?.traps).toMatchObject([{ frozenTicks: 1 }]);
    expect(states[481]?.traps).toMatchObject([{ frozenTicks: 0 }]);
    expect(landed(events)).toMatchObject([{ on: 'darts', reacted: true }]);
  });
});

describe('a spell on its way', () => {
  it.each(['ember', 'force'] as const)('keeps its own reach when %s is chosen', async (chosen) => {
    const { reach } = SPELLS.frost.cone ?? { reach: 0 };
    for (const [away, lands] of [
      [reach - 1, true],
      [reach + 1.5, false],
    ] as const) {
      const game = await start({ traps: [{ ...DARTS, ...ahead(-away, 2, 0.1) }] });
      const from = withPlayer(raised(game.start, 'frost'), { spell: chosen });
      expect(from.player.spell).toBe(chosen);
      const { events } = play(game, from, [{ aimYaw: Math.atan2(0.6, away) }]);
      expect(landed(events).length > 0, `${away} m`).toBe(lands);
    }
  });
});

describe('the reticle', () => {
  it('tells of the chosen spell, also while another one is raised', async () => {
    const game = await start({ traps: [{ ...DARTS, ...ahead(-12, 2, 0.1) }] });
    const look = { aimYaw: Math.atan2(0.6, 12) };
    const inReach = (raises: 'ember' | 'frost', chosen: 'ember' | 'frost'): boolean => {
      const from = withPlayer(raised(game.start, raises), { spell: chosen });
      const early = withPlayer(from, {
        doing: from.player.doing && { ...from.player.doing, tick: 5 },
      });
      return play(game, early, [look]).state.aim.inReach;
    };
    expect(inReach('frost', 'ember')).toBe(true);
    expect(inReach('ember', 'frost')).toBe(false);
  });
});

describe('water', () => {
  const POOL: Partial<Level> = {
    solids: [
      { ...FLOOR, z: 20 - 1.5 },
      { ...FLOOR, z: -20 - 5 },
    ],
    objects: [{ id: 'pool', kind: 'water', ...box([-20, 20], [-3, -0.15], [-5, -1.5]) }],
    fallBelow: -1.5,
  };
  const frost = { aimPitch: -0.6 };
  const across = (ticks: number) => hold(ticks, { moveForward: 1 });

  it('is a pit until it is frozen, and then a way across for 12 s', async () => {
    const game = await start(POOL);
    expect(play(game, game.start, across(100)).types).toContain('fell');
    const { state, types } = play(game, raised(game.start, 'frost'), [frost, ...across(100)]);
    expect(types).not.toContain('fell');
    expect(state.player.z).toBeLessThan(-6);
    expect(objectOf(state, 'pool').frozenTicks).toBe(720 - 100);
  });

  it('drops who stands on it when it thaws, back to safe ground', async () => {
    const game = await start(POOL);
    const { events, state, states } = play(game, raised(game.start, 'frost'), [
      ...[frost, ...across(70)],
      ...still(730),
    ]);
    // It carries for exactly as long as it says.
    for (const one of states) {
      const { solid, frozenTicks } = objectOf(one, 'pool');
      expect(solid).toBe(frozenTicks > 0);
    }
    expect(events.slice(-3)).toMatchObject([
      { type: 'wore-off', who: 'pool', tick: 721 },
      { type: 'fell' },
      { type: 'returned', to: 'safe ground' },
    ]);
    // Never on the ice, and not at the edge of it.
    expect(state.player.z).toBeGreaterThan(-1.01);
    expect(state.player).toMatchObject({ health: 4, onGround: true });
  });

  it('does not turn solid around someone who sinks in it', async () => {
    const game = await start(POOL);
    const sinks = withPlayer(game.start, { z: -3, y: -0.5, onGround: false });
    const objects = sinks.objects.map((object) => ({ ...object, frozenTicks: 720 }));
    const { states, types } = play(game, { ...sinks, objects }, still(40));
    expect(types).toEqual(['fell', 'returned']);
    const fell = states.findIndex(({ player }) => player.health < 5);
    expect(objectOf(states[fell - 1] ?? game.start, 'pool').solid).toBe(false);
    expect(objectOf(states.at(-1) ?? game.start, 'pool').solid).toBe(true);
  });
});

describe('nothing turns solid on top of the player', () => {
  const STEP: LevelObject = {
    ...{ id: 'step', kind: 'step', hidden: true, ...box([-1, 1], [0, 0.35], [-1, 1]) },
  };

  it('a revealed step waits until its place is clear', async () => {
    const game = await start({ objects: [STEP], start: { x: 5, y: 0, z: 0, yaw: 0 } });
    const inside = withPlayer(game.start, { x: 0 });
    const { state } = play(game, inside, [press('sight'), ...still(20)]);
    expect(objectOf(state, 'step')).toMatchObject({ hidden: false, solid: false });
    const away = play(game, state, hold(40, { moveForward: 1 })).state;
    expect(objectOf(away, 'step').solid).toBe(true);
    expect(away.player.y).toBeCloseTo(0);
  });

  it('nor where the player would stand after a fall', async () => {
    const game = await start({ objects: [STEP], start: { x: 5, y: 0, z: 0, yaw: 0 } });
    const away = withPlayer(game.start, { safe: { x: 0, y: 0, z: 0, yaw: 0 } });
    const frozen = { ...away, player: { ...away.player, onGround: false, y: 2 } };
    const { states } = play(game, frozen, [press('sight'), ...still(30)]);
    const floats = states.filter(({ player }) => !player.onGround && player.safe.x === 0);
    expect(floats.some(({ objects: [step] }) => step?.hidden === false)).toBe(true);
    for (const one of floats) expect(objectOf(one, 'step').solid).toBe(false);
    expect(objectOf(states.at(-1) ?? away, 'step').solid).toBe(true);
  });

  it('a block waits for whoever stands in its way, and then goes on', async () => {
    const game = await start({ objects: [{ ...BLOCK, groove: { axis: 'z', from: -6, to: -1 } }] });
    const objects = game.start.objects.map((object) => ({ ...object, slidesTo: -3 }));
    const from = withPlayer({ ...game.start, objects }, { z: -2.7 });
    const waits = play(game, from, still(60)).state;
    const { z, slidesTo } = objectOf(waits, 'block');
    expect(z).toBeLessThan(-3);
    expect(slidesTo).toBe(-3);
    expect(waits.player.z).toBe(-2.7);
    const { state } = play(game, waits, hold(60, { moveForward: -1 }));
    expect(state.player.z).toBeGreaterThan(1);
    expect(objectOf(state, 'block')).toMatchObject({ z: -3, slidesTo: null });
  });

  it('a block does not wait for the dead', async () => {
    const game = await start({ objects: [BLOCK], monsters: [jaguar(0, -5)] });
    const objects = game.start.objects.map((object) => ({ ...object, slidesTo: -5 }));
    const lies = { ...monsterOf(game.start), phase: 'dead' as const, tick: 60, length: 60 };
    const alive = play(game, { ...game.start, objects }, still(40)).state;
    expect(objectOf(alive, 'block').z).toBeGreaterThan(-4.5);
    const { state } = play(game, { ...game.start, objects, monsters: [lies] }, still(40));
    expect(objectOf(state, 'block').z).toBe(-5);
  });
});

describe('the wrong spell', () => {
  it.each([
    ['ember', 'block', { objects: [BLOCK] }],
    ['frost', 'block', { objects: [BLOCK] }],
    ['force', 'brazier', { objects: [brazier(0, -4)] }],
    ['frost', 'brazier', { objects: [brazier(0, -4)] }],
    ['ember', 'darts', { traps: [DARTS] }],
    ['force', 'darts', { traps: [DARTS] }],
  ] as const)('%s fizzles on the %s and changes nothing', async (spell, on, level) => {
    const game = await start(level);
    const intents = [AT_MIDDLE, ...still(20)];
    const { state, events } = play(game, raised(game.start, spell), intents);
    expect(landed(events)).toMatchObject([{ on, reacted: false }]);
    expect(only(events, 'reacted')).toEqual([]);
    expect(state.objects).toEqual(game.start.objects);
  });
});

describe('the reticle', () => {
  const over = async (level: Partial<Level>, change = (state: GameState) => state) => {
    const game = await start(level);
    const { on, affectedBy } = play(game, change(game.start), [AT_MIDDLE]).state.aim;
    return { on, affectedBy };
  };

  it('knows what the thing under it reacts to', async () => {
    const lists = { objects: [BLOCK] };
    expect(await over(lists)).toEqual({ on: 'block', affectedBy: ['push'] });
    expect(await over({ traps: [DARTS] })).toEqual({ on: 'darts', affectedBy: ['freeze'] });
    expect(await over({ monsters: [{ ...jaguar(0, -4), y: 0.6 }] })).toEqual({
      ...{ on: 'jaguar', affectedBy: ['burn', 'push', 'freeze'] },
    });
    expect(await over({ solids: [FLOOR, ahead(-3, 4, 1)] })).toEqual({ on: null, affectedBy: [] });
    expect(await over({ objects: [{ ...BLOCK, hidden: true }] })).toEqual({
      ...{ on: null, affectedBy: [] },
    });
  });

  it('finds neither what has burnt nor the dead', async () => {
    const none = { on: null, affectedBy: [] };
    const vines = { objects: [{ ...brazier(0, -4), kind: 'vines' as const }] };
    expect((await over(vines)).on).toBe('brazier');
    const burns = (state: GameState): GameState => ({
      ...state,
      objects: state.objects.map((object) => ({ ...object, burnt: true })),
    });
    expect(await over(vines, burns)).toEqual(none);
    const dies = (state: GameState): GameState => ({
      ...state,
      monsters: state.monsters.map((monster) => ({ ...monster, phase: 'dead', length: 60 })),
    });
    expect(await over({ monsters: [{ ...jaguar(0, -4), y: 0.6 }] }, dies)).toEqual(none);
  });

  it('knows whether the chosen spell would touch it, which is what a cast then does', async () => {
    const game = await start({
      ...{ objects: [brazier(0, -9), brazier(3, -5, 'near')], traps: [{ ...DARTS, x: -4 }] },
      ...{ solids: [FLOOR, box([-9, -2], [0, 0.9], [-3, -2.8])], monsters: [jaguar(6, -4)] },
    });
    const wrong: unknown[] = [];
    const seen = new Set<string>();
    for (const spell of ['ember', 'force', 'frost'] as const) {
      for (let aimYaw = -1.2; aimYaw < 1.2; aimYaw += 0.04) {
        for (const aimPitch of [-0.4, -0.15, -0.1, -0.05]) {
          const look = { aimYaw, aimPitch };
          const from = play(game, withPlayer(game.start, { spell }), [look]).state;
          const { on, inReach } = from.aim;
          if (on === null) continue;
          const cast = play(game, raised(from, spell), hold(41, look));
          const touched = landed(cast.events).some((event) => 'on' in event && event.on === on);
          if (touched !== inReach) wrong.push({ spell, on, aimYaw, aimPitch, inReach });
          seen.add(`${spell} ${on} ${inReach}`);
        }
      }
    }
    expect(wrong).toEqual([]);
    // Too far away, and something low in front of the body that the camera looks over.
    for (const one of ['force brazier', 'frost jaguar', 'ember darts']) {
      expect(seen).toContain(`${one} false`);
    }
    for (const one of ['force jaguar', 'force near', 'frost darts']) {
      expect(seen).toContain(`${one} true`);
    }
  });

  it('aims with the look of the very tick in which the spell leaves', async () => {
    const wall = await start({ solids: [FLOOR, ahead(-10, 5, 1, 40)] });
    const { windup } = SPELLS.ember;
    const { state, events } = play(wall, wall.start, [
      press('cast'),
      ...still(windup - 1),
      { aimYaw: 0.6 },
    ]);
    const [cast] = only(events, 'spell-cast');
    if (cast?.type !== 'spell-cast') throw new Error('Nothing cast');
    expect(cast.to.x).toBeCloseTo(state.aim.x);
  });

  it('close to a wall sends a spell the way of the look, not across it', async () => {
    const wall = await start({ solids: [FLOOR, ahead(-0.6, 5, 1, 40)] });
    const { state } = play(wall, raised(wall.start), [{}]);
    const far = await start({ solids: [FLOOR, ahead(-3, 5, 1, 40)] });
    for (const one of [state, play(far, raised(far.start), [{}]).state]) {
      const { x = 9, z = 0 } = one.projectiles[0]?.velocity ?? {};
      expect(Math.abs(x)).toBeLessThan(-z);
    }
    expect(state.projectiles[0]?.velocity.x).toBeCloseTo(0);
  });
});

describe('hidden things give nothing away', () => {
  const STEP: LevelObject = {
    ...{ id: 'step', kind: 'step', hidden: true, ...box([-2, 2], [0, 0.35], [-4, -3]) },
  };
  /** Stands in a wall of the same stone. */
  const SECRET: LevelObject = { ...BLOCK, hidden: true };
  const WALLS = [
    FLOOR,
    box([-9, -0.5], [0, 3], [-4.5, -3.5]),
    box([0.5, 9], [0, 3], [-4.5, -3.5]),
    box([-0.5, 0.5], [2, 3], [-4.5, -3.5]),
  ];
  const PLAIN = [FLOOR, box([-9, 9], [0, 3], [-4.5, -3.5])];

  it.each(['ember', 'force', 'frost'] as const)(
    '%s says the same as on plain stone or bare floor',
    async (spell) => {
      const tells = async (level: Partial<Level>, aimPitch: number) => {
        const game = await start(level);
        const intents = [{ ...AT_MIDDLE, aimPitch }, ...still(40)];
        const { events, states } = play(game, raised(game.start, spell), intents);
        return { events, aims: states.map(({ aim }) => aim) };
      };
      const digits = (value: unknown): unknown =>
        JSON.parse(
          JSON.stringify(value, (_, it: unknown) =>
            typeof it === 'number' ? Math.round(it * 1e4) / 1e4 : it,
          ),
        );
      expect(digits(await tells({ solids: WALLS, objects: [SECRET] }, 0))).toEqual(
        digits(await tells({ solids: PLAIN }, 0)),
      );
      expect(digits(await tells({ objects: [STEP] }, -0.4))).toEqual(digits(await tells({}, -0.4)));
    },
  );
});

describe('Spirit Sight', () => {
  const STEP: LevelObject = {
    ...{ id: 'step', kind: 'step', hidden: true, ...box([-1, 1], [0, 0.35], [-8, -6]) },
  };

  it('shows hidden things for 5 s, when its ring reaches them', async () => {
    const game = await start({ objects: [STEP] });
    const { states, events } = play(game, game.start, [press('sight'), ...still(330)]);
    const [shown] = only(events, 'reacted');
    expect(shown).toMatchObject({ who: 'step', did: 'show', tick: 18 });
    expect(objectOf(states[17] ?? game.start, 'step').hidden).toBe(true);
    expect(objectOf(states[18] ?? game.start, 'step')).toMatchObject({
      hidden: false,
      solid: true,
    });
    expect(objectOf(states[317] ?? game.start, 'step').hidden).toBe(false);
    expect(objectOf(states[318] ?? game.start, 'step')).toMatchObject({
      hidden: true,
      solid: false,
    });
    expect(only(events, 'wore-off')).toMatchObject([{ tick: 318, did: 'show' }]);
    // The picture draws the ring from this.
    expect(states[18]?.pulse).toMatchObject({ z: 0, tick: 18, length: 36, reach: SIGHT_REACH });
    expect(states[37]?.pulse).toBeNull();
  });

  it('reaches 14 m from where it began, and costs no mana', async () => {
    const step = (id: string, z: number) => ({ ...STEP, id, z });
    const game = await start({
      objects: [
        { ...step('near', -13.9), x: -0.1 },
        { ...step('far', -14), x: 2.5 },
      ],
    });
    const walks = hold(60, { moveForward: 1 });
    const { state } = play(game, game.start, [press('sight'), ...walks]);
    expect(state.objects.map(({ hidden }) => hidden)).toEqual([false, true]);
    expect(state.player.mana).toBe(100);
  });

  it('can be used again after 6 s', async () => {
    const game = await start({});
    const tries = Array.from({ length: 400 }, (_, i) => (i % 20 === 0 ? press('sight') : {}));
    const { events } = play(game, game.start, tries);
    const pulses = only(events, 'sight-pulse').map(({ tick }) => tick);
    expect(pulses).toEqual([1, 1 + SIGHT_WAIT_TICKS]);
    expect(only(events, 'spell-refused')).toMatchObject(
      Array.from({ length: 18 }, () => ({ why: 'waiting' })),
    );
  });

  it('leaves a hidden block to be seen for good once it was moved', async () => {
    const game = await start({ objects: [{ ...BLOCK, hidden: true }] });
    const seen = play(game, game.start, [press('sight'), ...still(35)]).state;
    const { state } = play(game, raised(seen, 'force'), [AT_MIDDLE, ...still(400)]);
    expect(objectOf(state, 'block')).toMatchObject({ z: -5, hidden: false });
    const left = play(game, seen, still(400)).state;
    expect(objectOf(left, 'block').hidden).toBe(true);
  });

  it('leaves it to be seen even when it is moved in the last tick', async () => {
    const game = await start({ objects: [{ ...BLOCK, hidden: true }] });
    const { state } = play(game, game.start, [press('sight'), ...still(35)]);
    const last = state.objects.map((object) => ({ ...object, shownTicks: 1 }));
    // It is still seen when the reticle finds it, and hides in the tick in which it is pushed.
    const after = play(game, raised({ ...state, objects: last }, 'force'), [
      AT_MIDDLE,
      ...still(40),
    ]).state;
    const { z, hidden } = objectOf(after, 'block');
    expect(hidden).toBe(z === -4);
  });

  it('does nothing to what can be seen anyway', async () => {
    const game = await start({ objects: [BLOCK] });
    const { state, types } = play(game, game.start, [press('sight'), ...still(400)]);
    expect(types).toEqual(['sight-pulse']);
    expect(objectOf(state, 'block')).toMatchObject({ hidden: false, shownTicks: 0 });
  });
});

describe('mana', () => {
  let game: Game;
  beforeAll(async () => {
    game = await start({});
  });

  it('pays for each cast and comes back from 0.8 s after the last one', () => {
    const { states } = play(game, raised(game.start), still(121));
    const mana = states.map(({ player }) => player.mana);
    expect(mana[1]).toBe(88);
    expect(mana[MANA_WAIT_TICKS]).toBe(88);
    expect(mana[MANA_WAIT_TICKS + 1]).toBeCloseTo(88 + 1 / 3);
    expect(mana[MANA_WAIT_TICKS + 30]).toBe(98);
    expect(mana.at(-1)).toBe(100);
  });

  it.each(['ember', 'force', 'frost'] as const)('is refused when %s costs more', (spell) => {
    const { mana } = SPELLS[spell];
    const enough = withPlayer(game.start, {
      spell,
      mana,
      waits: { ...game.start.player.waits, mana: 99 },
    });
    expect(play(game, enough, [press('cast'), ...still(SPELLS[spell].windup)])).toMatchObject({
      types: expect.arrayContaining(['spell-cast']) as string[],
      state: { player: { mana: 0, doing: { spell } } },
    });
    const waits = { ...game.start.player.waits, mana: 10 };
    const less = withPlayer(game.start, { spell, mana: mana - 1, waits });
    const refused = play(game, less, [press('cast')]);
    expect(refused.events).toEqual([{ type: 'spell-refused', tick: 1, why: 'mana' }]);
    expect(refused.state.player).toMatchObject({ mana: mana - 1, doing: null });
  });

  it('is exactly enough again when it says so', () => {
    const waits = { ...game.start.player.waits };
    const { state } = play(game, withPlayer(game.start, { mana: 0, waits }), still(75));
    expect(state.player.mana).toBe(25);
  });
});

describe('the rows themselves', () => {
  it('give every spell something to do in a fight and in the world', () => {
    const elements = (rows: readonly Reaction[][]) => rows.flat().map(({ on }) => on);
    const inFights = elements(Object.values(MONSTERS).map(({ reactions }) => [...reactions]));
    const inTheWorld = elements(
      [...Object.values(OBJECTS), ...Object.values(TRAPS)].map(({ reactions }) => [...reactions]),
    );
    for (const { element } of Object.values(SPELLS)) {
      expect(inFights).toContain(element);
      expect(inTheWorld).toContain(element);
    }
  });
});
