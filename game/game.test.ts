import { describe, expect, it } from 'vitest';
import { createState, step, type GameState } from './game.ts';
import { IDLE, type Intent } from './intent.ts';
import { RUN_SPEED, SPRINT_SPEED, TICKS_PER_SECOND } from './tuning.ts';

function run(state: GameState, intent: Intent, ticks: number): GameState {
  for (let i = 0; i < ticks; i++) state = step(state, intent).state;
  return state;
}

describe('moving', () => {
  const second = (intent: Partial<Intent>) =>
    run(createState(), { ...IDLE, ...intent }, TICKS_PER_SECOND).player;

  it('covers the run and sprint speeds in one second', () => {
    expect(second({ moveForward: 1 }).z).toBeCloseTo(-RUN_SPEED);
    expect(second({ moveForward: 1, sprint: true }).z).toBeCloseTo(-SPRINT_SPEED);
  });

  it('is not faster on a diagonal', () => {
    const { x, z } = second({ moveForward: 1, moveRight: 1 });
    expect(Math.hypot(x, z)).toBeCloseTo(RUN_SPEED);
    expect(x).toBeGreaterThan(0);
    expect(z).toBeLessThan(0);
  });

  it('is slower with a half-pressed stick', () => {
    expect(second({ moveForward: 0.5 }).z).toBeCloseTo(-RUN_SPEED / 2);
  });

  it('moves relative to the aim direction', () => {
    const left = second({ moveForward: 1, aimYaw: Math.PI / 2 });
    expect(left.x).toBeCloseTo(-RUN_SPEED);
    expect(left.z).toBeCloseTo(0);
  });
});

describe('step', () => {
  it('does not change the state it was given', () => {
    const state = createState();
    const copy = structuredClone(state);
    step(state, { ...IDLE, moveForward: 1, pressed: ['roll'] });
    expect(state).toEqual(copy);
  });

  it('uses presses in the order they were made', () => {
    const { events } = step(createState(), { ...IDLE, pressed: ['spell-2', 'cast', 'spell-1'] });
    expect(events.map((event) => event.action)).toEqual(['spell-2', 'cast', 'spell-1']);
  });
});

describe('hit-stop', () => {
  const frozen: GameState = { ...createState(), tick: 10, hitStop: 3 };

  it('holds the world and the tick count still', () => {
    const state = run(frozen, { ...IDLE, moveForward: 1 }, 3);
    expect(state.tick).toBe(10);
    expect(state.player).toEqual(frozen.player);
    expect(run(state, { ...IDLE, moveForward: 1 }, 1).tick).toBe(11);
  });

  it('keeps a press and uses it once, on the first tick after it', () => {
    let state = frozen;
    const seen: string[] = [];
    for (const pressed of [['roll'], [], ['cast'], ['use'], []] as const) {
      const result = step(state, { ...IDLE, pressed });
      state = result.state;
      seen.push(...result.events.map((event) => `${event.tick} ${event.action}`));
    }
    expect(seen).toEqual(['11 roll', '11 cast', '11 use']);
  });
});
