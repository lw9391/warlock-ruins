import { describe, expect, it } from 'vitest';
import { CAMERA } from '../game/tuning.ts';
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

describe('a pause', () => {
  it('forgets presses made before it and during it', () => {
    const input = new Input();
    input.down('Space');
    input.scroll(200);
    input.active = false;
    expect(input.down('Mouse0')).toBe(false);
    input.turn(50, 50);
    input.scroll(200);
    input.active = true;
    expect(input.take()).toMatchObject({ pressed: [], aimYaw: 0, aimPitch: 0 });
    input.down('Space');
    expect(input.take().pressed).toEqual(['roll']);
  });

  it('knows afterwards what is still held, and what is not', () => {
    const input = new Input();
    input.down('KeyW');
    input.down('KeyD');
    input.active = false;
    input.up('KeyW');
    input.down('ShiftLeft');
    input.active = true;
    expect(input.take()).toMatchObject({ moveForward: 0, moveRight: 1, sprint: true });
  });
});

describe('the mouse', () => {
  it('turns right and down, and down is up when inverted', () => {
    const input = new Input();
    input.turn(100, 50);
    expect(input.take()).toMatchObject({ aimYaw: -0.2, aimPitch: -0.1 });
    input.mouse = { sensitivity: 2, invertY: true };
    input.turn(-100, 50);
    expect(input.look.yaw).toBeCloseTo(0.2);
    expect(input.look.pitch).toBeCloseTo(0.1);
  });

  it('stops at the highest and lowest view, and turns back at once', () => {
    const input = new Input();
    input.turn(0, -99_999);
    expect(input.look.pitch).toBe(CAMERA.highestPitch);
    input.turn(0, 10);
    expect(input.look.pitch).toBeCloseTo(CAMERA.highestPitch - 0.02);
    input.turn(0, 99_999);
    expect(input.look.pitch).toBe(CAMERA.lowestPitch);
  });

  it('chooses the next spell with the wheel, round and round', () => {
    const input = new Input();
    input.scroll(100);
    expect(input.take('ember').pressed).toEqual(['spell-2']);
    expect(input.take('force').pressed).toEqual([]);
    input.scroll(100);
    expect(input.take('frost').pressed).toEqual(['spell-1']);
    input.scroll(-100);
    expect(input.take('ember').pressed).toEqual(['spell-3']);
    // A soft wheel or a touchpad sends many small steps.
    for (let i = 0; i < 5; i++) input.scroll(10);
    expect(input.take('ember').pressed).toEqual([]);
    input.scroll(10);
    expect(input.take('ember').pressed).toEqual(['spell-2']);
  });
});

describe('the page', () => {
  function openPage() {
    const input = new Input();
    const surface = new EventTarget();
    const document = { pointerLockElement: null as EventTarget | null };
    const page = Object.assign(new EventTarget(), { document });
    listen(input, page as unknown as Window, surface as HTMLElement);
    const send = (target: EventTarget, type: string, data: object = {}): Event => {
      const event = Object.assign(new Event(type, { cancelable: true }), data);
      target.dispatchEvent(event);
      return event;
    };
    const key = (type: 'keydown' | 'keyup', code: string, more: object = {}): Event =>
      send(page, type, { code, key: code, shiftKey: code.startsWith('Shift'), ...more });
    return { input, page, surface, send, key, document };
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

  it('goes on sprinting after the page lost the focus, as soon as anything shows Shift is held', () => {
    const { input, page, send, key } = openPage();
    key('keydown', 'ShiftLeft');
    send(page, 'blur');
    expect(input.take().sprint).toBe(false);
    send(page, 'mouseup', { button: 0, shiftKey: true });
    expect(input.take().sprint).toBe(true);
    key('keyup', 'ShiftLeft', { shiftKey: false });
    expect(input.take().sprint).toBe(false);
  });

  it('turns the view only while it holds the mouse', () => {
    const { input, page, surface, send, document } = openPage();
    send(page, 'mousemove', { movementX: 10, movementY: 0 });
    expect(input.look.yaw).toBe(0);
    document.pointerLockElement = surface;
    send(page, 'mousemove', { movementX: 10, movementY: 0 });
    expect(input.look.yaw).toBeCloseTo(-0.02);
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
