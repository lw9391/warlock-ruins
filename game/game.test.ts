import { beforeAll, describe, expect, it } from 'vitest';
import { Game } from './game.ts';
import { IDLE, type Intent } from './intent.ts';
import type { Level } from './level.ts';
import { MONSTERS } from './monsters.ts';
import type { GameState } from './state.ts';
import { ahead, FLOOR, stairs, testLevel } from './test-level.ts';
import { play, press, still } from './test-play.ts';
import {
  CAMERA,
  DEATH_TICKS,
  MAX_HEALTH,
  ROLL_TICKS,
  RUN_SPEED,
  TICKS_PER_SECOND,
} from './tuning.ts';

/** Something of everything, close together. */
const LEVEL: Level = testLevel({
  solids: [FLOOR, ...stairs(-3, 0.3, 0.35, 3), { ...ahead(4, 3, 1), x: 3, width: 2 }],
  objects: [
    { ...ahead(3, 1, 1, 1), id: 'block', kind: 'block' },
    { ...ahead(2, 0.3, 1, 2), x: -3, id: 'step', kind: 'step', hidden: true },
  ],
  monsters: [
    {
      ...{ id: 'jaguar', kind: 'jaguar', x: 5, y: 0, z: -6, yaw: 0 },
      // The player starts outside, so nothing happens by itself.
      region: { minX: 2, maxX: 9, minZ: -9, maxZ: 9 },
    },
  ],
  shrines: [
    { ...ahead(8, 2, 1, 1), x: 6, id: 'shrine', stand: { x: 6, y: 0, z: 6, yaw: Math.PI } },
  ],
});

let game: Game;
beforeAll(async () => {
  game = await Game.create(LEVEL);
});

/** Runs, turns, climbs, pushes into things and presses keys. */
const BUSY = Array.from({ length: 900 }, (_, i): Partial<Intent> => ({
  moveForward: i % 90 < 70 ? 1 : 0,
  // Straight up the stairs first.
  moveRight: i < 70 ? 0 : Math.sin(i / 23),
  sprint: i % 130 > 60,
  aimYaw: i < 70 ? 0 : Math.sin(i / 61) * 4,
  aimPitch: Math.cos(i / 47),
  pressed: i % 31 === 0 ? ['roll', 'spell-2'] : i % 47 === 0 ? ['cast', 'spell-1'] : [],
}));

function freeze(value: unknown): void {
  if (typeof value !== 'object' || value === null || Object.isFrozen(value)) return;
  Object.freeze(value);
  Object.values(value).forEach(freeze);
}

describe('a step', () => {
  it('never changes the state it was given', () => {
    let state = game.start;
    for (const intent of BUSY) {
      freeze(state);
      state = game.step(state, { ...IDLE, ...intent }).state;
    }
    expect(state.tick).toBeGreaterThan(BUSY.length / 2);
  });

  it('gives the same result for the same state, whatever was played before', async () => {
    const first = play(game, game.start, BUSY);
    expect(first.states.some(({ player }) => player.y > 0.5)).toBe(true);
    // From the middle, in a world that has just seen the end, and in one that has seen nothing.
    const middle = first.states[400] ?? game.start;
    for (const other of [game, await Game.create(LEVEL)]) {
      const again = play(other, middle, BUSY.slice(400));
      expect(again.states).toEqual(first.states.slice(400));
      expect(again.events).toEqual(first.events.filter(({ tick }) => tick > middle.tick));
    }
  });

  it('does so with a jaguar on the hunt and a block on its way, too', async () => {
    const region = { minX: -9, maxX: 9, minZ: -9, maxZ: 9 };
    const lively: Level = {
      ...LEVEL,
      objects: [
        { ...ahead(3, 1, 1, 1), id: 'block', kind: 'block', groove: { axis: 'x', from: 0, to: 4 } },
      ],
      monsters: [{ id: 'jaguar', kind: 'jaguar', x: 5, y: 0, z: -6, yaw: 0, region }],
    };
    const used = await Game.create(lively);
    const player = { ...used.start.player, health: 1e6 };
    const objects = used.start.objects.map((object) => ({ ...object, slidesTo: 1 }));
    const first = play(used, { ...used.start, player, objects }, BUSY);
    expect(new Set(first.states.map(({ monsters: [one] }) => one?.x)).size).toBeGreaterThan(200);
    expect(first.state.objects[0]?.x).toBe(1);
    for (const middle of [5, 300, 600]) {
      const from = first.states[middle] ?? used.start;
      const again = play(await Game.create(lively), from, BUSY.slice(middle));
      expect(again.states).toEqual(first.states.slice(middle));
    }
  });

  it('looks at the world of the state it is given, not at that of the last one', () => {
    const inTheWay: GameState = {
      ...game.start,
      objects: game.start.objects.map((object) =>
        object.id === 'block' ? { ...object, x: 0, z: -1.5 } : object,
      ),
    };
    const north = Array.from({ length: 30 }, () => ({ moveForward: 1 }));
    const [last] = play(game, inTheWay, north).states.slice(-1);
    expect(last?.player.z).toBeGreaterThan(-1);
    // One step each, in turns.
    const [free, blocked] = [{ ...game.start }, last ?? inTheWay];
    for (let i = 0; i < 3; i++) {
      expect(play(game, free, [{ moveForward: 1 }]).state.player.speed).toBeCloseTo(RUN_SPEED);
      expect(play(game, blocked, [{ moveForward: 1 }]).state.player.speed).toBe(0);
    }
  });

  it('is not told apart from one with a state that was sent as text', () => {
    const { state } = play(game, game.start, BUSY.slice(0, 200));
    const sent = JSON.parse(JSON.stringify(state)) as GameState;
    expect(sent).toEqual(state);
    expect(play(game, sent, BUSY.slice(200, 300)).state).toEqual(
      play(game, state, BUSY.slice(200, 300)).state,
    );
  });

  it('does not take a state from another level', async () => {
    const other = await Game.create(testLevel());
    expect(() => game.step(other.start, IDLE)).toThrow(/does not fit/);
  });
});

const PILLAR = { ...ahead(-3, 2, 1, 1), kind: 'brazier' as const };

describe('a level', () => {
  it('may not call two things the same', async () => {
    const twice = { ...ahead(3, 1, 1), id: 'block', kind: 'block' as const };
    await expect(Game.create(testLevel({ objects: [twice, twice] }))).rejects.toThrow(/block/);
  });

  it.each([
    [
      /called "a"/,
      {
        objects: [
          { ...PILLAR, id: 'a' },
          { ...PILLAR, id: 'a', x: 5 },
        ],
      },
    ],
    [/could ever reveal/, { objects: [{ ...PILLAR, id: 'a', hidden: true }] }],
    [
      /same place/,
      {
        objects: [
          { ...PILLAR, id: 'a' },
          { ...PILLAR, id: 'b', x: 0.9 },
        ],
      },
    ],
    [/inside of stone/, { objects: [{ ...PILLAR, id: 'a', y: -0.1 }] }],
    [/come back inside/, { start: { x: 0, y: -0.1, z: 0, yaw: 0 } }],
    [/come back inside/, { objects: [{ ...PILLAR, id: 'a', z: 0.7 }] }],
    [
      /come back inside/,
      { shrines: [{ ...ahead(-3, 2, 1, 1), id: 'a', stand: { x: 0, y: 0, z: -3.9, yaw: 0 } }] },
    ],
  ] satisfies [RegExp, Partial<Level>][])('is refused with a mistake: %s', async (why, level) => {
    await expect(Game.create(testLevel(level))).rejects.toThrow(why);
  });

  it('starts as its data says', () => {
    const { objects, monsters, player, shrine } = game.start;
    expect(objects.map(({ id, hidden }) => [id, hidden])).toEqual([
      ['block', false],
      ['step', true],
    ]);
    expect(monsters).toMatchObject([
      { id: 'jaguar', x: 5, z: -6, phase: 'idle', health: MONSTERS.jaguar.health },
    ]);
    expect(player).toMatchObject({ health: 5, mana: 100, healCharges: 2, spell: 'ember' });
    expect(shrine).toBeNull();
  });
});

describe('presses', () => {
  it('are used in the order they were made', () => {
    const { state, events } = play(game, game.start, [press('spell-2', 'spell-3', 'spell-1')]);
    expect(events).toMatchObject([{ spell: 'force' }, { spell: 'frost' }, { spell: 'ember' }]);
    expect(state.player).toMatchObject({ spell: 'ember', previousSpell: 'frost' });
  });

  it('go back to the previous spell and forth', () => {
    const { events } = play(game, game.start, [
      press('spell-3'),
      press('spell-previous'),
      press('spell-previous'),
    ]);
    expect(events).toMatchObject([{ spell: 'frost' }, { spell: 'ember' }, { spell: 'frost' }]);
  });

  it('of the chosen spell change nothing', () => {
    expect(play(game, game.start, [press('spell-1')]).events).toEqual([]);
  });

  it('begin something that lasts as long as it says, from its first tick to its last', () => {
    const { states, events } = play(game, game.start, [press('roll'), ...still(ROLL_TICKS)]);
    const ticks = states.map(({ player }) => player.doing?.tick);
    expect(ticks).toEqual([
      undefined,
      ...Array.from({ length: ROLL_TICKS }, (_, i) => i + 1),
      undefined,
    ]);
    expect(states[1]?.player.doing).toMatchObject({ kind: 'roll', length: ROLL_TICKS });
    expect(events).toMatchObject([{ type: 'rolled', tick: 1 }]);
  });
});

describe('hit-stop', () => {
  const frozen = (): GameState => ({ ...game.start, tick: 10, hitStop: 3 });

  it('holds the world and the tick count still, but not the camera', () => {
    const intents = Array.from({ length: 3 }, () => ({ moveForward: 1, aimYaw: 1 }));
    const { state } = play(game, frozen(), intents);
    expect(state).toMatchObject({ tick: 10, hitStop: 0, camera: { yaw: 1 } });
    expect(state.player).toEqual(game.start.player);
    expect(state.monsters).toEqual(game.start.monsters);
    expect(play(game, state, intents).state.tick).toBe(13);
  });

  it('keeps a press and uses it once, on the first tick after it', () => {
    const { events } = play(game, frozen(), [
      press('spell-2'),
      {},
      press('spell-previous'),
      press('spell-3'),
      ...still(3),
    ]);
    expect(events).toMatchObject([
      { tick: 11, spell: 'force' },
      { tick: 11, spell: 'ember' },
      { tick: 11, spell: 'frost' },
    ]);
  });
});

describe('the camera and the reticle in the state', () => {
  it('belong to where the player is after the tick', () => {
    const { state } = play(
      game,
      game.start,
      Array.from({ length: 30 }, () => ({ moveForward: 1, aimPitch: -0.2 })),
    );
    const { camera, player } = state;
    expect(camera.pitch).toBe(-0.2);
    const behind = Math.cos(0.2) * camera.distance;
    expect(camera.z - player.z).toBeCloseTo(behind);
    expect(camera.x - player.x).toBeCloseTo(CAMERA.right);
  });
});

describe('the camera on stairs', () => {
  it('goes up and down softly, and is level again soon after', async () => {
    const steps = await Game.create(testLevel({ solids: [FLOOR, ...stairs(-2, 0.38, 0.4, 5)] }));
    const north = Array.from({ length: 100 }, () => ({ moveForward: 1 }));
    const up = play(steps, steps.start, north);
    const south = Array.from({ length: 160 }, () => ({ moveForward: -1 }));
    const down = play(steps, up.state, south);
    for (const states of [up.states, down.states]) {
      const highs = (of: (state: GameState) => number): number =>
        Math.max(...states.slice(1).map((one, i) => Math.abs(of(one) - of(states[i] ?? one))));
      expect(highs(({ player }) => player.y)).toBeCloseTo(0.38);
      expect(highs(({ camera }) => camera.y)).toBeLessThan(0.16);
      const { camera, player } = states.at(-1) ?? steps.start;
      expect(camera.feetY).toBe(player.y);
    }
  });

  it('does not fly behind somebody who was put somewhere else', async () => {
    const pit = await Game.create(
      testLevel({ solids: [{ ...ahead(8, 1, 10), y: -1 }], fallBelow: -3 }),
    );
    const north = Array.from({ length: 90 }, () => ({ moveForward: 1 }));
    const { states, events } = play(pit, pit.start, north);
    const back = states[events.find(({ type }) => type === 'returned')?.tick ?? 0];
    expect(back?.camera.feetY).toBe(0);
  });
});

describe('shrines and death', () => {
  const beside = (state: GameState): GameState => ({
    ...state,
    player: { ...state.player, x: 6, z: 6, health: 1, mana: 3, healCharges: 0, spell: 'frost' },
    monsters: state.monsters.map((monster) => ({ ...monster, health: 3, x: 7 })),
  });

  it('resting refills everything and brings the monsters back', () => {
    const { state, events } = play(game, beside(game.start), [press('use')]);
    expect(events).toEqual([{ type: 'rested', tick: 1, shrine: 'shrine' }]);
    expect(state).toMatchObject({ tick: 1, shrine: 'shrine' });
    expect(state.player).toMatchObject({ health: 5, mana: 100, healCharges: 2, x: 6, z: 6 });
    expect(state.player.spell).toBe('frost');
    expect(state.monsters).toMatchObject([{ health: MONSTERS.jaguar.health, x: 5 }]);
  });

  it('needs a shrine within reach', () => {
    expect(play(game, game.start, [press('use')]).events).toEqual([]);
  });

  it('leads back to the last shrine within 2 seconds, rested', async () => {
    const shrines = [{ ...ahead(3, 1, 1, 1), x: 1, id: 'last', stand: LEVEL.start }];
    const pit = await Game.create(
      testLevel({ solids: [{ ...ahead(8, 1, 10), y: -1 }], shrines, fallBelow: -1 }),
    );
    const from: GameState = {
      ...pit.start,
      shrine: 'last',
      player: { ...pit.start.player, health: 1, mana: 0 },
    };
    const north = Array.from({ length: 200 }, () => ({ moveForward: 1 }));
    const { states, events } = play(pit, from, north);
    const [fell, died, returned] = events;
    expect([fell?.type, died?.type, returned?.type]).toEqual(['fell', 'died', 'returned']);
    const [from_, to] = [died?.tick ?? 0, returned?.tick ?? 0];
    expect(to - from_).toBe(DEATH_TICKS);
    expect(to - from_).toBeLessThanOrEqual(2 * TICKS_PER_SECOND);
    expect(states[to - 1]?.player).toMatchObject({ health: 0, doing: { kind: 'die' } });
    // Nothing moves the player meanwhile.
    expect(states[to - 1]?.player.z).toBe(states[from_]?.player.z);
    expect(states[to]?.player).toMatchObject({ health: MAX_HEALTH, mana: 100, doing: null, z: 0 });
    expect(states[to + 1]?.player.speed).toBeCloseTo(RUN_SPEED);
  });
});
