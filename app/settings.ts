/** What the player can change on the pause screen. */
export interface Settings {
  /** How far the view turns for a movement of the mouse. 1 is normal. */
  readonly sensitivity: number;
  /** Moving the mouse up looks down. */
  readonly invertY: boolean;
  /** From 0, silent, to 1. */
  readonly volume: number;
}

export const DEFAULT_SETTINGS: Settings = { sensitivity: 1, invertY: false, volume: 0.7 };

/** Smallest and largest value of what has a slider. */
export const RANGE = {
  sensitivity: [0.2, 3],
  volume: [0, 1],
} as const;

/** All of an owner's GitHub Pages sites share one storage, so every key starts like this. */
const KEY = 'warlock-ruins:settings';

type Store = Pick<Storage, 'getItem' | 'setItem'>;

/** Anything missing or damaged is replaced by its default. The store may be switched off. */
export function loadSettings(store: () => Store): Settings {
  let saved: unknown;
  try {
    saved = JSON.parse(store().getItem(KEY) ?? 'null');
  } catch {
    saved = null;
  }
  const from = (typeof saved === 'object' && saved !== null ? saved : {}) as Partial<
    Record<keyof Settings, unknown>
  >;
  const number = (name: keyof typeof RANGE): number => {
    const value = from[name];
    if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_SETTINGS[name];
    const [least, most] = RANGE[name];
    return Math.min(most, Math.max(least, value));
  };
  return {
    sensitivity: number('sensitivity'),
    invertY: from.invertY === true,
    volume: number('volume'),
  };
}

export function saveSettings(store: () => Store, settings: Settings): void {
  try {
    store().setItem(KEY, JSON.stringify(settings));
  } catch {
    // The browser keeps nothing. The settings still hold until the page is closed.
  }
}
