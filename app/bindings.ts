import type { Action } from '../game/intent.ts';

export type Held = 'forward' | 'back' | 'left' | 'right' | 'sprint';
export type Command = Held | Action;

const HELD: ReadonlySet<string> = new Set<Held>(['forward', 'back', 'left', 'right', 'sprint']);

export function isHeld(command: Command): command is Held {
  return HELD.has(command);
}

/**
 * Keys by position on the keyboard (`KeyboardEvent.code`) and mouse buttons as `Mouse0` and so on.
 * Several keys may share a command.
 */
export type Bindings = ReadonlyMap<string, Command>;

/** DESIGN, section 9. */
export const DEFAULT_BINDINGS: Bindings = new Map<string, Command>([
  ['KeyW', 'forward'],
  ['KeyS', 'back'],
  ['KeyA', 'left'],
  ['KeyD', 'right'],
  ['ShiftLeft', 'sprint'],
  ['ShiftRight', 'sprint'],
  ['Mouse0', 'cast'],
  ['Mouse2', 'sight'],
  ['Space', 'roll'],
  ['KeyE', 'use'],
  ['KeyR', 'heal'],
  ['Digit1', 'spell-1'],
  ['Digit2', 'spell-2'],
  ['Digit3', 'spell-3'],
  ['KeyQ', 'spell-previous'],
]);
