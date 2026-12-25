import { showScreen } from '../ui/screen.tsx';
import { Capture } from './capture.ts';
import { Session, watch, type Mode } from './session.ts';
import { loadSettings, RANGE, saveSettings, type Settings } from './settings.ts';

export interface FrontParts {
  /** What holds the mouse while the game runs. */
  readonly surface: HTMLElement;
  /** Where the start and pause screens go. */
  readonly screen: HTMLElement;
  /** Called with false at once: the game waits for the first click. */
  readonly onRun: (running: boolean) => void;
  /** Called at once with what was saved, and after every change. */
  readonly onSettings: (settings: Settings) => void;
  /**
   * Called with true in the click itself, the only moment at which some browsers let sound begin,
   * and with false when the game stops.
   */
  readonly onSound: (on: boolean) => void;
}

const store = (): Storage => localStorage;

/** The start and pause screens, and everything that leads to them and away from them. */
export function openFront(parts: FrontParts): void {
  let settings = loadSettings(store);
  parts.onSettings(settings);

  const show = (mode: Mode): void => {
    parts.onRun(mode === 'playing');
    parts.onSound(mode === 'playing' || mode === 'asking');
    if (mode === 'playing') {
      showScreen(parts.screen, null);
      return;
    }
    showScreen(parts.screen, {
      name: mode,
      choices: settings,
      range: RANGE,
      onChoice: (choices) => {
        settings = choices;
        saveSettings(store, settings);
        parts.onSettings(settings);
        show(session.mode);
      },
      onPlay: () => {
        void session.play();
      },
    });
  };
  const capture = new Capture(parts.surface, document);
  const session = new Session(capture, show);
  watch(session, capture, window);
  show(session.mode);
}
