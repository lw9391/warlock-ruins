import { describe, expect, it } from 'vitest';
import type { GameEvent } from './events.ts';
import { Game } from './game.ts';
import { groundOf } from './ground.ts';
import type { Intent } from './intent.ts';
import type { Level, MonsterSpawn } from './level.ts';
import { MONSTERS } from './monsters.ts';
import {
  along,
  alongLane,
  distance,
  forwards,
  outside,
  turnTo,
  yawTo,
  type Lane,
} from './shapes.ts';
import type { Spell } from './spells.ts';
import type { GameState, MonsterPhase, MonsterState } from './state.ts';
import { ahead, box, FLOOR, testLevel } from './test-level.ts';
import { aimAt, hold, play, press, still, withPlayer } from './test-play.ts';
import {
  MOST_ATTACKERS,
  REGION_MARGIN,
  SHOVE_TICKS,
  PLAYER_HEIGHT,
  PLAYER_RADIUS,
  TICKS_PER_SECOND,
} from './tuning.ts';

const JAGUAR = MONSTERS.jaguar;
const { pounce: POUNCE, rush: RUSH } = JAGUAR.attacks;
const JAGUAR_STRIKE = POUNCE.strike;
const LAST = POUNCE.windup - 1;
const REGION = { minX: -12, maxX: 12, minZ: -12, maxZ: 12 };
const jaguar = (x: number, z: number, change: Partial<MonsterSpawn> = {}): MonsterSpawn => ({
  ...{ id: 'jaguar', kind: 'jaguar', x, y: 0, z, yaw: Math.PI, region: REGION, ...change },
});
const start = async (level: Partial<Level>): Promise<Game> => Game.create(testLevel(level));

const monsterOf = ({ monsters: [first] }: GameState): MonsterState => {
  if (!first) throw new Error('No monster');
  return first;
};
const withMonster = (state: GameState, change: Partial<MonsterState>): GameState => ({
  ...state,
  monsters: state.monsters.map((one, i) => (i === 0 ? { ...one, ...change } : one)),
});
const phases = (events: readonly GameEvent[]) =>
  events.flatMap((event) => (event.type === 'monster-phase' ? [event.phase] : []));

const FLOOR_SOUTH = { ...FLOOR, z: 18.5 };
const FLOOR_NORTH = { ...FLOOR, z: -25 };

/** Plays on until the monster begins a phase. */
function until(game: Game, from: GameState, phase: MonsterPhase, intent: Partial<Intent> = {}) {
  let state = from;
  for (let i = 0; i < 1500; i++) {
    state = play(game, state, [intent]).state;
    if (monsterOf(state).phase === phase) return state;
  }
  throw new Error(`It never came to ${phase}`);
}

describe('a jaguar notices the player', () => {
  it('within 10 m and in sight, and then attacks and goes on attacking', async () => {
    const game = await start({ monsters: [jaguar(0, -8)] });
    const { events } = play(game, withPlayer(game.start, { health: 1000 }), still(1200));
    const attack = ['approach', 'windup', 'strike', 'recover'];
    expect(phases(events).slice(0, 9)).toEqual(['notice', ...attack, ...attack]);
  });

  it.each([
    ['further away', { monsters: [jaguar(0, -11)] }],
    ['behind a wall', { solids: [FLOOR, ahead(-3, 3, 1)], monsters: [jaguar(0, -8)] }],
    ['outside its region', { monsters: [jaguar(0, -8, { region: { ...REGION, maxZ: -2 } })] }],
  ] satisfies [string, Partial<Level>][])('not %s', async (_, level: Partial<Level>) => {
    const game = await start(level);
    const { types, state } = play(game, game.start, still(120));
    expect(types).toEqual([]);
    expect(state.monsters[0]).toMatchObject({ phase: 'idle', speed: 0 });
  });

  it('at once when it is hit, even behind its back', async () => {
    const wide = { minX: -20, maxX: 20, minZ: -20, maxZ: 20 };
    const game = await start({ monsters: [jaguar(0, -15, { yaw: 0, region: wide })] });
    const cast = { ...press('cast'), aimYaw: Math.atan2(0.6, 15), aimPitch: -0.06 };
    expect(phases(play(game, game.start, [cast, ...still(50)]).events)).toEqual(['approach']);
  });

  it('and hunts who hurt it far outside of its region, but not for ever', async () => {
    const region = { ...REGION, maxZ: -4 };
    const { ticks, leash } = JAGUAR.anger;
    const monsters = [jaguar(0, -6, { region })];
    const game = await start({ monsters });
    const walled = await start({
      ...{ monsters, solids: [FLOOR, box([-20, 20], [0, 6], [5, 5.5])] },
    });
    const calm = play(game, withPlayer(game.start, { z: 0 }), still(600));
    expect(calm.types).toEqual([]);

    const hurt = withMonster(game.start, { angryTicks: ticks, health: 30 });
    const hunts = play(game, withPlayer(hurt, { z: 4, health: 1e6 }), still(1200));
    expect(hunts.types).toContain('hit');
    expect(monsterOf(hunts.state).phase).not.toBe('idle');
    // Beyond the leash, or out of sight for long enough, it gives up and is healthy at home.
    const gives = [
      [game, { z: -4 + leash + 1 }],
      [walled, { z: 7 }],
    ] as const;
    for (const [where, change] of gives) {
      const { state } = play(where, withPlayer(hunts.state, change), still(1500));
      expect(monsterOf(state)).toMatchObject({ phase: 'idle', angryTicks: 0 });
      expect(monsterOf(state).health).toBe(JAGUAR.health);
      expect(distance(monsterOf(state), { x: 0, y: 0, z: -6 })).toBeLessThan(0.4);
    }
  });

  it('and circles only for a moment when it was hurt', async () => {
    const game = await start({ monsters: [jaguar(0, -4)] });
    const attackAfter = (from: GameState, intent: Partial<Intent> = {}): number => {
      const { events } = play(game, from, [intent, ...still(300)]);
      return events.find((one) => 'phase' in one && one.phase === 'windup')?.tick ?? 999;
    };
    const circles = withMonster(game.start, { phase: 'approach', circleTicks: 120 });
    const cast = { ...press('cast'), aimYaw: Math.atan2(0.6, 4), aimPitch: -0.22 };
    const soon = JAGUAR.circle.hurt + 40;
    expect(attackAfter(circles)).toBeGreaterThan(110);
    expect(attackAfter(circles, cast)).toBeLessThan(soon);
    expect(attackAfter(circles, cast)).toBeGreaterThan(JAGUAR.circle.hurt);
    const looks = withMonster(game.start, { phase: 'notice', length: 36, yaw: Math.PI });
    expect(attackAfter(looks, cast)).toBeLessThan(32);
    const force = { ...cast, pressed: ['spell-2', 'cast'] as const };
    expect(attackAfter(circles, force)).toBeLessThan(soon + (JAGUAR.lasts.stagger ?? 0) + 20);
  });

  it('and reaches everybody whom it goes for, also just outside of its region', async () => {
    const region = { minX: -8, maxX: 8, minZ: -14, maxZ: -3 };
    const game = await start({ monsters: [jaguar(0, -8, { region })] });
    for (const beyond of [0.1, 0.5, 0.95]) {
      const from = withPlayer(withMonster(game.start, { phase: 'approach' }), { z: -3 + beyond });
      const { types } = play(game, withPlayer(from, { health: 1e6 }), still(900));
      expect(types, `${beyond} m outside`).toContain('hit');
    }
  });

  it('and does not lose interest at once when they step out of its region', async () => {
    const region = { ...REGION, maxZ: 2 };
    const game = await start({ monsters: [jaguar(3, -6, { region })] });
    const hunts = withMonster(game.start, { phase: 'approach' });
    const phaseAt = (z: number) =>
      monsterOf(play(game, withPlayer(hunts, { z }), [{}]).state).phase;
    expect(phaseAt(2.9)).toBe('approach');
    expect(phaseAt(3.1)).toBe('idle');
  });

  it('and loses interest when they leave, or die, and goes home', async () => {
    const region = { ...REGION, maxZ: 2 };
    const game = await start({ monsters: [jaguar(3, -6, { region, yaw: 1 })] });
    const circles = withMonster(game.start, { phase: 'approach', circleTicks: 900 });
    const hunts = play(game, circles, still(60)).state;
    expect(monsterOf(hunts).phase).toBe('approach');
    for (const leaves of [
      withPlayer(hunts, { z: 5 }),
      withPlayer(hunts, { doing: { kind: 'die', tick: -900, length: 90, yaw: 0, spell: null } }),
    ]) {
      const { state, events } = play(game, leaves, still(900));
      expect(phases(events)).toEqual(['idle']);
      const home = monsterOf(state);
      expect(distance(home, { x: 3, y: 0, z: -6 })).toBeLessThan(0.4);
      expect(turnTo(home.yaw, 1)).toBeCloseTo(0);
      expect(home.speed).toBe(0);
    }
  });
});

describe('a jaguar moves like a cat', () => {
  /** What it does against somebody who runs about. */
  const hunt = async (level: Partial<Level> = {}, ticks = 3600) => {
    const game = await start({ monsters: [jaguar(0, -8)], ...level });
    const runs = Array.from({ length: ticks }, (_, i): Partial<Intent> => ({
      moveForward: i % 200 < 140 ? 1 : 0,
      aimYaw: Math.sin(i / 90) * 3 + i / 400,
    }));
    return play(game, withPlayer(game.start, { health: 1e6 }), runs);
  };

  it('turns, speeds up and slows down over time, and its speed is the real one', async () => {
    const { states } = await hunt();
    const seconds = 1 / TICKS_PER_SECOND;
    for (const [i, state] of states.entries()) {
      const [before, now] = [monsterOf(states[i - 1] ?? state), monsterOf(state)];
      // Nothing happens during hit-stop.
      if (state.tick === (states[i - 1] ?? state).tick) continue;
      expect(distance(before, now) * TICKS_PER_SECOND).toBeCloseTo(now.speed, 5);
      expect(outside(now, REGION)).toBeLessThanOrEqual(REGION_MARGIN);
      const walks: MonsterPhase[] = ['idle', 'notice', 'approach'];
      if (!walks.includes(now.phase) || !walks.includes(before.phase)) continue;
      expect(Math.abs(turnTo(before.yaw, now.yaw))).toBeLessThanOrEqual(
        JAGUAR.turning * seconds + 1e-9,
      );
      expect(now.speed - before.speed).toBeLessThanOrEqual(JAGUAR.acceleration * seconds + 1e-3);
      // It goes the way it faces, never sideways.
      const { x, z } = forwards(now.yaw);
      const way = distance(before, now);
      expect((now.x - before.x) * x + (now.z - before.z) * z).toBeCloseTo(way, 3);
    }
  });

  it('circles at 2 to 3.2 m/s before it attacks', async () => {
    const game = await start({ monsters: [jaguar(0, -6)] });
    const { states } = play(game, withPlayer(game.start, { health: 1e6 }), still(3600));
    let circles = 0;
    for (const [i, state] of states.entries()) {
      const now = monsterOf(state);
      const near = distance(now, state.player) < 5 && distance(now, state.player) > 3;
      const settled = states
        .slice(Math.max(0, i - 30), i + 1)
        .every((one) => monsterOf(one).phase === 'approach' && monsterOf(one).circleTicks > 0);
      if (!near || !settled) continue;
      circles++;
      expect(now.speed).toBeGreaterThan(2);
      expect(now.speed).toBeLessThan(3.2);
      // Round, not towards.
      const aside = Math.abs(turnTo(yawTo(now, state.player), now.yaw));
      expect(aside).toBeGreaterThan(0.7);
    }
    expect(circles).toBeGreaterThan(200);
    // It takes its time, but not for ever.
    const attacks = states.filter(
      (state) => monsterOf(state).phase === 'windup' && monsterOf(state).tick === 1,
    );
    const gaps = attacks.slice(1).map((state, i) => state.tick - (attacks[i]?.tick ?? 0));
    expect(Math.min(...gaps)).toBeGreaterThan(120);
    expect(Math.max(...gaps)).toBeLessThan(420);
    expect(new Set(gaps).size).toBeGreaterThan(3);
  });

  it('turns back in a dead end instead of standing there', async () => {
    const walls = [
      ...[box([-1.5, -0.7], [0, 3], [-12, -4]), box([0.7, 1.5], [0, 3], [-12, -4])],
      box([-1.5, 1.5], [0, 3], [-4, -3]),
    ];
    const game = await start({ monsters: [jaguar(0, -5)], solids: [FLOOR, ...walls] });
    const from = withMonster(game.start, { phase: 'approach', yaw: Math.PI });
    const { states } = play(game, withPlayer(from, { z: 2 }), still(240));
    const north = Math.min(...states.map((one) => monsterOf(one).z));
    expect(north).toBeLessThan(-5.1);
  });

  it('goes round the way that it looks already', async () => {
    const game = await start({ monsters: [jaguar(0, -4)] });
    const sideFrom = (yaw: number) => {
      const wakes = { phase: 'notice', tick: 9, length: 9, yaw, circleTicks: 90 } as const;
      return monsterOf(play(game, withMonster(game.start, wakes), [{}]).state).side;
    };
    expect(sideFrom(Math.PI - 1)).toBe(-sideFrom(Math.PI + 1));
    const { states } = play(
      game,
      withMonster(game.start, {
        phase: 'notice',
        tick: 9,
        length: 9,
        yaw: Math.PI - 1,
        circleTicks: 90,
      }),
      still(40),
    );
    // So it never has to turn on the spot.
    expect(turnTo(Math.PI, monsterOf(states.at(-1) ?? game.start).yaw)).toBeLessThan(-0.5);
  });

  it('turns round when its way is blocked', async () => {
    const wall = box([1.5, 2.5], [0, 3], [-12, 12]);
    for (const x of [0, 0.4]) {
      const game = await start({ solids: [FLOOR, wall], monsters: [jaguar(x, -4)] });
      const sides = [1, -1].map((side) => {
        const from = withMonster(game.start, {
          ...{ phase: 'approach', side: side === 1 ? 1 : -1, circleTicks: 900 },
        });
        return play(game, from, still(200)).states.map((state) => monsterOf(state).side);
      });
      expect(sides.some((all) => new Set(all).size === 2)).toBe(true);
    }
  });

  it('is half as fast while it is slow, in turning, too', async () => {
    const game = await start({ monsters: [jaguar(0, -9.5, { yaw: 0 })] });
    const after = (change: Partial<MonsterState>) => {
      const from = withMonster(game.start, { phase: 'approach', ...change });
      return play(game, from, still(15)).states.map(monsterOf);
    };
    const slow = { slowTicks: 240, pace: 0.5 };
    const turned = (all: readonly MonsterState[]) => Math.abs(turnTo(0, all[10]?.yaw ?? 0));
    expect(turned(after(slow))).toBeCloseTo(turned(after({})) / 2);
    const fastest = (all: readonly MonsterState[]) => Math.max(...all.map(({ speed }) => speed));
    const runs = { yaw: Math.PI, speed: JAGUAR.speed / 2 };
    expect(fastest(after({ ...runs, ...slow }))).toBeCloseTo(JAGUAR.speed / 2);
    expect(fastest(after(runs))).toBeGreaterThan(JAGUAR.speed * 0.8);
  });

  it('finds its way round a pillar', async () => {
    const pillar = [FLOOR, ahead(-3, 4, 1.2, 1.2)];
    const game = await start({ solids: pillar, monsters: [jaguar(0, -8)] });
    const hunts = withMonster(game.start, { phase: 'approach' });
    const { states } = play(game, withPlayer(hunts, { health: 1e6 }), still(300));
    expect(
      Math.min(...states.map(({ player, monsters: [m] }) => (m ? distance(player, m) : 99))),
    ).toBeLessThan(3);
  });

  it('never leaves its region and never walks into a pit', async () => {
    const solids = [
      { ...FLOOR, x: -21 },
      { ...FLOOR, x: 24 },
      { ...FLOOR, z: 21 },
      { ...FLOOR, z: -27 },
    ];
    const { states } = await hunt({ solids, fallBelow: -1, start: { x: 0, y: 0, z: 4, yaw: 0 } });
    for (const state of states) expect(monsterOf(state).y).toBeGreaterThan(-0.01);
  });
});

/** Whether the strike that begins now hits somebody who stands still. */
const strikeAt = (game: Game, from: GameState): boolean =>
  play(game, from, still(40)).types.includes('hit');

describe('the pounce', () => {
  const windUp = async (level: Partial<Level> = {}, at = { x: 0, z: -5 }) => {
    const game = await start({ monsters: [jaguar(at.x, at.z)], ...level });
    const hunts = withMonster(game.start, { phase: 'approach', circleTicks: 40 });
    return { game, state: until(game, withPlayer(hunts, { health: 100 }), 'windup') };
  };
  const laneOf = (state: GameState): Lane => {
    const { lane } = monsterOf(state);
    if (!lane) throw new Error('No lane');
    return lane;
  };

  it('has a lane that turns after the player at first, and then stays', async () => {
    const { game, state } = await windUp();
    const { ticks } = POUNCE.lane.follows;
    for (const moveRight of [1, -1]) {
      const { states } = play(game, state, hold(LAST + JAGUAR_STRIKE, { moveRight }));
      const yaws = states.map((one) => laneOf(one).yaw);
      const turns = yaws.slice(1).map((yaw, i) => turnTo(yaws[i] ?? yaw, yaw));
      expect(Math.abs(turnTo(yaws[0] ?? 0, yaws.at(-1) ?? 0))).toBeGreaterThan(0.1);
      // From here on whoever leaves it is out of it.
      expect(turns.slice(ticks - 1).every((turn) => turn === 0)).toBe(true);
    }
  });

  it('has a lane that turns only so fast after somebody who is suddenly elsewhere', async () => {
    const { game, state } = await windUp();
    const { ticks, turning } = POUNCE.lane.follows;
    const { x, z } = monsterOf(state);
    const beside = along({ x, y: 0, z }, forwards(laneOf(state).yaw + Math.PI / 2), 3);
    const yaws = play(game, withPlayer(state, beside), still(LAST)).states.map(
      (one) => laneOf(one).yaw,
    );
    expect(turnTo(laneOf(state).yaw, yaws[1] ?? 0)).toBeCloseTo(turning / TICKS_PER_SECOND);
    // It began in the first tick of the wind-up, which is over.
    const all = ((ticks - 1) * turning) / TICKS_PER_SECOND;
    expect(turnTo(laneOf(state).yaw, yaws.at(-1) ?? 0)).toBeCloseTo(all);
  });

  it('has a lane through the player, and ends at the end of it', async () => {
    const { game, state } = await windUp();
    const lane = laneOf(state);
    expect(alongLane(lane, state.player)).not.toBeNull();
    expect(lane).toMatchObject({ length: POUNCE.lane.length, width: POUNCE.lane.width });
    const { states, events } = play(game, state, hold(LAST + JAGUAR_STRIKE, { moveRight: 1 }));
    // Half a second is enough to run out of it.
    expect(events.map(({ type }) => type)).toEqual(['monster-phase']);
    // It ends with its nose at the end of the lane, and faces along it.
    const end = states.at(-1);
    if (!end) throw new Error('Nothing');
    const last = laneOf(end);
    expect(monsterOf(end)).toMatchObject({ phase: 'strike', tick: JAGUAR_STRIKE });
    expect(alongLane(last, monsterOf(end))).toBeCloseTo(last.length - JAGUAR.radius);
    expect(turnTo(monsterOf(end).yaw, last.yaw)).toBeCloseTo(0);
    // Then the lane is gone.
    expect(monsterOf(play(game, end, [{}]).state)).toMatchObject({ phase: 'recover', lane: null });
  });

  /** Whether somebody who stands there during the whole strike is hit. */
  const isHit = (game: Game, last: GameState, x: number, z: number): boolean => {
    let state = withPlayer(last, { x, z, y: 0, health: 5, hitInvulnerableTicks: 0 });
    for (let i = 0; i < 40; i++) {
      const next = play(game, state, [{}]);
      if (next.types.includes('hit')) return true;
      if (phases(next.events).includes('recover')) return false;
      state = next.state;
    }
    throw new Error('The strike never ended');
  };

  it('hits exactly the lane that the state shows', async () => {
    const { game, state } = await windUp();
    const last = play(game, state, still(LAST)).state;
    expect(monsterOf(last)).toMatchObject({ phase: 'windup', tick: POUNCE.windup });
    const lane = laneOf(last);
    const [on, across] = [forwards(lane.yaw), forwards(lane.yaw - Math.PI / 2)];
    let hits = 0;
    for (let far = -0.9; far < lane.length + 1; far += 0.2) {
      for (let aside = -0.95; aside < 1; aside += 0.1) {
        const x = lane.x + on.x * far + across.x * aside;
        const z = lane.z + on.z * far + across.z * aside;
        const inside = far > 0 && far < lane.length && Math.abs(aside) < lane.width / 2;
        expect(isHit(game, last, x, z), `${far} along, ${aside} aside`).toBe(inside);
        if (inside) hits++;
      }
    }
    expect(hits).toBe(25 * 14);
  });

  it('is cut short by a wall, and so is its lane', async () => {
    const solids = [FLOOR, box([-9, 9], [0, 3], [1, 2])];
    const { game, state } = await windUp({ solids });
    const lane = laneOf(state);
    const nose = lane.z + forwards(lane.yaw).z * lane.length;
    expect(nose).toBeLessThan(1.05);
    // Nobody is hit, so nothing holds it up.
    const away = withPlayer(state, { hitInvulnerableTicks: 999 });
    const end = play(game, away, still(LAST + JAGUAR_STRIKE)).state;
    const last = laneOf(end);
    expect(alongLane(last, monsterOf(end))).toBeCloseTo(last.length - JAGUAR.radius);
  });

  it('covers no ground that is not there', async () => {
    // A pit behind the player.
    const floor = box([-9, 9], [-1, 0], [-9, 0.1]);
    const game = await start({ solids: [floor], monsters: [jaguar(0, -4)], fallBelow: -1 });
    const { state } = play(game, withMonster(game.start, { phase: 'approach' }), [{}]);
    const lane = laneOf(state);
    expect(alongLane(lane, state.player)).not.toBeNull();
    const end = along(lane, forwards(lane.yaw), lane.length - JAGUAR.radius);
    expect(end.z).toBeLessThan(0.11);
    expect(lane.length).toBeLessThan(POUNCE.lane.length);
  });

  it('does not begin with something in the way', async () => {
    const low = [FLOOR, box([-9, 9], [0, 0.9], [-2, -1.5])];
    const game = await start({ solids: low, monsters: [jaguar(0, -4)] });
    const from = withMonster(game.start, { phase: 'approach', yaw: Math.PI });
    expect(phases(play(game, from, still(300)).events)).not.toContain('windup');
  });

  it('goes under whoever stands high enough', async () => {
    const { game, state } = await windUp();
    const last = play(game, state, still(LAST)).state;
    const high = withPlayer(last, { y: JAGUAR.height + 1.2, onGround: false });
    const { states, types } = play(game, high, still(18));
    const passed = states.some(({ player, monsters: [one] }) => one && distance(one, player) < 0.7);
    expect(states.map(({ player }) => player.y).every((y) => y >= JAGUAR.height)).toBe(true);
    expect(passed).toBe(true);
    expect(types).not.toContain('hit');
  });

  it('is run away from in time or not at all, by whoever keeps their eyes on it', async () => {
    const { game, state } = await windUp();
    /** Stands for so many ticks and then runs sideways, always looking at the jaguar. */
    const isHit = (wait: number, moveRight: 1 | -1): boolean => {
      let [now, hit] = [state, false];
      for (let i = 0; i < 70; i++) {
        const intent = { ...aimAt(now, monsterOf(now)), moveRight: i < wait ? 0 : moveRight };
        const next = play(game, now, [intent]);
        now = next.state;
        hit ||= next.types.includes('hit');
      }
      return hit;
    };
    // The camera looks past the right shoulder, so running left leads away sooner.
    for (const [way, late] of [
      [1, 22],
      [-1, 29],
    ] as const) {
      for (const wait of [10, 16]) expect(isHit(wait, way), `${wait}`).toBe(false);
      for (const wait of [late, late + 3]) expect(isHit(wait, way), `${wait}`).toBe(true);
    }
  });

  it('can be rolled away from in every direction when the wind-up is nearly over', async () => {
    const { game, state } = await windUp();
    const { aimYaw } = aimAt(state, monsterOf(state));
    const ways = [{ moveRight: 1 }, { moveRight: -1 }, { moveForward: 1 }, { moveForward: -1 }];
    for (let wait = 9; wait <= LAST; wait++) {
      for (const way of ways) {
        const roll = { ...press('roll'), ...way, aimYaw };
        const { types } = play(game, state, [...still(wait), roll, ...still(75)]);
        expect(types, `${wait}`).not.toContain('hit');
      }
    }
  });

  it('does not reach who stands behind it', async () => {
    const { game, state } = await windUp();
    const last = play(game, state, still(LAST + JAGUAR_STRIKE / 2)).state;
    const { x, z } = laneOf(last);
    // On the start of the lane, which it has left behind.
    const { yaw } = laneOf(last);
    const start = along({ x, y: 0, z }, forwards(yaw), 0.1);
    expect(distance(start, monsterOf(last))).toBeGreaterThan(JAGUAR.radius + 1);
    expect(play(game, withPlayer(last, start), still(JAGUAR_STRIKE / 2)).types).not.toContain(
      'hit',
    );
  });

  it('goes over whoever is far enough below', async () => {
    const { game, state } = await windUp();
    const last = play(game, state, still(LAST)).state;
    // The same pounce on a bridge above the player's head.
    const y = PLAYER_HEIGHT + 0.15;
    const bridge = box([-9, 9], [PLAYER_HEIGHT + 0.05, y], [-9, 9]);
    const bridged = await start({
      monsters: game.start.monsters.map(({ x, z }) => jaguar(x, z)),
      solids: [FLOOR, bridge],
    });
    const over = withMonster(last, { y, lane: { ...laneOf(last), y } });
    const strikes = play(bridged, over, still(JAGUAR_STRIKE));
    expect(distance(monsterOf(strikes.state), monsterOf(over))).toBeGreaterThan(4);
    expect(strikes.types).not.toContain('hit');
    expect(strikeAt(game, last)).toBe(true);
  });

  it('hurts once, by 1', async () => {
    const { game, state } = await windUp();
    const { events, state: after } = play(game, state, still(70));
    const hits = events.filter(({ type }) => type === 'hit');
    expect(hits).toMatchObject([{ who: 'player', by: 'jaguar', damage: 1, spell: null }]);
    expect(after.player.health).toBe(99);
  });

  it('passes through a roll, even when the roll ends in it', async () => {
    const { game, state } = await windUp();
    const roll = { ...press('roll'), moveForward: 1 };
    let dodges = 0;
    for (let wait = 15; wait < 45; wait++) {
      const rolls = [...still(wait), roll, ...still(80 - wait)];
      const { events } = play(game, state, rolls);
      const count = (type: GameEvent['type']) => events.filter((one) => one.type === type).length;
      expect(count('hit') + count('roll-dodged')).toBeLessThanOrEqual(1);
      dodges += count('roll-dodged');
    }
    expect(dodges).toBeGreaterThan(3);
  });

  it('is broken off by Force, before and after it starts', async () => {
    const { game, state } = await windUp();
    for (const ticks of [10, LAST + 3]) {
      const now = withPlayer(play(game, state, still(ticks)).state, { x: 0, z: 0 });
      const aimYaw = yawTo(now.player, monsterOf(now));
      const { events, state: after } = play(game, now, [
        { ...press('spell-2', 'cast'), aimYaw },
        ...still(40),
      ]);
      expect(phases(events)).toEqual(['stagger']);
      expect(events.some((event) => event.type === 'hit' && event.who === 'player')).toBe(false);
      expect(monsterOf(after)).toMatchObject({ phase: 'stagger', lane: null });
    }
  });

  it('takes twice as long for a slow jaguar, warning included', async () => {
    const { game, state } = await windUp();
    const slow = withMonster(state, { slowTicks: 240, pace: 0.5 });
    const { events } = play(game, slow, hold(130, { moveRight: 1 }));
    const ticks = events.flatMap((event) => (event.type === 'monster-phase' ? [event.tick] : []));
    expect((ticks[0] ?? 0) - state.tick).toBe(2 * POUNCE.windup - 1);
    expect((ticks[1] ?? 0) - (ticks[0] ?? 0)).toBe(2 * JAGUAR_STRIKE - 1);
  });
});

/** A jaguar that hunts the player from so far away, and does nothing else yet. */
const hunts = async (
  far: number,
  change: Partial<MonsterState> = {},
  level: Partial<Level> = {},
) => {
  const region = { minX: -20, maxX: 20, minZ: -20, maxZ: 20 };
  const game = await start({ monsters: [jaguar(0, -far, { region })], ...level });
  const wakes = { phase: 'approach', angryTicks: JAGUAR.anger.ticks, ...change } as const;
  return { game, state: withPlayer(withMonster(game.start, wakes), { health: 1e6 }) };
};

describe('the rush', () => {
  /** The first attack after so many ticks of life, which decide by chance what it is. */
  const attacks = async (from: Partial<MonsterState>, far: number) => {
    const { game, state } = await hunts(far, from);
    return Array.from({ length: 60 }, (_, i) => {
      const begun = { ...state, tick: i * 37 };
      return monsterOf(until(game, begun, 'windup')).attack;
    });
  };
  const rushes = (all: readonly string[]) => all.filter((name) => name === 'rush').length;

  it('mostly comes first when it has found somebody, and sometimes later', async () => {
    const found = rushes(await attacks({ phase: 'notice', length: 36, angryTicks: 0 }, 8));
    expect(found).toBeGreaterThan(60 * (JAGUAR.rush.chance.first - 0.15));
    expect(found).toBeLessThan(60);
    const later = rushes(await attacks({ phase: 'recover', length: 42 }, 8));
    expect(later).toBeGreaterThan(60 * (JAGUAR.rush.chance.later - 0.15));
    expect(later).toBeLessThan(60 * (JAGUAR.rush.chance.later + 0.15));
    // Whoever stands right in front of it gets the pounce.
    expect(rushes(await attacks({ phase: 'notice', length: 36 }, 4))).toBe(0);
  });

  const charge = async (level: Partial<Level> = {}) => {
    const { game, state } = await hunts(14, { rushes: true }, level);
    return { game, from: state, state: until(game, state, 'windup') };
  };

  it('runs faster than anything else, and slides into a leap without a break', async () => {
    const { game, from } = await charge();
    const { states } = play(game, from, still(200));
    const all = states.map(monsterOf);
    const first = all.findIndex(({ phase }) => phase === 'windup');
    const runs = all.slice(0, first);
    expect(Math.max(...runs.map(({ speed }) => speed))).toBeCloseTo(JAGUAR.rush.speed, 1);
    expect(JAGUAR.rush.speed).toBeGreaterThan(JAGUAR.speed * 1.2);
    const winds = all.slice(first - 1, first + RUSH.windup);
    for (const [i, one] of winds.slice(1).entries()) {
      const slower = (winds[i]?.speed ?? 0) - one.speed;
      expect(slower).toBeGreaterThan(-1e-6);
      expect(slower).toBeLessThan(1.2);
    }
    expect(winds[RUSH.slides + 1]?.speed).toBeCloseTo(0);
    // Where it has stopped, there its leap begins.
    const last = winds.at(-1);
    if (!last?.lane) throw new Error('No lane');
    expect(distance(last, last.lane)).toBeLessThan(0.01);
    expect(last.lane.length).toBe(RUSH.lane.length);
  });

  it('hits whoever stands still, and ends where its strip ends', async () => {
    const { game, state } = await charge();
    const { types, states } = play(game, state, still(RUSH.windup + RUSH.strike + 10));
    expect(types).toContain('hit');
    const strikes = states.filter((one) => monsterOf(one).phase === 'strike');
    const last = monsterOf(strikes.at(-1) ?? state);
    if (!last.lane) throw new Error('No lane');
    expect(alongLane(last.lane, last)).toBeCloseTo(last.lane.length - JAGUAR.radius);
  });

  it('can be escaped by running aside early, and by a roll in every direction late', async () => {
    const { game, state } = await charge();
    const isHit = (intents: readonly Partial<Intent>[]) =>
      play(game, state, intents).types.includes('hit');
    const { aimYaw } = aimAt(state, monsterOf(state));
    for (const moveRight of [1, -1]) {
      const runs = (wait: number) => [...still(wait), ...hold(80, { moveRight, aimYaw })];
      for (const wait of [0, 10, 18]) expect(isHit(runs(wait)), `${wait}`).toBe(false);
      expect(isHit(runs(38))).toBe(true);
    }
    const ways = [{ moveRight: 1 }, { moveRight: -1 }, { moveForward: 1 }, { moveForward: -1 }];
    for (let wait = 14; wait <= 30; wait++) {
      for (const way of ways) {
        const roll = { ...press('roll'), ...way, aimYaw };
        expect(isHit([...still(wait), roll, ...still(75)]), `${wait}`).toBe(false);
      }
    }
  });

  it('may also begin when somebody runs away from it', async () => {
    const all = Array.from({ length: 60 }, (_, i) => i * 37);
    const { game, state } = await hunts(9, { yaw: Math.PI });
    const begun = all.filter((tick) => {
      const runs = hold(60, { moveForward: -1, sprint: true });
      const { states } = play(game, { ...state, tick }, runs);
      return states.some((one) => monsterOf(one).rushes);
    });
    expect(begun.length).toBeGreaterThan(10);
    expect(begun.length).toBeLessThan(58);
  });

  it('is given up when something is in the way', async () => {
    const low = { solids: [FLOOR, box([-20, 20], [0, 0.9], [-2, -1.5])] };
    const { game, state } = await hunts(8, { rushes: true }, low);
    const { states, events } = play(game, state, still(120));
    expect(phases(events)).not.toContain('windup');
    expect(states.slice(60).some((one) => !monsterOf(one).rushes)).toBe(true);
  });

  it('slides at half the speed in twice the time when it is slow', async () => {
    const { game, state } = await hunts(14, { rushes: true, slowTicks: 900, pace: 0.5 });
    const { states } = play(game, state, still(300));
    const all = states.map(monsterOf);
    const first = all.findIndex(({ phase }) => phase === 'windup');
    const winds = all.slice(first - 1).filter(({ phase }, i) => i === 0 || phase === 'windup');
    for (const [i, one] of winds.slice(1).entries()) {
      expect(Math.abs((winds[i]?.speed ?? 0) - one.speed)).toBeLessThan(0.6);
    }
    const end = winds[2 * RUSH.slides + 2];
    if (!end?.lane) throw new Error('No lane');
    expect(end.speed).toBe(0);
    expect(distance(end, end.lane)).toBeLessThan(0.01);
    expect(winds[RUSH.slides]?.speed).toBeGreaterThan(0.5);
  });

  it('slides into no wall and no pit', async () => {
    const wall = box([-20, 20], [0, 3], [1, 2]);
    const pit = [{ ...FLOOR, z: -19.4 }];
    for (const level of [{ solids: [FLOOR, wall] }, { solids: pit, fallBelow: -1 }]) {
      const { game, state } = await charge(level);
      const { states } = play(game, state, still(RUSH.windup + RUSH.strike));
      for (const one of states) expect(monsterOf(one).y).toBeCloseTo(0);
      const { lane } = monsterOf(state);
      expect(lane?.length).toBeLessThan(RUSH.lane.length);
    }
  });
});

describe('a jaguar dodges', () => {
  /** Shots at a jaguar that far away, each in another tick, since that decides about chance. */
  const shots = async (
    far: number,
    change: Partial<MonsterState> = {},
    level: Partial<Level> = {},
  ) => {
    const { game, state } = await hunts(far, { circleTicks: 900, yaw: Math.PI, ...change }, level);
    return Array.from({ length: 60 }, (_, i) => {
      const from = { ...state, tick: i * 37 };
      const cast = { ...press('cast'), ...aimAt(from, { ...monsterOf(from), y: 0.45 }) };
      return play(game, from, [cast, ...still(50)]);
    });
  };
  const share = (all: Awaited<ReturnType<typeof shots>>, type: 'dodge' | 'hit') =>
    all.filter(({ events }) =>
      events.some((one) => ('phase' in one ? one.phase : one.type) === type),
    ).length / all.length;

  it('what flies at it from afar more often than what comes from near', async () => {
    const [near, middle, far] = [await shots(4), await shots(7.5), await shots(13)];
    expect(share(near, 'dodge')).toBeLessThan(0.3);
    expect(share(middle, 'dodge')).toBeGreaterThan(share(near, 'dodge'));
    expect(share(far, 'dodge')).toBeGreaterThan(share(middle, 'dodge'));
    expect(share(far, 'dodge')).toBeGreaterThan(0.55);
    // And never everything.
    expect(share(far, 'dodge')).toBeLessThan(0.95);
    // Whatever it dodges misses, and whatever it does not dodge hits.
    for (const all of [near, middle, far]) {
      expect(share(all, 'dodge') + share(all, 'hit')).toBeCloseTo(1);
    }
  });

  it('to both sides, in one hop, and goes on where it was', async () => {
    const all = (await shots(13, { rushes: true })).filter((one) => share([one], 'dodge') > 0);
    const sides = all.map(({ states }) => {
      const after = states.map(monsterOf).findLastIndex(({ phase }) => phase === 'dodge') + 1;
      const hops = states.map(monsterOf).filter(({ phase }) => phase === 'dodge');
      expect(hops.length).toBeLessThanOrEqual((JAGUAR.lasts.dodge ?? 0) + 1);
      const [first, last] = [hops[0], hops.at(-1)];
      if (!first || !last) throw new Error('No hop');
      const aside = last.x - first.x;
      expect(Math.abs(aside)).toBeGreaterThan(JAGUAR.dodge.least);
      expect(Math.abs(aside)).toBeLessThan(JAGUAR.dodge.metres + 0.1);
      // It keeps its eyes on whoever shoots, and forgets no rush.
      expect(Math.abs(turnTo(last.yaw, Math.PI))).toBeLessThan(0.3);
      const next = states[after] && monsterOf(states[after]);
      expect(next).toMatchObject({ phase: 'approach', rushes: true, side: last.side });
      // Seen from the jaguar that faces the player, its left is the player's right.
      expect(Math.sign(aside)).toBe(last.side);
      return last.side;
    });
    expect(new Set(sides).size).toBe(2);
  });

  it('not twice at once', async () => {
    const rests = await shots(13, { dodgeWait: 60 });
    expect(share(rests, 'dodge')).toBe(0);
    const [dodged] = (await shots(13)).filter((one) => share([one], 'dodge') > 0);
    const wait = Math.max(...(dodged?.states ?? []).map((one) => monsterOf(one).dodgeWait));
    expect(wait).toBeGreaterThanOrEqual(JAGUAR.dodge.waits - 1);
  });

  it('only while it runs or circles, so an attack that misses is a chance to hit it', async () => {
    const lane = { x: 0, y: 0, z: -13, yaw: Math.PI, length: 1, width: 1.4 };
    for (const phase of ['recover', 'stagger', 'windup', 'strike'] as const) {
      const all = await shots(13, { phase, length: 200, lane });
      expect(share(all, 'dodge'), phase).toBe(0);
      expect(share(all, 'hit'), phase).toBe(1);
    }
  });

  /** Bolts that are made up, at a jaguar 6 m to the north, and how often it dodges them. */
  const boltsAt = async (spell: Spell, x: number, level: Partial<Level> = {}) => {
    const { game, state } = await hunts(13, { circleTicks: 900, yaw: Math.PI }, level);
    const all = Array.from({ length: 60 }, (_, i) => {
      const id = 1000 + i * 37;
      const flies = { velocity: { x: 0, y: 0, z: -28 }, reach: 30, bend: 0 };
      const bolt = { id, spell, x, y: 0.45, z: -5, ...flies };
      return play(game, { ...state, tick: id, projectiles: [bolt] }, still(20));
    });
    return share(all, 'dodge');
  };

  it('nothing but what burns, is about to hit it, and has nothing in between', async () => {
    expect(await boltsAt('ember', 0)).toBeGreaterThan(0.5);
    expect(await boltsAt('frost', 0)).toBe(0);
    expect(await boltsAt('force', 0)).toBe(0);
    expect(await boltsAt('ember', 2.5)).toBe(0);
    const wall = { solids: [FLOOR, box([-3, 3], [0, 3], [-9, -8.5])] };
    expect(await boltsAt('ember', 0, wall)).toBe(0);
  });

  it('straight ahead when it circles, never backwards', async () => {
    for (const side of [1, -1] as const) {
      const circles = { side, yaw: Math.PI + side * 1.4, speed: 3 };
      const all = (await shots(5, circles)).filter((one) => share([one], 'dodge') > 0);
      expect(all.length).toBeGreaterThan(5);
      for (const { states } of all) {
        const hops = states.map(monsterOf).filter(({ phase }) => phase === 'dodge');
        const [first, last] = [hops[0], hops.at(-1)];
        if (!first || !last) throw new Error('No hop');
        const to = forwards(first.yaw);
        expect((last.x - first.x) * to.x + (last.z - first.z) * to.z).toBeGreaterThan(1);
        expect(last.yaw).toBe(first.yaw);
        expect(last.side).toBe(side);
      }
    }
  });

  it('as far as ever when it is slow, but in twice the time', async () => {
    const hop = { phase: 'dodge', length: JAGUAR.lasts.dodge ?? 0, dodgeYaw: 0, yaw: 0 } as const;
    const { game, state } = await hunts(13, hop);
    const goes = (change: Partial<MonsterState>) => {
      const { states } = play(game, withMonster(state, change), still(60));
      const hops = states.map(monsterOf).filter(({ phase }) => phase === 'dodge');
      return {
        ticks: hops.length,
        metres: distance(monsterOf(state), hops.at(-1) ?? monsterOf(state)),
      };
    };
    const [quick, slow] = [goes({}), goes({ slowTicks: 240, pace: 0.5 })];
    expect(slow.ticks / quick.ticks).toBeCloseTo(2, 0);
    expect(slow.metres / quick.metres).toBeCloseTo(1, 1);
  });

  it('never into a wall or a pit', async () => {
    const between = (gap: number) => [
      FLOOR,
      ...[box([-9, -gap], [0, 3], [-20, -5]), box([gap, 9], [0, 3], [-20, -5])],
    ];
    expect(share(await shots(13, {}, { solids: between(1) }), 'dodge')).toBe(0);
    const path = { solids: [{ ...FLOOR, width: 2 }], fallBelow: -1 };
    expect(share(await shots(13, {}, path), 'dodge')).toBe(0);
  });
});

describe('a jaguar at an edge', () => {
  /** A platform north of z = -4, so high, with the jaguar on it. */
  const above = async (high: number, z = -6) => {
    const platform = box([-4, 4], [0, high], [-12, -4]);
    const game = await start({
      ...{ solids: [FLOOR, platform], monsters: [{ ...jaguar(0, z), y: high }] },
    });
    return { game, hunts: withMonster(game.start, { phase: 'approach' }) };
  };

  it('jumps down to a player who waits below, and attacks from the floor only', async () => {
    const { game, hunts } = await above(1.5);
    for (const at of [
      { x: 0, z: 0 },
      { x: 0, z: -3 },
      { x: 5, z: -7 },
    ]) {
      const from = withPlayer(hunts, { ...at, health: 1e6 });
      const { states, types } = play(game, from, still(900));
      expect(types, `${at.x}, ${at.z}`).toContain('hit');
      const falls = states.map(monsterOf).filter(({ onGround }) => !onGround);
      expect(falls.length).toBeGreaterThan(10);
      expect(falls.every(({ phase }) => phase === 'approach')).toBe(true);
      // As fast as the player falls: 1.5 m take 0.39 s.
      const [first] = falls;
      const lands = states.filter((one) => monsterOf(one).y < 0.01)[0]?.tick ?? 0;
      const leaves = states.find((one) => monsterOf(one) === first)?.tick ?? 0;
      expect(lands - leaves).toBeCloseTo(23, -1);
    }
  });

  it('does not jump down where it is too deep, and does not stand at the edge either', async () => {
    const { game, hunts } = await above(2.5);
    const { states } = play(game, withPlayer(hunts, { z: 0 }), still(900));
    expect(states.every((one) => monsterOf(one).y === 2.5)).toBe(true);
    const late = states.slice(300).map(monsterOf);
    expect(late.filter(({ speed }) => speed > 0).length).toBeGreaterThan(late.length / 2);
  });

  it('decides nothing before it stands, and falls when its floor is gone', async () => {
    const { game } = await above(1.5);
    const near = withPlayer(game.start, { z: 1 });
    const falls = withMonster(near, { x: 1, y: 1.5, z: -2, yaw: 3, onGround: false });
    const { states } = play(game, falls, still(60));
    const air = states.map(monsterOf).filter(({ onGround }) => !onGround);
    expect(air.length).toBeGreaterThan(15);
    expect(air.every(({ phase, yaw }) => phase === 'idle' && yaw === 3)).toBe(true);
    expect(monsterOf(states.at(-1) ?? near).phase).not.toBe('idle');

    for (const y of [0.35, 1]) {
      const stands = withMonster(near, { x: 1, y, z: -2, phase: 'stagger', length: 48 });
      expect(monsterOf(play(game, stands, still(30)).state)).toMatchObject({ y: 0, x: 1, z: -2 });
    }
  });

  it('does not jump so far that it lands in a pit', async () => {
    const solids = [box([-20, 20], [-1, 0], [-30, -3]), box([-4, 4], [0, 1.5], [-12, -4])];
    const begin = { x: 10, y: 0, z: -20, yaw: 0 };
    const game = await start({ solids, start: begin, monsters: [jaguar(0, -20)] });
    const jumps = { y: 1.5, z: -3.45, yaw: Math.PI, speed: 5.5, phase: 'approach' } as const;
    const from = withMonster(game.start, { ...jumps, onGround: false, angryTicks: 360 });
    const { states } = play(game, from, still(40));
    const lands = states.map(monsterOf).find(({ onGround }) => onGround);
    expect(lands).toMatchObject({ y: 0, phase: 'approach' });
    expect(lands?.z).toBeLessThanOrEqual(-3);
    expect(lands?.z).toBeGreaterThan(-3.2);
  });

  it('attacks nobody through the edge, from above or from below', async () => {
    // So low that the two bodies are beside each other, and both within the width of the lane.
    const { game } = await above(0.9);
    const [up, down] = [
      { x: 3.9, y: 0.9 },
      { x: 4.5, y: 0 },
    ];
    for (const its of [up, down]) {
      for (const theirs of [up, down]) {
        const isSame = its === theirs;
        const [from, to] = [
          { ...its, z: -6 },
          { ...theirs, z: -9 },
        ];
        const at = withPlayer(game.start, { ...to, health: 1e6 });

        const yaw = yawTo(from, to);
        const waits = { ...from, phase: 'approach', circleTicks: 0, yaw } as const;
        const { state } = play(game, withMonster(at, waits), [{}]);
        expect(monsterOf(state).phase).toBe(isSame ? 'windup' : 'approach');

        // And a pounce that has begun hits nobody on the other floor.
        const strip = { ...from, yaw: 0, length: 5, width: 1.4 };
        const lane = {
          ...strip,
          ground: groundOf([FLOOR, box([-4, 4], [0, 0.9], [-12, -4])], strip),
        };
        const strikes = { ...from, yaw: 0, lane, phase: 'strike', length: JAGUAR_STRIKE } as const;
        const { types } = play(game, withMonster(at, strikes), still(JAGUAR_STRIKE - 1));
        expect(types.includes('hit')).toBe(isSame);
      }
    }
  });

  it('ends a pounce in the tick in which it slips off, and falls straight down', async () => {
    const { game } = await above(1.5);
    const lane = { x: 3.4, y: 1.5, z: -6, yaw: -Math.PI / 4, length: 5, width: 1.4 };
    const strikes = { ...lane, lane, phase: 'strike', length: JAGUAR_STRIKE } as const;
    const from = withPlayer(withMonster(game.start, strikes), { x: 6, z: -8.6 });
    const { states, types } = play(game, from, still(60));
    const attacks = states.map(monsterOf).filter(({ phase }) => phase === 'strike');
    expect(attacks.every(({ onGround }) => onGround)).toBe(true);
    const falls = states.map(monsterOf).filter(({ onGround }) => !onGround);
    expect(falls.length).toBeGreaterThan(15);
    expect(
      falls.every(({ phase, lane, speed }) => phase === 'recover' && !lane && speed === 0),
    ).toBe(true);
    expect(falls.at(-1)?.x).toBeCloseTo(falls[0]?.x ?? 0);
    expect(types).not.toContain('hit');
  });

  it('gets round the corner of a pit, however near to it it stands', async () => {
    // The pit takes the quarter in the south-west, and home is across its corner.
    const solids = [box([-20, 20], [-1, 0], [-40, 0]), box([0, 20], [-1, 0], [0, 20])];
    const start0 = { x: 10, y: 0, z: -30, yaw: 0 };
    const game = await start({ solids, start: start0, monsters: [jaguar(8, 6)] });
    for (const near of [0.004, 0.02, 0.05, 0.1, 0.2]) {
      const from = withMonster(game.start, { x: -near, z: -0.001, health: 10 });
      const { state } = play(game, from, still(900));
      expect(monsterOf(state).health, `${near}`).toBe(JAGUAR.health);
    }
  });

  it('never stays in a player on whom it lands', async () => {
    const { game } = await above(1.5);
    for (const [x, z] of [
      [0, -3.4],
      [0.2, -3.1],
      [0, -2.8],
    ] as const) {
      const falls = { x, z, y: 1.9, onGround: false, phase: 'approach' as const, yaw: Math.PI };
      const from = withPlayer(withMonster(game.start, falls), { z, x: 0, health: 1e6 });
      const { states } = play(game, from, still(90));
      expect(states.some((one) => monsterOf(one).y > 1 && monsterOf(one).y < 1.8)).toBe(true);
      const apart = states.map((one) => distance(monsterOf(one), one.player));
      // One that pounces reaches the player, so only the time before that counts.
      expect(Math.max(...apart.slice(25, 50))).toBeGreaterThan(
        PLAYER_RADIUS + JAGUAR.radius - 0.01,
      );
    }
  });

  it('falls when it is pushed off or dies in the air, and only so far as it is pushed', async () => {
    const { game } = await above(1.5);
    const shove = { yaw: Math.PI, metres: 2, tick: 1, length: SHOVE_TICKS };
    const pushed = withMonster(game.start, { z: -4.6, phase: 'stagger', length: 48, shove });
    const end = monsterOf(play(game, withPlayer(pushed, { z: 9 }), still(40)).state);
    expect(end.y).toBe(0);
    expect(end.z).toBeCloseTo(-2.6, 0);
    // A push in the air does not put it on the floor at once.
    const low = withMonster(pushed, { y: 0.6, z: -3, onGround: false });
    const heights = play(game, withPlayer(low, { z: 9 }), still(20)).states.map(
      (one) => monsterOf(one).y,
    );
    expect(heights.at(-1)).toBe(0);
    for (const [i, y] of heights.entries()) expect((heights[i - 1] ?? y) - y).toBeLessThan(0.1);
    const dead = { phase: 'dead', length: 96, y: 1.5, z: -2, onGround: false } as const;
    expect(monsterOf(play(game, withMonster(game.start, dead), still(40)).state).y).toBe(0);
  });
});

describe('a jaguar on ice that melts', () => {
  it('is at home again, and never hangs over the water', async () => {
    const game = await start({
      ...{ solids: [FLOOR_NORTH, FLOOR_SOUTH], fallBelow: -1.5, monsters: [jaguar(0, -7)] },
      objects: [{ id: 'pool', kind: 'water', ...box([-20, 20], [-3, -0.15], [-5, -1.5]) }],
    });
    for (const z of [-3.25, -2.6]) {
      const on = withMonster(game.start, { z, y: -0.15, phase: 'approach', circleTicks: 900 });
      const objects = on.objects.map((object) => ({ ...object, frozenTicks: 3, solid: true }));
      const { states } = play(game, { ...on, objects }, still(600));
      expect(monsterOf(states[2] ?? on).z).toBeCloseTo(z, 0);
      for (const state of states.slice(4)) {
        expect(monsterOf(state).z < -4.9 || monsterOf(state).z > -1.6).toBe(true);
      }
    }
  });
});

describe('several jaguars', () => {
  it('decide each for itself', async () => {
    const pair = [jaguar(-1.5, -8, { id: 'one' }), jaguar(1.5, -8, { id: 'other' })];
    const game = await start({ monsters: pair });
    const pairs = (phase: MonsterPhase) =>
      Array.from({ length: 60 }, (_, i) => {
        const monsters = game.start.monsters.map((one) => ({ ...one, phase, tick: 9, length: 9 }));
        return play(game, { ...game.start, tick: i * 37, monsters }, [{}]).state.monsters;
      });
    const alike = pairs('recover').filter(([one, other]) => one?.rushes === other?.rushes);
    expect(alike.length).toBeLessThan(45);
    const both = pairs('strike').filter(([one, other]) => one?.circleTicks === other?.circleTicks);
    expect(both.length).toBeLessThan(10);
  });

  it('never attack more than two at once, and none waits for ever', async () => {
    const places = [-6, -3, 0, 3, 6].map((x) => jaguar(x, -7, { id: `jaguar ${x}` }));
    const game = await start({ monsters: places });
    const { states, events } = play(game, withPlayer(game.start, { health: 1e6 }), still(3600));
    const attacking = states.map(
      ({ monsters }) =>
        monsters.filter(({ phase }) => phase === 'windup' || phase === 'strike').length,
    );
    expect(Math.max(...attacking)).toBe(MOST_ATTACKERS);
    // They keep out of each other's way, except when one pounces past another.
    const isNear = (one: MonsterState, other: MonsterState): boolean =>
      one.phase === 'approach' && other.phase === 'approach' && distance(one, other) < 0.9;
    const crowded = states.filter(({ monsters }) =>
      monsters.some((one, i) => monsters.slice(i + 1).some((other) => isNear(one, other))),
    );
    expect(crowded.length).toBeLessThan(states.length / 20);
    for (const { id } of places) {
      const attacks = events.filter(
        (event) => event.type === 'monster-phase' && event.who === id && event.phase === 'windup',
      );
      expect(attacks.length, id).toBeGreaterThan(3);
    }
  });
});

describe('the body of a jaguar', () => {
  it('blocks walking and sprinting, but nobody is trapped behind it', async () => {
    // Its region is so small that it does not care.
    const region = { minX: -0.1, maxX: 0.1, minZ: -4.1, maxZ: -3.9 };
    const corner = [
      FLOOR,
      box([-0.9, -0.4], [0, 3], [-6, 0.5]),
      box([0.4, 0.9], [0, 3], [-6, 0.5]),
    ];
    const game = await start({ solids: corner, monsters: [jaguar(0, -4, { region })] });
    const north = hold(200, { moveForward: 1, sprint: true });
    const { state } = play(game, game.start, north);
    expect(state.player.z).toBeCloseTo(-4 + JAGUAR.radius + PLAYER_RADIUS, 1);
    // Even from inside of it, between two walls, there is a way out.
    const inside = withPlayer(game.start, { z: -3.9 });
    const { state: out } = play(game, inside, hold(60, { moveForward: -1 }));
    expect(out.player.z).toBeGreaterThan(-1);
  });

  it('pushes nobody into a pit', async () => {
    const floor = { ...ahead(3, 1, 6), y: -1 };
    const region = { minX: -1, maxX: 1, minZ: -2.9, maxZ: -2.8 };
    const game = await start({ solids: [floor], monsters: [jaguar(0, -2.85, { region })] });
    const between = withPlayer(game.start, { z: -3.05 });
    expect(play(game, between, still(60)).types).not.toContain('fell');
  });
});

describe('the dead', () => {
  it('lie still, hurt nobody and are in nobody’s way', async () => {
    const game = await start({ monsters: [jaguar(0, -4)] });
    const { state } = play(game, withMonster(game.start, { health: 1, phase: 'approach' }), [
      { ...press('cast'), aimYaw: Math.atan2(0.6, 4), aimPitch: -0.22 },
      ...still(200),
    ]);
    const dead = monsterOf(state);
    expect(dead).toMatchObject({ phase: 'dead', health: 0, speed: 0, tick: 96, length: 96 });
    expect(play(game, state, hold(200, { moveForward: 1 })).types).toEqual([]);
  });
});
