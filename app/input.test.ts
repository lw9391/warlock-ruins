import { describe, expect, it } from 'vitest';
import { Input, listen } from './input.ts';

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

  it('counts a new press even if the last release never came', () => {
    const input = new Input();
    input.down('Space');
    input.down('Space', true);
    input.down('Space');
    expect(input.take().pressed).toEqual(['roll', 'roll']);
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

describe('the page', () => {
  function openPage() {
    const input = new Input();
    const page = new EventTarget();
    const surface = new EventTarget();
    listen(input, page as Window, surface as HTMLElement);
    const send = (target: EventTarget, type: string, data: object = {}): Event => {
      const event = Object.assign(new Event(type, { cancelable: true }), data);
      target.dispatchEvent(event);
      return event;
    };
    const key = (type: 'keydown' | 'keyup', code: string, more: object = {}): Event =>
      send(page, type, { code, key: code, shiftKey: code.startsWith('Shift'), ...more });
    return { input, page, surface, send, key };
  }

  it('does not press again when a key is still held after the page lost the focus', () => {
    const { input, page, send, key } = openPage();
    key('keydown', 'KeyE');
    expect(input.take().pressed).toEqual(['use']);
    send(page, 'blur');
    key('keydown', 'KeyE', { repeat: true });
    expect(input.take().pressed).toEqual([]);
    key('keyup', 'KeyE');
    key('keydown', 'KeyE');
    expect(input.take().pressed).toEqual(['use']);
  });

  it('does not press again when Cmd is let go while a key is held', () => {
    const { input, key } = openPage();
    key('keydown', 'Space');
    input.take();
    key('keyup', 'MetaLeft', { key: 'Meta' });
    key('keydown', 'Space', { repeat: true });
    expect(input.take().pressed).toEqual([]);
  });

  it.each(['ctrlKey', 'metaKey', 'altKey'])('leaves shortcuts with %s to the browser', (held) => {
    const { input, key } = openPage();
    expect(key('keydown', 'KeyR', { [held]: true }).defaultPrevented).toBe(false);
    // The other key is let go first, and R goes on repeating.
    key('keydown', 'KeyR', { repeat: true });
    expect(input.take().pressed).toEqual([]);
  });

  it('stops walking when the page loses the focus, and goes on if the key is still held', () => {
    const { input, page, send, key } = openPage();
    key('keydown', 'KeyW');
    send(page, 'blur');
    expect(input.take().moveForward).toBe(0);
    key('keydown', 'KeyW', { repeat: true });
    expect(input.take().moveForward).toBe(1);
    key('keyup', 'KeyW');
    expect(input.take().moveForward).toBe(0);
  });

  it('stops walking after Cmd, which swallows the other keyup', () => {
    const { input, key } = openPage();
    key('keydown', 'KeyW');
    input.take();
    key('keyup', 'MetaLeft', { key: 'Meta' });
    expect(input.take().moveForward).toBe(0);
  });

  it('stops sprinting even if the keyup of one Shift never comes', () => {
    const { input, key } = openPage();
    key('keydown', 'ShiftLeft');
    key('keydown', 'ShiftRight');
    expect(input.take().sprint).toBe(true);
    key('keyup', 'ShiftRight', { shiftKey: false });
    expect(input.take().sprint).toBe(false);
  });

  it('goes on sprinting while other keys are pressed and let go', () => {
    const { input, key } = openPage();
    key('keydown', 'ShiftLeft');
    key('keydown', 'KeyW', { shiftKey: true });
    key('keyup', 'KeyW', { shiftKey: true });
    input.take();
    expect(input.take().sprint).toBe(true);
  });

  it('counts each click once, also when the button is let go outside the canvas', () => {
    const { input, page, surface, send } = openPage();
    for (let i = 0; i < 2; i++) {
      send(surface, 'mousedown', { button: 0 });
      send(page, 'mouseup', { button: 0 });
    }
    send(surface, 'mousedown', { button: 2 });
    expect(input.take().pressed).toEqual(['cast', 'cast', 'sight']);
    expect(send(surface, 'contextmenu').defaultPrevented).toBe(true);
  });

  it('stops the browser from scrolling with Space, but not from reloading with F5', () => {
    const { key } = openPage();
    expect(key('keydown', 'Space').defaultPrevented).toBe(true);
    expect(key('keydown', 'F5').defaultPrevented).toBe(false);
  });
});
