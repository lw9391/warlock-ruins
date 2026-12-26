import { beforeAll, describe, expect, it } from 'vitest';
import { Game } from '../game/game.ts';
import { IDLE, type Action, type Intent } from '../game/intent.ts';
import type { Area, Box, Point, Standing } from '../game/shapes.ts';
import type { GameState } from '../game/state.ts';
import { aimAt, hold, play, press, still } from '../game/test-play.ts';
import { AIM_REACH, CAMERA, STEP_HEIGHT, TICKS_PER_SECOND } from '../game/tuning.ts';
import { GREY_ROOM } from '../levels/grey-room.ts';
import { TICK_SECONDS } from '../render/blend.ts';
import { EVERYWHERE, insideStone } from './inside-stone.ts';

let game: Game;
/** The room without its dangers, since this is about stone. */
let start: GameState;
beforeAll(async () => {
  game = await Game.create(GREY_ROOM);
  start = {
    ...game.start,
    monsters: game.start.monsters.map((monster) => ({ ...monster, phase: 'dead' })),
    traps: game.start.traps.map((trap) => ({ ...trap, frozenTicks: 1e6 })),
  };
});

const objectBox = (id: string): Box => {
  const box = GREY_ROOM.objects.find((object) => object.id === id);
  if (!box) throw new Error(`No "${id}"`);
  return box;
};

/** Runs to one place after another, as someone would who only looks where they go. */
function runTo(places: readonly (readonly [x: number, z: number])[], from = start) {
  const states = [from];
  let state = from;
  for (const [x, z] of places) {
    for (let i = 0; Math.hypot(x - state.player.x, z - state.player.z) > 0.15; i++) {
      if (i > 600) {
        const { player } = state;
        throw new Error(`No way to ${x}, ${z}: stuck at ${player.x}, ${player.y}, ${player.z}`);
      }
      const aimYaw = Math.atan2(state.player.x - x, state.player.z - z);
      state = game.step(state, { ...IDLE, moveForward: 1, aimYaw }).state;
      states.push(state);
    }
  }
  return { states, player: state.player };
}

describe('the grey room can be walked', () => {
  it.each([
    ['the fight', [[0, -8]], 0],
    [
      'the terrace by stairs of 0.2 m',
      [
        [7, 7.2],
        [12, 7.2],
      ],
      1.2,
    ],
    [
      'the terrace by stairs of 0.3 m',
      [
        [7, 3.7],
        [12, 3.7],
      ],
      1.2,
    ],
    [
      'the terrace by the ramp',
      [
        [5, -0.2],
        [12, -0.2],
      ],
      1.2,
    ],
    [
      'the higher terrace by stairs of 0.38 m',
      [
        [7, -3.7],
        [12, -3.7],
      ],
      1.52,
    ],
    [
      'from one height of the terrace to the other',
      [
        [7, 3.7],
        [12, 3.7],
        [12, -5],
      ],
      1.52,
    ],
    [
      'the corridor, as far as the vines',
      [
        [-12.7, 9],
        [-12.7, -3],
      ],
      0,
    ],
    [
      'the block',
      [
        [-6, -6],
        [-6, -14.5],
        [-8, -14.5],
      ],
      0,
    ],
    [
      'the pool',
      [
        [6.5, -8],
        [11, -11],
      ],
      0,
    ],
  ] as const)('to %s', (_name, way, height) => {
    const { player, states } = runTo(way);
    expect(player.y).toBeCloseTo(height);
    expect(states.at(-1)?.player.health).toBe(5);
  });

  it.each([
    [
      'the lower ledge',
      [
        [-9, -6],
        [-7, -14],
        [-12, -15],
        [-12, -19],
      ],
    ],
    [
      'the higher ledge',
      [
        [-5, -6],
        [-1, -18],
      ],
    ],
    [
      'the terrace, except by its stairs',
      [
        [5, 1.8],
        [12, 1.8],
      ],
    ],
    [
      'the way through the vines',
      [
        [-12.7, 9],
        [-12.7, -6],
      ],
    ],
  ] as const)('but not to %s', (_name, way) => {
    expect(() => runTo(way)).toThrow(/stuck/);
  });

  it('the hidden step leads to the higher ledge once it is shown', () => {
    const shown: GameState = {
      ...start,
      objects: start.objects.map((object) =>
        object.id === 'hidden-step' ? { ...object, hidden: false } : object,
      ),
    };
    const { player } = runTo(
      [
        [-5, -6],
        [-1, -14],
        [-1, -18],
      ],
      shown,
    );
    expect(player.y).toBeCloseTo(0.7);
  });

  it('the pit and the pool lead back to safe ground', () => {
    for (const [x, z] of [
      [-10, -10],
      [11, -15],
    ] as const) {
      const state = {
        ...start,
        player: { ...start.player, x, z, onGround: false },
      };
      let result = game.step(state, IDLE);
      for (let i = 0; i < 90 && result.events.length === 0; i++) {
        result = game.step(result.state, IDLE);
      }
      expect(result.events.map(({ type }) => type)).toEqual(['fell', 'returned']);
      expect(result.state.player).toMatchObject({ health: 4, ...start.player.safe });
    }
  });
});

describe('the data of the grey room', () => {
  const near = (a: Standing, b: Point): boolean => Math.hypot(a.x - b.x, a.z - b.z) < 0.01;

  it('puts the player and the monsters on safe floor', () => {
    const places = [
      GREY_ROOM.start,
      ...GREY_ROOM.shrines.map(({ stand }) => stand),
      ...GREY_ROOM.monsters,
    ];
    for (const { x, y, z, yaw } of places) {
      const player = { ...start.player, x, y, z, yaw, safe: { x: 99, y: 0, z: 0, yaw: 0 } };
      const { state } = game.step({ ...start, player }, IDLE);
      expect(near(state.player.safe, { x, y, z }), `${x}, ${z}`).toBe(true);
    }
  });

  it('keeps gaps that need a spell at least 3 m wide, and ice level with both banks', () => {
    const pool = objectBox('pool');
    expect(Math.min(pool.width, pool.depth)).toBeGreaterThanOrEqual(3);
    expect(Math.abs(pool.y + pool.height)).toBeLessThanOrEqual(STEP_HEIGHT);
  });

  it('gives the jaguar more room than its pounce needs', () => {
    const { minX, maxX, minZ, maxZ }: Area = GREY_ROOM.monsters[0]?.region ?? fail();
    expect(Math.min(maxX - minX, maxZ - minZ)).toBeGreaterThanOrEqual(12);
  });

  it('has blocks that stand in their groove, a whole number of cells from both ends', () => {
    for (const { groove, ...block } of GREY_ROOM.objects) {
      if (!groove) continue;
      const cells = (block[groove.axis] - groove.from) / 1;
      expect(Number.isInteger(cells)).toBe(true);
      expect(block[groove.axis]).toBeLessThanOrEqual(groove.to);
    }
  });
});

function fail(): never {
  throw new Error('Something is missing in the room');
}

/** The corners of what the camera cuts off, at the widest view that settings and windows allow. */
function nearCorners({ camera: { x, y, z, yaw, pitch } }: GameState): Point[] {
  const near = 0.1;
  const up = near * Math.tan((40 * Math.PI) / 180);
  const side = (up * 21) / 9;
  return [-1, 1].flatMap((a) =>
    [-1, 1].map((b) => {
      const [right, above] = [a * side, b * up];
      const flat = near * Math.cos(pitch) - above * Math.sin(pitch);
      return {
        x: x - Math.sin(yaw) * flat + Math.cos(yaw) * right,
        y: y + near * Math.sin(pitch) + above * Math.cos(pitch),
        z: z - Math.cos(yaw) * flat - Math.sin(yaw) * right,
      };
    }),
  );
}

describe('the camera never shows the inside of a wall', () => {
  it('along a path past everything, looking around all the time', () => {
    const { states } = runTo(EVERYWHERE);
    expect(states.length).toBeGreaterThan(1500);
    let nearest: number = CAMERA.behind;
    states.forEach((state, i) => {
      // At every fourth place, look a way that has nothing to do with the walk.
      const views = i % 4 > 0 ? [state] : LOOKS.map((look) => lookFrom(state, i, look));
      for (const view of views) {
        nearest = Math.min(nearest, view.camera.distance);
        for (const point of [view.camera, ...nearCorners(view)]) {
          if (insideStone(point, view)) {
            throw new Error(`Inside a wall: ${JSON.stringify([view.player, view.camera])}`);
          }
        }
      }
    });
    // It did have to move in.
    expect(nearest).toBeLessThan(1);
  });

  const LOOKS: readonly (readonly [turn: number, pitch: number])[] = [
    [0, 0.6],
    [1.3, -0.4],
    [2.6, 0.2],
    [3.9, -1],
    [5.2, 0],
  ];

  /** The same moment, looking another way. In hit-stop nothing else changes. */
  const lookFrom = (state: GameState, i: number, [turn, aimPitch]: (typeof LOOKS)[number]) => {
    const intent: Intent = { ...IDLE, aimYaw: i / 30 + turn, aimPitch };
    return game.step({ ...state, hitStop: 1 }, intent).state;
  };

  it('and the reticle finds what it should from the start', () => {
    const { player } = runTo([[5, -7]]);
    // The brazier is a little lower than the eyes.
    const state = { ...start, player, hitStop: 1 };
    const aimYaw = Math.atan2(CAMERA.right, 5);
    const { aim } = game.step(state, { ...IDLE, aimYaw, aimPitch: -0.15 }).state;
    expect(aim.on).toBe('brazier-floor');
    expect(Math.hypot(aim.x - player.x, aim.z - player.z)).toBeLessThan(AIM_REACH);
  });
});

it('the picture counts ticks as long as the rules do', () => {
  expect(TICK_SECONDS).toBe(1 / TICKS_PER_SECOND);
});

describe('the grey room can be solved with the spells', () => {
  /** Turns to something, casts, and waits until the spell has done its work. */
  const castAt = (from: GameState, spell: Action, at: Point, wait = 90): GameState => {
    const aim = aimAt(from, at);
    // Aimed until the spell has left the staff.
    const { state } = play(game, from, [{ ...press(spell, 'cast'), ...aim }, ...hold(wait, aim)]);
    return state;
  };
  const objectOf = (state: GameState, id: string) => state.objects.find((one) => one.id === id);
  const middleOf = ({ x, y, z, height }: Box): Point => ({ x, y: y + height / 2, z });
  const to = (places: readonly (readonly [number, number])[], from: GameState): GameState =>
    runTo(places, from).states.at(-1) ?? from;

  it('Ember opens the corridor and lights the brazier behind it', () => {
    const inside = to(
      [
        [-10, 9],
        [-12.75, 7.2],
        [-12.75, -2],
      ],
      start,
    );
    const burnt = castAt(inside, 'spell-1', middleOf(objectBox('vines')));
    expect(objectOf(burnt, 'vines')?.burnt).toBe(true);
    const out = to([[-12.75, -6.5]], burnt);
    const lit = castAt(out, 'spell-1', middleOf(objectBox('brazier-corridor')));
    expect(objectOf(lit, 'brazier-corridor')?.lit).toBe(true);
  });

  it('Frost makes a way across the pool, there and back', () => {
    const bank = to([[11, -12.5]], start);
    const { z } = objectBox('pool');
    const frozen = castAt(bank, 'spell-3', { x: 11, y: -0.15, z: z + 1 });
    const back = to(
      [
        [11, -18.5],
        [11, -12.5],
      ],
      frozen,
    );
    expect(back.player.health).toBe(5);
  });

  it('Sight shows the step to the ledge', () => {
    const before = to([[-1, -15]], start);
    const { state } = play(game, before, [press('sight'), ...still(30)]);
    expect(to([[-1, -18.5]], state).player.y).toBeCloseTo(0.7);
  });

  it('Force moves the block along its groove and back', () => {
    let state = to(
      [
        [-5.2, -14],
        [-5.2, -16],
      ],
      start,
    );
    for (const x of [-9, -10]) {
      const now = objectOf(state, 'block')?.x ?? 0;
      state = castAt(state, 'spell-2', { x: now, y: 0.6, z: -16 });
      expect(objectOf(state, 'block')?.x).toBeCloseTo(x);
    }
    const west = to(
      [
        [-8, -14.4],
        [-12, -14.4],
        [-12, -16],
      ],
      state,
    );
    const back = castAt(west, 'spell-2', { x: -10, y: 0.6, z: -16 });
    expect(objectOf(back, 'block')?.x).toBeCloseTo(-9);
  });
});

describe('the fight in the grey room', () => {
  /** Stands somewhere and casts Ember at the jaguar for as long as it lives. */
  const holdCast = (x: number, z: number) => {
    let state: GameState = { ...game.start, player: { ...game.start.player, x, z, health: 1e6 } };
    let strikes = 0;
    for (let i = 0; i < 1500; i++) {
      const [jaguar] = state.monsters;
      if (!jaguar) throw new Error('No jaguar');
      const aim = aimAt(state, { x: jaguar.x, y: jaguar.y + 0.6, z: jaguar.z });
      const next = play(game, state, [{ ...press('cast'), ...aim }]);
      const phases = next.events.flatMap((one) => (one.type === 'monster-phase' ? one.phase : []));
      if (phases.includes('strike')) strikes++;
      if (phases.includes('dead')) return { strikes, died: true };
      state = next.state;
    }
    return { strikes, died: false };
  };

  it.each([
    ['the start point', GREY_ROOM.start.x, GREY_ROOM.start.z],
    ['the shrine', -3, 7.3],
    ['the middle of its region', 0, 0],
    ['the west of it', -7, -6],
    ['the north of it', 0, -14],
    ['a corner', 6, 5],
  ])('is not won by standing still and casting from %s', (_, x, z) => {
    expect(holdCast(x, z).strikes).toBeGreaterThan(0);
  });

  it('has no place in its region that is safe', () => {
    const safe: string[] = [];
    for (const [x, z] of [
      ...[
        [5.9, -12.7],
        [5.85, -12.2],
        [6.3, -13],
        [-4.5, -3.3],
        [-3, -4],
        [-6.8, -14],
      ],
      ...[
        [-10, 4],
        [-9.5, -15],
        [6.2, 3.6],
        [0, 6.3],
        [-10.6, -6],
      ],
    ] as [number, number][]) {
      const from = { ...game.start, player: { ...game.start.player, x, z, health: 1e6 } };
      const [jaguar] = from.monsters;
      if (!jaguar) throw new Error('No jaguar');
      const hunts = { ...jaguar, phase: 'approach' as const };
      const { types } = play(game, { ...from, monsters: [hunts] }, still(1500));
      if (!types.includes('hit')) safe.push(`${x}, ${z}`);
    }
    expect(safe).toEqual([]);
  });

  it('the jaguar comes home from everywhere on the terrace, its stairs and its ramp', () => {
    const [jaguar] = game.start.monsters;
    if (!jaguar) throw new Error('No jaguar');
    const away = { ...game.start, player: { ...game.start.player, x: -13.4, z: 11.4 } };
    const lost: string[] = [];
    for (let x = 7; x <= 13.4; x += 1.6) {
      for (let z = -7.4; z <= 8.4; z += 1.975) {
        // It falls onto whatever is there.
        const falls = { ...jaguar, x, y: 2.2, z, onGround: false, health: 10 };
        const { state } = play(game, { ...away, monsters: [falls] }, still(1200));
        if (state.monsters[0]?.health !== jaguar.health) lost.push(`${x}, ${z}`);
      }
    }
    expect(lost).toEqual([]);
  });

  it('and finds a player who runs up, waits for it and jumps off again', () => {
    const [jaguar] = game.start.monsters;
    if (!jaguar) throw new Error('No jaguar');
    for (const [x, z] of [
      [12, 10.3],
      [8, 10],
      [12.5, 11.3],
      [6, 1.8],
      [12, -10],
      [5, -1],
    ] as const) {
      const up = { ...jaguar, x: 12, y: 1.2, z: 6, phase: 'approach' as const, angryTicks: 360 };
      const player = { ...game.start.player, x, z, health: 1e6 };
      const { types } = play(game, { ...game.start, player, monsters: [up] }, still(900));
      expect(types, `${x}, ${z}`).toContain('hit');
    }
  });

  it('a roll along the rim of the pool goes on, also when it points a little outwards', () => {
    for (const z of [-13.42, -13.58, -13.7]) {
      for (const [outwards, least] of [
        [0, 4.4],
        [0.4, 3.5],
      ] as const) {
        const from = { ...start, player: { ...start.player, x: 9, z } };
        const roll = { ...press('roll'), aimYaw: outwards - Math.PI / 2, moveForward: 1 };
        const { state, types } = play(game, from, [roll, ...still(40)]);
        expect(state.player.x - 9, `${z}, ${outwards}`).toBeGreaterThan(least);
        expect(state.player.onGround).toBe(true);
        // Once its middle is over the edge, it goes no further out.
        expect(state.player.z).toBeGreaterThan(Math.min(z, -13.5) - 0.07);
        expect(types).not.toContain('fell');
      }
    }
  });

  it('nobody comes back to the floor in front of the darts', () => {
    const { states } = runTo([
      [-9, 9.5],
      [-12.75, 9.5],
      [-12.75, 4],
    ]);
    const last = states.at(-1) ?? start;
    const on = play(
      game,
      last,
      Array.from({ length: 40 }, () => ({ moveForward: 1 })),
    ).state;
    expect(on.player.z).toBeLessThan(1);
    expect(on.player.safe.z).toBeGreaterThan(2);
  });
});
