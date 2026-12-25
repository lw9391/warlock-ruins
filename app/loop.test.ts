import { beforeAll, describe, expect, it } from 'vitest';
import type { GameEvent } from '../game/events.ts';
import { Game } from '../game/game.ts';
import { IDLE, type Intent } from '../game/intent.ts';
import type { GameState } from '../game/state.ts';
import { MAX_TICKS_PER_FRAME, TICKS_PER_SECOND } from '../game/tuning.ts';
import { GREY_ROOM } from '../levels/grey-room.ts';
import { Input } from './input.ts';
import { Loop } from './loop.ts';

const TICK_MS = 1000 / TICKS_PER_SECOND;

let game: Game;
beforeAll(async () => {
  game = await Game.create(GREY_ROOM);
});

const step = (state: GameState, intent: Intent) => game.step(state, intent);

/** A made-up player who turns, stops, sprints and presses keys. */
function scripted(tick: number): Intent {
  return {
    ...IDLE,
    moveForward: tick % 90 < 60 ? 1 : 0,
    moveRight: Math.sin(tick / 17),
    sprint: tick % 50 > 30,
    aimYaw: tick / 40,
    pressed: tick % 23 === 0 ? ['spell-previous', 'roll', 'spell-2'] : [],
  };
}

/** Plays the script with the given frame lengths, repeated, and returns every state and event. */
function play(frames: readonly number[], ticks: number) {
  const states: GameState[] = [];
  const events: GameEvent[] = [];
  const loop: Loop = new Loop({
    initial: game.start,
    step,
    nextIntent: () => {
      states.push(loop.current);
      return scripted(states.length);
    },
    onTick: (_state, list) => events.push(...list),
  });
  let now = 0;
  for (let i = 0; states.length <= ticks; i++) {
    loop.frame(now);
    now += frames[i % frames.length] ?? TICK_MS;
  }
  return {
    states: states.slice(0, ticks + 1),
    events: events.filter((event) => event.tick <= ticks),
  };
}

describe('the same intents give the same game', () => {
  let expected: ReturnType<typeof play>;
  beforeAll(() => {
    expected = play([TICK_MS], 600);
  });

  it.each([
    ['30 fps', [1000 / 30]],
    ['50 fps', [20]],
    ['144 fps', [1000 / 144]],
    ['240 fps', [1000 / 240]],
    ['uneven frames', [3, 41, 16, 7, 0, 30, 12.5]],
    ['a freeze now and then', [16, 16, 16, 900]],
  ])('at %s', (_name, frames) => {
    const result = play(frames, 600);
    expect(result.states).toEqual(expected.states);
    expect(result.events).toEqual(expected.events);
    expect(result.events.length).toBeGreaterThan(50);
  });
});

function countingLoop() {
  let ticks = 0;
  const loop = new Loop({
    initial: game.start,
    step,
    nextIntent: () => {
      ticks++;
      return { ...IDLE, moveForward: 1 };
    },
  });
  return { loop, ticks: () => ticks };
}

describe('time', () => {
  it('runs one tick per 1/60 s, whatever the frame rate', () => {
    for (const fps of [24, 60, 75, 144]) {
      const { loop, ticks } = countingLoop();
      for (let i = 0; i <= fps * 10; i++) loop.frame((i * 1000) / fps);
      expect(Math.abs(ticks() - 600)).toBeLessThanOrEqual(1);
    }
  });

  it('slows down instead of jumping ahead after a long frame', () => {
    const { loop, ticks } = countingLoop();
    loop.frame(0);
    loop.frame(5000);
    expect(ticks()).toBe(MAX_TICKS_PER_FRAME);
    loop.frame(5000 + TICK_MS * 1.5);
    expect(ticks()).toBeLessThanOrEqual(MAX_TICKS_PER_FRAME + 2);
  });

  it('ignores a clock that goes back', () => {
    const { loop, ticks } = countingLoop();
    loop.frame(100);
    loop.frame(50);
    expect(ticks()).toBe(0);
    expect(loop.blend).toBe(0);
  });

  it('does not count the time spent in a pause', () => {
    const { loop, ticks } = countingLoop();
    loop.frame(0);
    loop.paused = true;
    loop.frame(1000);
    loop.paused = false;
    loop.frame(1000 + TICK_MS / 2);
    expect(ticks()).toBe(0);
  });

  it('blends between the last two states', () => {
    const { loop } = countingLoop();
    loop.frame(0);
    loop.frame(TICK_MS * 2.25);
    expect([loop.previous.tick, loop.current.tick]).toEqual([1, 2]);
    expect(loop.blend).toBeCloseTo(0.25);
  });
});

describe('key presses are never lost or doubled', () => {
  const start = (): GameState => ({
    ...game.start,
    player: { ...game.start.player, previousSpell: 'force' },
  });

  /** Q goes from one spell to the other, so every press shows, a doubled one too. */
  function playing(initial: GameState = start()) {
    const input = new Input();
    const used: string[] = [];
    const loop = new Loop({
      initial,
      step,
      nextIntent: () => input.take(),
      onTick: (_state, events) => {
        used.push(...events.map((event) => (event.type === 'spell-chosen' ? event.spell : '')));
      },
    });
    let now = 0;
    loop.frame(now);
    return {
      input,
      loop,
      used,
      frame: (ticks: number) => {
        loop.frame((now += ticks * TICK_MS));
      },
    };
  }

  it('keeps a press through frames without a tick', () => {
    const { input, used, frame } = playing();
    input.down('KeyQ');
    input.up('KeyQ');
    frame(0.3);
    frame(0.3);
    expect(used).toEqual([]);
    frame(0.5);
    expect(used).toEqual(['force']);
    frame(5);
    expect(used).toEqual(['force']);
  });

  it('gives a press to one tick only when a frame runs five', () => {
    const { input, used, frame } = playing();
    input.down('KeyQ');
    frame(5.01);
    expect(used).toEqual(['force']);
  });

  it('keeps two quick presses of one key apart, and the order of different keys', () => {
    const { input, used, frame } = playing();
    for (const code of ['KeyQ', 'Digit3', 'KeyQ']) {
      input.down(code);
      input.up(code);
    }
    frame(1.01);
    expect(used).toEqual(['force', 'frost', 'force']);
  });

  it('does not press again while the browser repeats a held key', () => {
    const { input, used, frame } = playing();
    for (let i = 0; i < 10; i++) {
      input.down('KeyQ', i > 0);
      frame(1.01);
    }
    expect(used).toEqual(['force']);
  });

  it('uses a press made during hit-stop right after it', () => {
    const { input, loop, used, frame } = playing({ ...start(), hitStop: 4 });
    frame(1.01);
    input.down('KeyQ');
    frame(1);
    expect(used).toEqual([]);
    frame(3);
    expect(loop.current.tick).toBe(1);
    expect(used).toEqual(['force']);
  });

  it('keeps a press made just before a pause', () => {
    const { input, loop, used, frame } = playing();
    input.down('KeyQ');
    loop.paused = true;
    frame(3);
    loop.paused = false;
    expect(used).toEqual([]);
    frame(1.01);
    expect(used).toEqual(['force']);
  });
});
