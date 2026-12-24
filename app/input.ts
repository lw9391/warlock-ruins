import type { Action, Intent } from '../game/intent.ts';
import { DEFAULT_BINDINGS, isHeld, type Bindings, type Held } from './bindings.ts';

/**
 * Collects keys and buttons between ticks and hands them out as intents.
 *
 * A press stays in the queue until one tick takes it, whether a frame runs no tick or five.
 */
export class Input {
  readonly #bindings: Bindings;
  readonly #down = new Set<string>();
  /** Keys that went down since the last tick, so that a tap shorter than a tick still counts. */
  readonly #tapped = new Set<string>();
  #pressed: Action[] = [];

  constructor(bindings: Bindings = DEFAULT_BINDINGS) {
    this.#bindings = bindings;
  }

  /** Returns whether the key means anything to the game. */
  down(code: string): boolean {
    const command = this.#bindings.get(code);
    if (command === undefined) return false;
    // The browser repeats a key that is held. Only the first one is a press.
    if (this.#down.has(code)) return true;
    this.#down.add(code);
    if (isHeld(command)) this.#tapped.add(code);
    else this.#pressed.push(command);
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

  /** The intent for one tick. Takes the presses out of the queue. */
  take(): Intent {
    const pressed = this.#pressed;
    this.#pressed = [];
    const intent: Intent = {
      moveRight: this.#axis('right', 'left'),
      moveForward: this.#axis('forward', 'back'),
      sprint: this.#isHeld('sprint'),
      // The mouse comes with task 1.2.
      aimYaw: 0,
      aimPitch: 0,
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

/** Connects the input to a page. */
export function listen(input: Input, page: Window, surface: HTMLElement): void {
  page.addEventListener('keydown', (event) => {
    // Leave the browser's own shortcuts alone, such as Ctrl+R.
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    // Space scrolls and Tab moves the focus, unless the game says it uses them.
    if (input.down(event.code)) event.preventDefault();
  });
  page.addEventListener('keyup', (event) => {
    input.up(event.code);
    // macOS sends no `keyup` for keys that were held together with Cmd.
    if (event.key === 'Meta') input.releaseAll();
  });
  surface.addEventListener('mousedown', (event) => {
    input.down(`Mouse${event.button}`);
  });
  // The button may be released outside the canvas.
  page.addEventListener('mouseup', (event) => {
    input.up(`Mouse${event.button}`);
  });
  surface.addEventListener('contextmenu', (event) => {
    event.preventDefault();
  });
  page.addEventListener('blur', () => {
    input.releaseAll();
  });
}
