import { describe, expect, it } from 'vitest';
import { Script } from './test-hook.ts';

describe('scripts for tests', () => {
  it('hands out one intent per tick, then nothing', async () => {
    const script = new Script();
    expect(script.take()).toBeUndefined();
    const played = script.play([{ moveForward: 1 }, { pressed: ['roll'] }]);
    expect(script.take()).toMatchObject({ moveForward: 1, pressed: [] });
    expect(script.take()).toMatchObject({ moveForward: 0, pressed: ['roll'] });
    expect(script.take()).toBeUndefined();
    await played;
  });

  it('refuses two scripts at once', () => {
    const script = new Script();
    void script.play([{}]);
    expect(() => script.play([{}])).toThrow();
  });
});
