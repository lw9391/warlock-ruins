import type { Action, Intent } from '../game/intent.ts';
import type { Spell } from '../game/spells.ts';
import { CAMERA } from '../game/tuning.ts';
import { DEFAULT_BINDINGS, isHeld, type Bindings, type Held } from './bindings.ts';
import type { Settings } from './settings.ts';

/** How far the view turns for one step of the mouse at normal sensitivity, in radians. */
const TURN_PER_STEP = 0.002;
/** Turning the wheel this far, in pixels, chooses the next spell. Most wheels send 100 a notch. */
const NOTCH = 60;
/** What a browser means by one line, for those that count the wheel in lines. */
const PIXELS_PER_LINE = 30;

const SPELL_KEYS: readonly (readonly [Spell, Action])[] = [
  ['ember', 'spell-1'],
  ['force', 'spell-2'],
  ['frost', 'spell-3'],
];

/**
 * Collects keys and buttons between ticks and hands them out as intents.
 *
 * A press stays in the queue until one tick takes it, whether a frame runs no tick or five. Only a
 * pause empties the queue: after it nothing happens that was not asked for after it. What is held
 * down is followed through a pause, so walking goes on with a key that never came up.
 */
export class Input {
  /** Where the player looks, in radians, up to date at every moment. */
  look = { yaw: 0, pitch: 0 };
  mouse: Pick<Settings, 'sensitivity' | 'invertY'> = { sensitivity: 1, invertY: false };
  readonly #bindings: Bindings;
  #active = true;
  /** How far the wheel was turned since the last spell it chose, in pixels. */
  #wheel = 0;
  /** Spells to go on by, towards the last one or, below 0, the first. */
  #spells = 0;
  readonly #down = new Set<string>();
  /** Keys that went down since the last tick, so that a tap shorter than a tick still counts. */
  readonly #tapped = new Set<string>();
  #pressed: Action[] = [];

  constructor(bindings: Bindings = DEFAULT_BINDINGS) {
    this.#bindings = bindings;
  }

  /** Whether the game runs. While it does not, no key is claimed and no press is kept. */
  get active(): boolean {
    return this.#active;
  }

  set active(active: boolean) {
    this.#active = active;
    this.#pressed = [];
    this.#tapped.clear();
    this.#wheel = this.#spells = 0;
  }

  /** The mouse moved this many steps to the right and down. */
  turn(right: number, down: number): void {
    if (!this.#active) return;
    const turn = TURN_PER_STEP * this.mouse.sensitivity;
    const pitch = this.look.pitch - down * turn * (this.mouse.invertY ? -1 : 1);
    this.look = {
      yaw: this.look.yaw - right * turn,
      // Stops here and not in the rules, so that the way back begins at once.
      pitch: Math.min(CAMERA.highestPitch, Math.max(CAMERA.lowestPitch, pitch)),
    };
  }

  /** The wheel was turned down this many pixels. */
  scroll(down: number): void {
    if (!this.#active) return;
    // Turning back counts from where it turned.
    if (this.#wheel * down < 0) this.#wheel = 0;
    this.#wheel += down;
    const notches = Math.trunc(this.#wheel / NOTCH);
    if (notches === 0) return;
    this.#wheel = 0;
    this.#spells += Math.sign(notches);
  }

  /**
   * Returns whether the key means anything to the game. `repeat` is true when the browser says so
   * again about a key that is held.
   */
  down(code: string, repeat = false): boolean {
    const command = this.#bindings.get(code);
    if (command === undefined) return false;
    this.#down.add(code);
    // Trust the browser on what is a repeat, not our own list of held keys: `releaseAll` may have
    // forgotten a key that is still held, and a key's `up` may never have come. For a direction a
    // repeat shows that it is still held, so walking goes on after the page lost the focus.
    if (!this.#active) return false;
    if (isHeld(command)) this.#tapped.add(code);
    else if (!repeat) this.#pressed.push(command);
    return true;
  }

  up(code: string): void {
    this.#down.delete(code);
  }

  /** The page lost the keyboard, so no `up` will come. Presses already made still count. */
  releaseAll(): void {
    this.#down.clear();
    this.#tapped.clear();
  }

  /** The intent for one tick. Takes the presses out of the queue. The wheel goes on from `chosen`. */
  take(chosen: Spell = 'ember'): Intent {
    const pressed = this.#pressed;
    this.#pressed = [];
    if (this.#spells !== 0) {
      const count = SPELL_KEYS.length;
      const at = SPELL_KEYS.findIndex(([spell]) => spell === chosen) + this.#spells;
      const key = SPELL_KEYS[((at % count) + count) % count];
      if (key) pressed.push(key[1]);
      this.#spells = 0;
    }
    const intent: Intent = {
      moveRight: this.#axis('right', 'left'),
      moveForward: this.#axis('forward', 'back'),
      sprint: this.#isHeld('sprint'),
      aimYaw: this.look.yaw,
      aimPitch: this.look.pitch,
      pressed,
    };
    this.#tapped.clear();
    return intent;
  }

  #axis(positive: Held, negative: Held): number {
    return Number(this.#isHeld(positive)) - Number(this.#isHeld(negative));
  }

  #isHeld(command: Held): boolean {
    for (const codes of [this.#down, this.#tapped]) {
      for (const code of codes) if (this.#bindings.get(code) === command) return true;
    }
    return false;
  }
}

/** Connects the input to a page. The mouse turns the view only while `surface` holds it. */
export function listen(input: Input, page: Window, surface: HTMLElement): void {
  // Shift does not repeat, so after the page lost the focus nothing but the other events tells
  // that it is still held. And Windows may leave out one `keyup` when both were down.
  const checkShift = ({ shiftKey }: KeyboardEvent | MouseEvent): void => {
    if (shiftKey) {
      input.down('ShiftLeft', true);
      return;
    }
    input.up('ShiftLeft');
    input.up('ShiftRight');
  };
  page.addEventListener('keydown', (event) => {
    checkShift(event);
    // Leave the browser's own shortcuts alone, such as Ctrl+R.
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    // Space scrolls and Tab moves the focus, unless the game says it uses them.
    if (input.down(event.code, event.repeat)) event.preventDefault();
  });
  page.addEventListener('keyup', (event) => {
    input.up(event.code);
    checkShift(event);
    // macOS sends no `keyup` for keys that were held together with Cmd.
    if (event.key === 'Meta') input.releaseAll();
  });
  surface.addEventListener('mousedown', (event) => {
    input.down(`Mouse${event.button}`);
  });
  // The button may be released outside the canvas, and pressed on the pause screen.
  page.addEventListener('mouseup', (event) => {
    checkShift(event);
    input.up(`Mouse${event.button}`);
  });
  page.addEventListener('mousemove', (event) => {
    checkShift(event);
    if (page.document.pointerLockElement === surface) input.turn(event.movementX, event.movementY);
  });
  surface.addEventListener(
    'wheel',
    ({ deltaY, deltaMode }) => {
      input.scroll(deltaMode === 0 ? deltaY : deltaY * PIXELS_PER_LINE);
    },
    { passive: true },
  );
  surface.addEventListener('contextmenu', (event) => {
    event.preventDefault();
  });
  page.addEventListener('blur', () => {
    input.releaseAll();
  });
}
