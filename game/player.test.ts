import { describe, expect, it } from 'vitest';
import { Game } from './game.ts';
import { IDLE, type Intent } from './intent.ts';
import type { Level, LevelObject } from './level.ts';
import type { GameState, ObjectState } from './state.ts';
import { ahead, FLOOR, stairs, testLevel } from './test-level.ts';
import {
  GRAVITY,
  MAX_HEALTH,
  PLAYER_HEIGHT,
  PLAYER_RADIUS,
  RUN_SPEED,
  SAFE_MARGIN,
  SPRINT_SPEED,
  STEP_HEIGHT,
  TICKS_PER_SECOND,
} from './tuning.ts';

const NORTH: Partial<Intent> = { moveForward: 1 };

/** Plays the same intent for some ticks and returns every state, the first one included. */
async function walk(
  level: Partial<Level>,
  intent: Partial<Intent>,
  ticks: number,
  from: (start: GameState) => GameState = (start) => start,
) {
  const game = await Game.create(testLevel(level));
  const states = [from(game.start)];
  for (let i = 0; i < ticks; i++) {
    states.push(game.step(states[i] ?? game.start, { ...IDLE, ...intent }).state);
  }
  const players = states.map(({ player }) => player);
  const end = players.at(-1);
  if (!end) throw new Error('There is always a first state');
  return { states, players, end };
}

const place =
  (at: Partial<GameState['player']>) =>
  (state: GameState): GameState => ({ ...state, player: { ...state.player, ...at } });

describe('on flat ground', () => {
  const second = async (intent: Partial<Intent>) => (await walk({}, intent, TICKS_PER_SECOND)).end;

  it('covers the run and sprint speeds in one second', async () => {
    expect((await second(NORTH)).z).toBeCloseTo(-RUN_SPEED);
    expect((await second({ ...NORTH, sprint: true })).z).toBeCloseTo(-SPRINT_SPEED);
    expect((await second(NORTH)).speed).toBeCloseTo(RUN_SPEED);
  });

  it('is not faster on a diagonal', async () => {
    const { x, z } = await second({ moveForward: 1, moveRight: 1 });
    expect(Math.hypot(x, z)).toBeCloseTo(RUN_SPEED);
    expect(x).toBeGreaterThan(0);
    expect(z).toBeLessThan(0);
  });

  it('is slower with a half-pressed stick', async () => {
    expect((await second({ moveForward: 0.5 })).z).toBeCloseTo(-RUN_SPEED / 2);
  });

  it('moves relative to the aim direction', async () => {
    const left = await second({ moveForward: 1, aimYaw: Math.PI / 2 });
    expect(left.x).toBeCloseTo(-RUN_SPEED);
    expect(left.z).toBeCloseTo(0);
  });

  it('stands completely still without a wish to move', async () => {
    const { players } = await walk({}, {}, 30);
    expect(players[30]).toEqual(players[1]);
    expect(players[30]).toMatchObject({ x: 0, z: 0, speed: 0, onGround: true });
  });

  it('does not stumble where two floors meet', async () => {
    const tiles = Array.from({ length: 30 }, (_, i) => ({ ...ahead(5 - i, 1, 1), y: -1 }));
    const { players } = await walk({ solids: tiles }, { ...NORTH, sprint: true }, 90);
    for (const { speed } of players.slice(1)) expect(speed).toBeGreaterThan(SPRINT_SPEED - 0.1);
  });
});

describe('steps and stairs', () => {
  const RISES = [0.2, 0.3, 0.38] as const;
  const SPEEDS = [
    ['running', false],
    ['sprinting', true],
  ] as const;

  for (const rise of RISES) {
    for (const [how, sprint] of SPEEDS) {
      const solids = [FLOOR, ...stairs(-2, rise, 0.35, 4)];
      const speed = sprint ? SPRINT_SPEED : RUN_SPEED;

      it(`climbs steps of ${rise} m ${how}, without slowing down`, async () => {
        const { players, end } = await walk({ solids }, { ...NORTH, sprint }, 60);
        expect(end.y).toBeCloseTo(rise * 4);
        expect(end.z).toBeCloseTo(-speed, 1);
        expect(players.every(({ onGround }) => onGround)).toBe(true);
      });

      it(`goes down steps of ${rise} m ${how}, without taking off`, async () => {
        const top = place({ y: rise * 4, z: -5 });
        const south = { moveForward: -1, sprint };
        const { players, end } = await walk({ solids }, south, 60, top);
        expect(end.y).toBeCloseTo(0);
        expect(end.z).toBeCloseTo(speed - 5, 1);
        expect(players.every(({ onGround }) => onGround)).toBe(true);
      });
    }

    it(`climbs steps of ${rise} m at a slant`, async () => {
      const solids = [FLOOR, ...stairs(-2, rise, 0.35, 4)];
      const { end } = await walk({ solids }, { moveForward: 1, moveRight: 0.4 }, 70);
      expect(end.y).toBeCloseTo(rise * 4);
    });
  }

  it.each([0.4, 0.45, 1.2])('is blocked by a step of %s m', async (height) => {
    for (const sprint of [false, true]) {
      const solids = [FLOOR, ahead(-2, height, 6)];
      const { end } = await walk({ solids }, { ...NORTH, sprint }, 90);
      expect(end.y).toBeCloseTo(0);
      expect(end.z).toBeCloseTo(-2 + PLAYER_RADIUS, 1);
      expect(end.speed).toBe(0);
    }
  });

  it('does not climb where there is no room for the head', async () => {
    const beam = { ...ahead(-2, 1, 6), y: PLAYER_HEIGHT + 0.2 };
    const low = [FLOOR, ahead(-2, 0.3, 6), beam];
    expect((await walk({ solids: low }, NORTH, 60)).end.z).toBeGreaterThan(-2);
    // The body is lifted a whole step before it goes on, so a doorway needs that much.
    const enough = [FLOOR, ahead(-2, 0.3, 6), { ...beam, y: PLAYER_HEIGHT + STEP_HEIGHT + 0.03 }];
    expect((await walk({ solids: enough }, NORTH, 60)).end.y).toBeCloseTo(0.3);
  });
});

describe('slopes', () => {
  const ramp = (degrees: number) => {
    const height = 3 * Math.tan((degrees * Math.PI) / 180);
    return [FLOOR, { ...ahead(-2, height, 3), risesTo: 'north' as const }, ahead(-5, height, 10)];
  };

  it.each([15, 25, 35])('a ramp of %s° is walked up and down at full speed', async (degrees) => {
    const solids = ramp(degrees);
    const top = 3 * Math.tan((degrees * Math.PI) / 180);
    const up = await walk({ solids }, NORTH, 90);
    expect(up.end.y).toBeCloseTo(top);
    expect(up.end.z).toBeCloseTo(-7.5, 1);
    const south = { moveForward: -1, sprint: true };
    const down = await walk({ solids }, south, 60, place({ y: top, z: -6 }));
    expect(down.end.y).toBeCloseTo(0);
    expect(down.end.z).toBeCloseTo(1, 1);
    expect([...up.players, ...down.players].every(({ onGround }) => onGround)).toBe(true);
  });

  it('a slope of 60° is a wall', async () => {
    const { end } = await walk({ solids: ramp(60) }, { ...NORTH, sprint: true }, 90);
    expect(end.y).toBeLessThan(STEP_HEIGHT);
  });

  it('draws the feet on the ramp, and not at the height of the uphill edge', async () => {
    const { players } = await walk({ solids: ramp(25) }, NORTH, 42);
    const { y, feetY, z } = players.at(-1) ?? { y: 0, feetY: 0, z: 0 };
    const floor = (-2 - z) * Math.tan((25 * Math.PI) / 180);
    expect(z).toBeCloseTo(-3.5, 1);
    expect(feetY).toBeCloseTo(floor, 2);
    expect(y - feetY).toBeGreaterThan(0.1);
  });
});

describe('walls', () => {
  it('stop the player, however long they push', async () => {
    const solids = [FLOOR, ahead(-2, 3, 0.2, 40)];
    const { end } = await walk({ solids }, { ...NORTH, sprint: true }, 300);
    expect(end.z).toBeCloseTo(-2 + PLAYER_RADIUS, 1);
    expect(end.speed).toBe(0);
  });

  it('let the player slide along them', async () => {
    const solids = [FLOOR, ahead(-1, 3, 1, 40)];
    const { end } = await walk({ solids }, { moveForward: 1, moveRight: 1 }, 90);
    expect(end.x).toBeGreaterThan(4.5);
    expect(end.z).toBeGreaterThan(-1);
  });
});

describe('falling', () => {
  /** Floor that ends at z = -2, with another one 2 m further down. */
  const cliff = [
    { ...ahead(8, 1, 10), y: -1 },
    { ...ahead(-2, 1, 20), y: -3 },
  ];

  it('takes time, gets faster and ends on the floor below', async () => {
    const { players, end } = await walk({ solids: cliff }, NORTH, 90);
    const fallen = players.filter(({ onGround }) => !onGround);
    // 2 m at 20 m/s²: 0.45 s.
    expect(fallen.length).toBeGreaterThanOrEqual(25);
    expect(fallen.length).toBeLessThanOrEqual(28);
    expect(fallen.at(-1)?.fallSpeed).toBeCloseTo(Math.sqrt(2 * GRAVITY * 2), 0);
    expect(end).toMatchObject({ onGround: true, fallSpeed: 0, health: MAX_HEALTH });
    expect(end.y).toBeCloseTo(-2);
  });

  it('is as fast as GRAVITY says', async () => {
    const { players } = await walk({ solids: [], fallBelow: -99 }, {}, 60);
    expect(GRAVITY).toBe(20);
    expect(players[60]?.fallSpeed).toBeCloseTo(20 * (59 / 60), 5);
    expect(players[60]?.y).toBeCloseTo((-20 * 59 * 60) / 2 / 3600, 5);
  });

  it('does not pass through a thin floor, even from high up', async () => {
    const thin = [{ ...FLOOR, y: -0.05, height: 0.05 }];
    const { end } = await walk({ solids: thin }, {}, 240, place({ y: 60, onGround: false }));
    expect(end.y).toBeCloseTo(0);
  });

  it('into a pit costs 1 health and leads back to safe ground', async () => {
    const solids = [{ ...ahead(8, 1, 10), y: -1 }];
    const game = await Game.create(testLevel({ solids }));
    let state = game.start;
    const seen: string[] = [];
    // Stops pressing on the way back, or the player runs in again.
    for (let i = 0; i < 90 && !seen.includes('returned'); i++) {
      const result = game.step(state, { ...IDLE, ...NORTH });
      seen.push(...result.events.map(({ type }) => type));
      state = result.state;
    }
    expect(seen).toEqual(['fell', 'returned']);
    expect(state.player).toMatchObject({ onGround: true, health: MAX_HEALTH - 1, speed: 0 });
    // Whole ticks: at most one step before the margin.
    expect(state.player.z).toBeGreaterThan(-2 + SAFE_MARGIN - 0.01);
    expect(state.player.z).toBeLessThan(-2 + SAFE_MARGIN + RUN_SPEED / TICKS_PER_SECOND + 0.01);
    expect(state.player.y).toBeCloseTo(0);
  });
});

describe('safe ground', () => {
  const safeAfter = async (level: Partial<Level>, from?: (start: GameState) => GameState) => {
    const { end } = await walk(level, NORTH, 60, from);
    // It got as far as the unsafe part, and stands on it.
    expect(end.z).toBeCloseTo(-RUN_SPEED);
    expect(end.onGround).toBe(true);
    return end.safe.z;
  };
  const split = (rest: Level['solids']) => [{ ...ahead(8, 1, 10), y: -1 }, ...rest];

  it('is where the player last stood', async () => {
    expect(await safeAfter({})).toBeCloseTo(-RUN_SPEED);
  });

  it('is not floor with a trap', async () => {
    const trap = { ...ahead(-2, 1, 10), y: -1, unsafe: true as const };
    const safe = await safeAfter({ solids: split([trap]) });
    expect(Math.abs(safe + 1.5)).toBeLessThan(0.1);
  });

  it('is not ice', async () => {
    const pool: LevelObject = { ...ahead(-2, 2, 10), y: -2, id: 'pool', kind: 'water' };
    const freeze = (start: GameState) => change(start, 'pool', { frozenTicks: 600 });
    const safe = await safeAfter({ solids: split([]), objects: [pool] }, freeze);
    expect(Math.abs(safe + 1.5)).toBeLessThan(0.1);
  });
});

/** The state with something about one object changed. */
function change(state: GameState, id: string, to: Partial<ObjectState>): GameState {
  return {
    ...state,
    objects: state.objects.map((object) => (object.id === id ? { ...object, ...to } : object)),
  };
}

describe('what can change stands where the state has it', () => {
  const thing = (kind: LevelObject['kind'], height: number, more: Partial<LevelObject> = {}) => ({
    objects: [{ ...ahead(-2, height, 1), id: 'it', kind, ...more }],
  });
  const northWith = async (level: Partial<Level>, to: Partial<ObjectState>) =>
    (await walk(level, NORTH, 60, (start) => change(start, 'it', to))).end.z;

  it('dry vines block the way until they have burnt', async () => {
    expect(await northWith(thing('vines', 3), {})).toBeGreaterThan(-2);
    expect(await northWith(thing('vines', 3), { burnt: true })).toBeCloseTo(-RUN_SPEED);
  });

  it('a block is only where it was pushed to', async () => {
    expect(await northWith(thing('block', 1), {})).toBeGreaterThan(-2);
    expect(await northWith(thing('block', 1), { x: 6 })).toBeCloseTo(-RUN_SPEED);
    expect(await northWith(thing('block', 1), { z: -3.5 })).toBeCloseTo(-2.7, 1);
    expect(await northWith(thing('block', 1, { x: 15 }), { x: 0 })).toBeGreaterThan(-2);
  });

  it('a hidden step carries nobody until it is shown', async () => {
    const step = thing('step', 0.3, { hidden: true });
    const highest = async (hidden: boolean) => {
      const { players } = await walk(step, NORTH, 60, (start) => change(start, 'it', { hidden }));
      return Math.max(...players.map(({ y }) => y));
    };
    expect(await highest(true)).toBeCloseTo(0);
    expect(await highest(false)).toBeCloseTo(0.3);
  });

  it('water carries the player only while it is frozen', async () => {
    const level = {
      solids: [{ ...ahead(8, 1, 10), y: -1 }],
      objects: [{ ...ahead(-2, 2, 10), y: -2.1, id: 'it', kind: 'water' as const }],
    };
    const { players } = await walk(level, NORTH, 60);
    expect(Math.min(...players.map(({ y }) => y))).toBeLessThan(-1);
    const frozen = await walk(level, NORTH, 60, (start) =>
      change(start, 'it', { frozenTicks: 600 }),
    );
    expect(frozen.end.y).toBeCloseTo(-0.1);
    expect(frozen.players.every(({ onGround }) => onGround)).toBe(true);
  });
});
