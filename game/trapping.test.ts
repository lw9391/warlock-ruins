import { beforeAll, describe, expect, it } from 'vitest';
import { Game } from './game.ts';
import type { LevelTrap } from './level.ts';
import { MONSTERS } from './monsters.ts';
import type { GameState } from './state.ts';
import { ahead, box, FLOOR, testLevel } from './test-level.ts';
import { aimAt, hold, play, press, raised, still, withPlayer } from './test-play.ts';

/** Across the way north: first the plate, then the lane. */
const DARTS: LevelTrap = {
  ...{ id: 'darts', kind: 'darts', ...box([-2.1, -2], [0.6, 1.6], [-5, -3]) },
  plate: { minX: -2, maxX: 2, minZ: -2, maxZ: -1 },
  lane: { x: -2, y: 0, z: -4, yaw: -Math.PI / 2, length: 4, width: 2 },
};

let game: Game;
beforeAll(async () => {
  game = await Game.create(
    testLevel({
      solids: [FLOOR, { ...ahead(-8, 1.6, 4) }],
      traps: [DARTS],
      monsters: [
        {
          ...{ id: 'jaguar', kind: 'jaguar', x: 9, y: 0, z: 9, yaw: 0 },
          region: { minX: 8, maxX: 10, minZ: 8, maxZ: 10 },
        },
      ],
    }),
  );
});

const at = (x: number, z: number, y = 0): GameState => withPlayer(game.start, { x, y, z });
const armed = (x: number, z: number, y = 0): GameState => {
  const from = at(x, z, y);
  const traps = from.traps.map((trap) => ({
    ...{ ...trap, phase: 'warning' as const, tick: 24, length: 24 },
  }));
  return { ...from, traps };
};

describe('the dart wall', () => {
  it('waits for a step on its plate, warns for 0.4 s, strikes and rests', () => {
    expect(play(game, at(0, 0), still(60)).types).toEqual([]);
    const { events } = play(game, at(0, -1.5), still(24 + 9 + 60 + 5));
    // Whoever still stands on the plate sets it off again.
    expect(events).toEqual([
      { type: 'trap-phase', who: 'darts', phase: 'warning', tick: 1 },
      { type: 'trap-phase', who: 'darts', phase: 'strike', tick: 25 },
      { type: 'trap-phase', who: 'darts', phase: 'rest', tick: 34 },
      { type: 'trap-phase', who: 'darts', phase: 'ready', tick: 94 },
      { type: 'trap-phase', who: 'darts', phase: 'warning', tick: 94 },
    ]);
  });

  it('hits who runs through, but not who rolls', () => {
    const runs = play(game, at(0, 0), hold(80, { moveForward: 1 }));
    expect(runs.events).toContainEqual(expect.objectContaining({ type: 'hit', by: 'darts' }));
    expect(runs.state.player.health).toBe(4);
    const north = hold(100, { moveForward: 1 });
    // Pressed when the warning has come.
    north[24] = { moveForward: 1, ...press('roll') };
    const rolls = play(game, at(0, 0), north);
    expect(rolls.types).not.toContain('hit');
  });

  it('hits exactly its lane', () => {
    for (let x = -2.45; x < 2.5; x += 0.1) {
      for (let z = -5.45; z < -2.5; z += 0.1) {
        const { types } = play(game, armed(x, z), [{}]);
        const inside = x > -2 && x < 2 && z > -5 && z < -3;
        expect(types.includes('hit'), `${x}, ${z}`).toBe(inside);
      }
    }
  });

  it('does not feel who is still in the air above its plate', () => {
    const above = withPlayer(at(0, -1.5), { y: 0.4, onGround: false });
    const { states, events } = play(game, above, still(20));
    const lands = states.findIndex(({ player }) => player.onGround);
    expect(lands).toBeGreaterThan(5);
    expect(events).toMatchObject([{ type: 'trap-phase', phase: 'warning', tick: lands }]);
  });

  it('flies under whoever stands high enough', async () => {
    const step = await Game.create(
      testLevel({ solids: [FLOOR, { ...ahead(-3, 1.6, 2) }], traps: [DARTS] }),
    );
    const high = { ...armed(0, -4, 1.6), monsters: [] };
    expect(play(step, high, [{}]).types).toEqual(['trap-phase']);
  });

  it('hurts once for each strike', () => {
    const { events } = play(game, armed(0, -4), still(30));
    expect(events.filter(({ type }) => type === 'hit')).toHaveLength(1);
  });

  it('hurts monsters by 20, and they set it off too', () => {
    const step = (z: number, state: GameState): GameState => ({
      ...state,
      monsters: state.monsters.map((monster) => ({ ...monster, x: 0, z })),
    });
    const { state, events } = play(game, step(-4, armed(9, 0)), still(30));
    expect(events).toContainEqual(
      expect.objectContaining({ type: 'hit', who: 'jaguar', by: 'darts', damage: 20 }),
    );
    expect(state.monsters).toMatchObject([{ health: MONSTERS.jaguar.health - 20 }]);
    expect(play(game, step(-1.5, at(9, 0)), [{}]).events).toMatchObject([{ phase: 'warning' }]);
    const dead = (from: GameState): GameState => ({
      ...from,
      monsters: from.monsters.map((one) => ({ ...one, phase: 'dead', tick: 60, length: 60 })),
    });
    expect(play(game, dead(step(-1.5, at(9, 0))), [{}]).events).toEqual([]);
    expect(play(game, dead(step(-4, armed(9, 0))), [{}]).types).not.toContain('hit');
  });

  it('does nothing while it is frozen, not even what it was about to do', () => {
    const aim = aimAt(at(0, -1.5), { x: -2, y: 1.1, z: -4 });
    const from = raised(at(0, -1.5), 'frost');
    const { doing } = from.player;
    if (!doing) throw new Error('The staff is raised');
    const soon = withPlayer(from, { doing: { ...doing, tick: doing.tick - 2 } });
    const { events, state } = play(game, soon, [{}, {}, aim, ...still(490)]);
    expect(events).toMatchObject([
      { type: 'trap-phase', phase: 'warning', tick: 1 },
      { type: 'spell-cast' },
      { type: 'spell-landed', on: 'darts', reacted: true },
      { type: 'reacted', who: 'darts', did: 'freeze' },
      { type: 'trap-phase', phase: 'ready' },
      { type: 'wore-off', who: 'darts', tick: 483 },
      { type: 'trap-phase', phase: 'warning', tick: 483 },
    ]);
    expect(state.traps).toMatchObject([{ phase: 'warning', frozenTicks: 0 }]);
  });
});
