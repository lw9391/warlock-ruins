import { describe, expect, it } from 'vitest';
import { createState } from '../game/game.ts';
import { Script } from './test-hook.ts';

describe('scripts for tests', () => {
  it('hands out one intent per tick, then nothing', async () => {
    const script = new Script();
    expect(script.take()).toBeUndefined();
    const played = script.play([{ moveForward: 1 }, { pressed: ['roll'] }]);
    const after = (tick: number) => ({ ...createState(), tick });
    expect(script.take()).toMatchObject({ moveForward: 1, pressed: [] });
    script.ticked(after(1));
    expect(script.take()).toMatchObject({ moveForward: 0, pressed: ['roll'] });
    script.ticked(after(2));
    // More ticks may run before anyone can look.
    expect(script.take()).toBeUndefined();
    script.ticked(after(3));
    expect((await played).tick).toBe(2);
  });

  it('refuses two scripts at once', () => {
    const script = new Script();
    void script.play([{}]);
    expect(() => script.play([{}])).toThrow();
  });
});
