import { describe, expect, it } from 'vitest';
import { Capture } from './capture.ts';
import { Session, watch, type Mode } from './session.ts';

type Answer = 'yes' | 'refuse' | 'no raw movement' | 'yes, by event only';

/** A page and a canvas that answer as browsers do. */
function openPage(answers: Answer[]) {
  const surface = {} as HTMLElement;
  const asked: (PointerLockOptions | undefined)[] = [];
  let focused = true;
  let holder: HTMLElement | null = null;
  const page = Object.assign(new EventTarget(), {
    hasFocus: () => focused,
    hidden: false,
    exitPointerLock: () => {
      give(null);
    },
  }) as unknown as Document;
  Object.defineProperty(page, 'pointerLockElement', { get: () => holder });
  const give = (to: HTMLElement | null): void => {
    holder = to;
    page.dispatchEvent(new Event('pointerlockchange'));
  };
  surface.requestPointerLock = (options) => {
    asked.push(options);
    const answer = answers.shift() ?? 'yes';
    const fail = (name: string) => Promise.reject(new DOMException('No', name));
    if (answer === 'refuse') return fail('SecurityError');
    if (answer === 'no raw movement') return fail('NotSupportedError');
    if (answer === 'yes') give(surface);
    else
      queueMicrotask(() => {
        give(surface);
      });
    return (answer === 'yes' ? Promise.resolve() : undefined) as Promise<void>;
  };
  const window = Object.assign(new EventTarget(), { document: page }) as unknown as Window;
  const waits: number[] = [];
  const capture = new Capture(surface, page, (milliseconds) => {
    waits.push(milliseconds);
    return Promise.resolve();
  });
  const modes: Mode[] = [];
  const session = new Session(capture, (mode) => modes.push(mode));
  watch(session, capture, window);
  const leave = (): void => {
    focused = false;
    window.dispatchEvent(new Event('blur'));
  };
  return { page, window, capture, session, modes, waits, asked, give, leave };
}

describe('holding the mouse', () => {
  it('asks for movement without acceleration, and does without where there is none', async () => {
    const { capture, asked, waits } = openPage(['no raw movement', 'yes']);
    expect(await capture.take()).toBe(true);
    expect(asked).toEqual([{ unadjustedMovement: true }, undefined]);
    expect(waits).toEqual([]);
  });

  it('knows browsers that answer only with an event', async () => {
    const { capture } = openPage(['yes, by event only']);
    expect(await capture.take()).toBe(true);
  });

  it('goes on asking for more than a second after a refusal, and gives up in the end', async () => {
    const patient = openPage(['refuse', 'refuse', 'refuse']);
    expect(await patient.capture.take()).toBe(true);
    const never = openPage(Array.from({ length: 99 }, () => 'refuse' as const));
    expect(await never.capture.take()).toBe(false);
    const waited = never.waits.reduce((sum, wait) => sum + wait, 0);
    expect(waited).toBeGreaterThan(1200);
    expect(waited).toBeLessThan(3000);
  });
});

describe('when the game runs', () => {
  it('runs from a click to the loss of the mouse, and again after another click', async () => {
    const { session, modes, give } = openPage([]);
    expect(session.mode).toBe('start');
    await session.play();
    give(null);
    expect(session.mode).toBe('paused');
    await session.play();
    expect(modes).toEqual(['asking', 'playing', 'paused', 'asking', 'playing']);
  });

  it('stops and lets the mouse go when the page loses the focus', async () => {
    const { session, leave, page } = openPage([]);
    await session.play();
    leave();
    expect(session.mode).toBe('paused');
    expect(page.pointerLockElement).toBeNull();
  });

  it('stops when the page is hidden', async () => {
    const { session, page } = openPage([]);
    await session.play();
    Object.assign(page, { hidden: true });
    page.dispatchEvent(new Event('visibilitychange'));
    expect(session.mode).toBe('paused');
  });

  it('does not start behind the back of someone who left while it was asking', async () => {
    const { session, leave, page } = openPage(['refuse', 'yes']);
    const playing = session.play();
    leave();
    await playing;
    expect(session.mode).toBe('paused');
    expect(page.pointerLockElement).toBeNull();
  });

  it('listens to the last of two clicks, whichever is answered first', async () => {
    for (const first of [0, 1] as const) {
      const answers: ((held: boolean) => void)[] = [];
      const capture = {
        held: true,
        released: 0,
        take: () => new Promise<boolean>((resolve) => answers.push(resolve)),
        release: () => {
          capture.released++;
        },
      };
      const session = new Session(capture, () => undefined);
      const clicks = [session.play()];
      session.lost();
      capture.released = 0;
      clicks.push(session.play());
      answers[first]?.(true);
      answers[1 - first]?.(true);
      await Promise.all(clicks);
      expect(session.mode).toBe('playing');
      expect(capture.released).toBe(0);
    }
  });

  it('gives back a mouse that arrives after the focus was lost', async () => {
    let answer: (held: boolean) => void = () => undefined;
    const capture = {
      held: false,
      take: () => new Promise<boolean>((resolve) => (answer = resolve)),
      release: () => {
        capture.held = false;
      },
    };
    const session = new Session(capture, () => undefined);
    const playing = session.play();
    session.lost();
    capture.held = true;
    answer(true);
    await playing;
    expect(session.mode).toBe('paused');
    expect(capture.held).toBe(false);
  });

  it('says so when the browser keeps the mouse', async () => {
    const { session } = openPage(Array.from({ length: 99 }, () => 'refuse' as const));
    await session.play();
    expect(session.mode).toBe('refused');
    // The next click asks again.
    const again = session.play();
    expect(session.mode).toBe('asking');
    await again;
  });
});
