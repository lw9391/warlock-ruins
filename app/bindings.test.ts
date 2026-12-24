import { expect, it } from 'vitest';
import { DEFAULT_BINDINGS } from './bindings.ts';

it('has the keys of DESIGN, section 9', () => {
  expect(Object.fromEntries(DEFAULT_BINDINGS)).toEqual({
    KeyW: 'forward',
    KeyA: 'left',
    KeyS: 'back',
    KeyD: 'right',
    Mouse0: 'cast',
    Mouse2: 'sight',
    Space: 'roll',
    ShiftLeft: 'sprint',
    ShiftRight: 'sprint',
    Digit1: 'spell-1',
    Digit2: 'spell-2',
    Digit3: 'spell-3',
    KeyQ: 'spell-previous',
    KeyE: 'use',
    KeyR: 'heal',
  });
});
