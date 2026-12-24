import { describe, expect, it } from 'vitest';
import { Input } from './input.ts';

describe('held keys', () => {
  it('turns keys into a direction', () => {
    const input = new Input();
    input.down('KeyW');
    input.down('KeyA');
    expect(input.take()).toMatchObject({ moveForward: 1, moveRight: -1, sprint: false });
    input.up('KeyA');
    input.down('KeyS');
    expect(input.take()).toMatchObject({ moveForward: 0, moveRight: 0 });
  });

  it('counts a tap that is shorter than a tick, for one tick', () => {
    const input = new Input();
    input.down('KeyW');
    input.up('KeyW');
    expect(input.take().moveForward).toBe(1);
    expect(input.take().moveForward).toBe(0);
  });

  it('keeps sprinting when one of two keys for it is released', () => {
    const input = new Input();
    input.down('ShiftLeft');
    input.down('ShiftRight');
    input.take();
    input.up('ShiftLeft');
    expect(input.take().sprint).toBe(true);
    input.up('ShiftRight');
    expect(input.take().sprint).toBe(false);
  });

  it('stops moving when the page loses the keyboard, but keeps the presses', () => {
    const input = new Input();
    input.down('KeyW');
    input.down('Space');
    input.releaseAll();
    expect(input.take()).toMatchObject({ moveForward: 0, pressed: ['roll'] });
    input.down('Space');
    expect(input.take().pressed).toEqual(['roll']);
  });

  it('does not claim keys the game does not use', () => {
    const input = new Input();
    expect(input.down('F5')).toBe(false);
    expect(input.down('KeyW')).toBe(true);
  });
});
