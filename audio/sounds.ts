import type { Layer } from './synth.ts';

export interface Sound {
  /** What it stands for, in words. Captions will need them. */
  readonly means: string;
  /** dB louder or softer than usual. Warnings come first, steps last. */
  readonly level: number;
  /** Share by which every play is higher or lower than the last, so that repeats do not tire. */
  readonly varies: number;
  readonly layers: readonly Layer[];
}

/** The same layer several times, each time so many seconds in and at so many times its pitch. */
const repeated = (
  layer: Layer,
  times: readonly (readonly [at: number, pitch: number, gain?: number])[],
): Layer[] =>
  times.map(([at, pitch, gain = 1]) => {
    const higher = (curve: Layer['pitch'] = 0) =>
      typeof curve === 'number' ? curve * pitch : curve.map((value) => value * pitch);
    return {
      ...layer,
      at: (layer.at ?? 0) + at,
      gain: layer.gain * gain,
      ...(layer.pitch !== undefined && { pitch: higher(layer.pitch) }),
      ...(layer.cutoff !== undefined && { cutoff: higher(layer.cutoff) }),
    };
  });

/** Bone or a stone chip that knocks against stone. */
const KNOCK: Layer = {
  source: 'noise',
  gain: 1,
  attack: 0.001,
  decay: 0.07,
  filter: 'band',
  cutoff: 900,
  narrow: 5,
};
const GLASS: Layer = { source: 'sine', pitch: 2100, gain: 0.3, attack: 0.002, decay: 0.45 };
/** A struck bell: its partials are no whole multiples, which makes it metal. */
const bell = (pitch: number, decay: number, gain: number, at = 0): Layer[] =>
  [
    [1, 1, 1],
    [2.01, 0.7, 0.5],
    [2.76, 0.5, 0.35],
    [5.4, 0.25, 0.18],
  ].map(([times = 1, lasts = 1, loud = 1]) => ({
    source: 'sine',
    pitch: pitch * times,
    gain: gain * loud,
    at,
    attack: 0.003,
    decay: decay * lasts,
  }));

/**
 * Every sound of the game, made by `synth.ts` while it loads: there are no sound files. Each has
 * one thing that no other has, so that it is known without looking: fire hisses and crackles,
 * Force is a thump from below, Frost rings high like glass, Sight sings, monsters growl, traps
 * rattle, and only what does good has clear notes.
 */
export const SOUNDS = {
  // Spells
  gather: {
    means: 'light gathers at the staff',
    level: -7,
    varies: 0.03,
    layers: [
      {
        ...{ source: 'noise', gain: 0.5, attack: 0.28, decay: 0.09 },
        ...{ filter: 'band', cutoff: [500, 2600], narrow: 2.2 },
      },
      { source: 'triangle', pitch: [180, 420], gain: 0.4, attack: 0.28, decay: 0.09 },
    ],
  },
  'cast-ember': {
    means: 'a flame leaps from the staff',
    level: 0,
    varies: 0.06,
    layers: [
      { source: 'noise', gain: 0.5, decay: 0.05, filter: 'high', cutoff: 2500 },
      {
        ...{ source: 'noise', gain: 1.1, attack: 0.025, decay: 0.3 },
        ...{ filter: 'band', cutoff: [450, 1900, 700], narrow: 1.4 },
      },
      { source: 'saw', pitch: [130, 260, 120], gain: 0.25, decay: 0.2, filter: 'low', cutoff: 900 },
      { source: 'crackle', pitch: 90, gain: 0.5, at: 0.06, decay: 0.35 },
    ],
  },
  'cast-force': {
    means: 'air is pushed away',
    level: 1,
    varies: 0.05,
    layers: [
      { source: 'sine', pitch: [190, 62, 44], gain: 1.2, decay: 0.42 },
      { source: 'noise', gain: 0.9, decay: 0.16, filter: 'low', cutoff: [900, 160] },
      {
        ...{ source: 'noise', gain: 0.35, at: 0.05, attack: 0.08, decay: 0.3 },
        ...{ filter: 'band', cutoff: [900, 260], narrow: 0.9 },
      },
    ],
  },
  'cast-frost': {
    means: 'the staff strikes the ground, cold breath and thin ice',
    level: 0,
    varies: 0.05,
    layers: [
      { source: 'sine', pitch: [150, 70], gain: 0.9, decay: 0.12 },
      { source: 'noise', gain: 0.6, decay: 0.03, filter: 'low', cutoff: 1800 },
      {
        ...{ source: 'noise', gain: 0.5, attack: 0.05, decay: 0.4 },
        ...{ filter: 'high', cutoff: [7000, 4200] },
      },
      ...repeated(GLASS, [
        [0, 1],
        [0.03, 1.37],
        [0.07, 1.82],
        [0.1, 2.45, 0.7],
        [0.16, 1.62, 0.6],
      ]),
    ],
  },
  sight: {
    means: 'a choir breathes in',
    level: 0,
    varies: 0.01,
    layers: [
      ...[330, 332.5, 495, 661].map((pitch): Layer => ({
        ...{ source: 'triangle', pitch, gain: 0.28, attack: 0.22, hold: 0.15, decay: 0.8 },
        vibrato: { rate: 5.2, depth: 0.006 },
      })),
      {
        ...{ source: 'noise', gain: 0.12, attack: 0.5, decay: 0.5 },
        ...{ filter: 'band', cutoff: [800, 3200], narrow: 3 },
      },
    ],
  },
  land: {
    means: 'a spell bursts on stone',
    level: -2,
    varies: 0.09,
    layers: [
      { source: 'noise', gain: 0.8, decay: 0.1, filter: 'band', cutoff: [3200, 700] },
      { source: 'sine', pitch: [150, 70], gain: 0.5, decay: 0.14 },
      {
        source: 'crackle',
        pitch: 240,
        gain: 1,
        at: 0.02,
        decay: 0.34,
        filter: 'high',
        cutoff: 1800,
      },
    ],
  },
  fizzle: {
    means: 'the wrong spell goes out',
    level: -2,
    varies: 0.05,
    layers: [
      {
        ...{ source: 'square', pitch: [210, 180, 82], gain: 0.35, attack: 0.01, decay: 0.3 },
        ...{ filter: 'low', cutoff: [900, 220], flutter: { rate: 21, depth: 0.9 } },
      },
      // Water on a flame.
      {
        ...{ source: 'noise', gain: 0.3, attack: 0.03, decay: 0.42 },
        ...{ filter: 'high', cutoff: [4200, 6500], flutter: { rate: 31, depth: 0.5 } },
      },
    ],
  },
  refused: {
    means: 'not yet, or no mana',
    level: -7,
    varies: 0.02,
    layers: repeated(
      { source: 'square', pitch: 196, gain: 0.5, decay: 0.05, filter: 'low', cutoff: 1100 },
      [
        [0, 1],
        [0.075, 0.84],
      ],
    ),
  },
  choose: {
    means: 'another spell',
    level: -9,
    varies: 0.02,
    layers: [{ source: 'triangle', pitch: [780, 1040], gain: 0.6, decay: 0.06 }],
  },

  // What spells do
  ignite: {
    means: 'a fire catches',
    level: 0,
    varies: 0.04,
    layers: [
      {
        ...{ source: 'noise', gain: 1, attack: 0.09, decay: 0.7 },
        ...{ filter: 'low', cutoff: [250, 1100, 420], flutter: { rate: 13, depth: 0.45 } },
      },
      { source: 'crackle', pitch: 60, gain: 0.7, at: 0.1, decay: 0.9 },
      { source: 'sine', pitch: [70, 105], gain: 0.5, attack: 0.08, decay: 0.4 },
    ],
  },
  burn: {
    means: 'dry vines burn away',
    level: 0,
    varies: 0.04,
    layers: [
      { source: 'crackle', pitch: [500, 260, 60], gain: 1.4, attack: 0.05, hold: 0.45, decay: 0.7 },
      {
        ...{ source: 'noise', gain: 0.4, attack: 0.15, hold: 0.3, decay: 0.7 },
        ...{ filter: 'band', cutoff: [900, 2600], narrow: 0.8 },
      },
    ],
  },
  grind: {
    means: 'a stone block slides',
    level: 0,
    varies: 0.04,
    layers: [
      {
        ...{ source: 'noise', gain: 1.4, attack: 0.03, hold: 0.27, decay: 0.12 },
        ...{ filter: 'band', cutoff: [210, 260, 190], narrow: 2.5 },
        flutter: { rate: 38, depth: 0.8 },
      },
      {
        ...{ source: 'noise', gain: 0.35, attack: 0.03, hold: 0.25, decay: 0.1 },
        ...{ filter: 'band', cutoff: 1300, narrow: 2, flutter: { rate: 47, depth: 0.9 } },
      },
      { source: 'sine', pitch: [95, 48], gain: 1.1, at: 0.33, decay: 0.22 },
    ],
  },
  freeze: {
    means: 'water turns to ice',
    level: 0,
    varies: 0.04,
    layers: [
      ...repeated({ ...GLASS, decay: 0.7 }, [
        [0, 0.62],
        [0.08, 0.83],
        [0.17, 1.11],
        [0.27, 1.48],
      ]),
      ...repeated({ ...KNOCK, cutoff: 3200, gain: 0.8, decay: 0.05 }, [
        [0.02, 1],
        [0.11, 1.3],
        [0.15, 0.8],
        [0.24, 1.6],
        [0.31, 1.2],
      ]),
    ],
  },
  thaw: {
    means: 'ice breaks and melts',
    level: 1,
    varies: 0.04,
    layers: [
      ...repeated({ ...KNOCK, cutoff: 1900, gain: 1.2, decay: 0.09, narrow: 3 }, [
        [0, 1],
        [0.05, 0.7],
        [0.13, 0.85],
      ]),
      ...repeated({ source: 'sine', pitch: [520, 980], gain: 0.4, attack: 0.004, decay: 0.09 }, [
        [0.2, 1],
        [0.33, 1.3],
        [0.42, 0.8],
        [0.58, 1.1],
      ]),
    ],
  },
  reveal: {
    means: 'something hidden shows itself',
    level: 0,
    varies: 0.01,
    layers: [...bell(587, 0.8, 0.5), ...bell(880, 1, 0.5, 0.13), ...bell(1319, 1.1, 0.3, 0.26)],
  },
  hide: {
    means: 'it hides again',
    level: -4,
    varies: 0.01,
    layers: [
      { source: 'sine', pitch: [1319, 587], gain: 0.4, attack: 0.35, decay: 0.15 },
      { source: 'sine', pitch: [660, 294], gain: 0.4, attack: 0.35, decay: 0.15 },
    ],
  },

  // The player
  'hit-taken': {
    means: 'you are hurt',
    level: 3,
    varies: 0.05,
    layers: [
      { source: 'noise', gain: 1.1, decay: 0.05, filter: 'high', cutoff: 1400 },
      { source: 'saw', pitch: [420, 110], gain: 0.8, decay: 0.26, filter: 'low', cutoff: 1800 },
      { source: 'sine', pitch: [160, 48], gain: 1, decay: 0.32 },
    ],
  },
  dodge: {
    means: 'an attack passes through you',
    level: 0,
    varies: 0.04,
    layers: [
      {
        ...{ source: 'noise', gain: 0.9, attack: 0.1, decay: 0.32 },
        ...{ filter: 'band', cutoff: [900, 4600, 1500], narrow: 2.6 },
      },
      { source: 'sine', pitch: [880, 1760], gain: 0.16, attack: 0.1, decay: 0.35 },
    ],
  },
  roll: {
    means: 'cloth sweeps over the ground',
    level: -5,
    varies: 0.08,
    layers: [
      {
        ...{ source: 'noise', gain: 0.8, attack: 0.05, decay: 0.45 },
        ...{ filter: 'band', cutoff: [220, 480, 200], narrow: 0.9 },
      },
      ...repeated(
        { source: 'noise', gain: 1.3, attack: 0.012, decay: 0.09, filter: 'low', cutoff: 170 },
        [
          [0.13, 1],
          [0.34, 0.8],
        ],
      ),
    ],
  },
  step: {
    means: 'a step',
    level: -13,
    varies: 0.12,
    layers: [
      { source: 'noise', gain: 1, attack: 0.004, decay: 0.07, filter: 'low', cutoff: [700, 240] },
      {
        source: 'noise',
        gain: 0.3,
        at: 0.015,
        attack: 0.01,
        decay: 0.06,
        filter: 'high',
        cutoff: 2600,
      },
    ],
  },
  'touch-down': {
    means: 'you land after a fall',
    level: -3,
    varies: 0.06,
    layers: [
      { source: 'sine', pitch: [105, 46], gain: 1, decay: 0.2 },
      { source: 'noise', gain: 0.9, decay: 0.12, filter: 'low', cutoff: [1300, 260] },
      {
        source: 'noise',
        gain: 0.25,
        at: 0.07,
        attack: 0.04,
        decay: 0.2,
        filter: 'band',
        cutoff: 1500,
      },
    ],
  },
  drink: {
    means: 'you drink',
    level: -2,
    varies: 0.05,
    // The cork, and the last gulp with the sip that heals (HEAL_SIP_TICK).
    layers: [
      { source: 'sine', pitch: [420, 900], gain: 0.5, at: 0.42, decay: 0.05 },
      ...repeated({ source: 'sine', pitch: [240, 330, 620], gain: 0.8, attack: 0.02, decay: 0.1 }, [
        [0.72, 1],
        [0.88, 1.12],
        [1.04, 1.22],
      ]),
    ],
  },
  healed: {
    means: 'your health comes back',
    level: 0,
    varies: 0,
    layers: [262, 330, 392, 523].map((pitch, i) => ({
      ...{ source: 'triangle', pitch, gain: 0.35, at: i * 0.07, attack: 0.03, decay: 0.8 },
    })),
  },
  spilled: {
    means: 'the drink is spilled',
    level: -2,
    varies: 0.05,
    layers: [
      ...repeated({ ...GLASS, pitch: 1500, decay: 0.12, gain: 0.35 }, [
        [0, 1],
        [0.03, 1.41],
      ]),
      ...repeated({ source: 'sine', pitch: [700, 260], gain: 0.5, attack: 0.005, decay: 0.1 }, [
        [0.05, 1],
        [0.14, 0.8],
        [0.21, 0.65],
      ]),
    ],
  },
  fell: {
    means: 'you fall into the depth',
    level: 0,
    varies: 0.02,
    layers: [
      {
        ...{ source: 'noise', gain: 0.7, attack: 0.1, decay: 0.95 },
        ...{ filter: 'band', cutoff: [3200, 1100, 250], narrow: 1.5 },
      },
      { source: 'sine', pitch: [990, 110], gain: 0.45, attack: 0.05, decay: 0.9 },
    ],
  },
  death: {
    means: 'you die',
    level: 1,
    varies: 0,
    layers: [
      ...[110, 131, 165].map((pitch): Layer => ({
        ...{ source: 'saw', pitch: [pitch * 2, pitch * 1.9, pitch], gain: 0.35, attack: 0.04 },
        ...{ hold: 0.25, decay: 1.1, filter: 'low', cutoff: [1100, 180] },
      })),
      { source: 'sine', pitch: [70, 38], gain: 0.9, decay: 0.9 },
    ],
  },
  return: {
    means: 'you stand at the shrine again',
    level: -1,
    varies: 0,
    layers: [
      ...[196, 294, 392, 588].map((pitch, i): Layer => ({
        ...{ source: 'triangle', pitch, gain: 0.3, at: i * 0.05, attack: 0.45, decay: 0.8 },
        ...{ filter: 'low', cutoff: [400, 2600] },
      })),
    ],
  },
  shrine: {
    means: 'the shrine answers',
    level: 0,
    varies: 0,
    layers: [...bell(196, 2, 0.7), ...bell(294, 1.6, 0.35, 0.02), ...bell(784, 1.2, 0.2, 0.18)],
  },

  // Danger
  notice: {
    means: 'a monster has seen you',
    level: -1,
    varies: 0.07,
    layers: [
      {
        ...{ source: 'saw', pitch: [92, 118, 84], gain: 0.9, attack: 0.05, hold: 0.1, decay: 0.3 },
        ...{ filter: 'band', cutoff: [420, 640, 380], narrow: 1.8 },
        flutter: { rate: 27, depth: 0.8 },
      },
    ],
  },
  'windup-jaguar': {
    means: 'the jaguar is about to pounce',
    level: 4,
    varies: 0.04,
    layers: [
      // Rises until the pounce, 0.4 s in.
      {
        ...{ source: 'saw', pitch: [85, 120, 230], gain: 1, attack: 0.02, hold: 0.32, decay: 0.12 },
        ...{ filter: 'band', cutoff: [500, 900, 2300], narrow: 1.6 },
        flutter: { rate: [22, 60], depth: 0.75 },
      },
      {
        ...{ source: 'noise', gain: 0.35, attack: 0.12, hold: 0.22, decay: 0.1 },
        ...{ filter: 'band', cutoff: [900, 3000], narrow: 1.5 },
      },
    ],
  },
  'warn-darts': {
    means: 'darts are about to fly',
    level: 4,
    varies: 0.02,
    layers: [
      { source: 'square', pitch: 130, gain: 0.5, decay: 0.09, filter: 'low', cutoff: 1500 },
      // A ratchet that is quicker and higher until the darts fly, 0.4 s in.
      ...repeated(
        { ...KNOCK, cutoff: 2600, narrow: 9, gain: 1.6, decay: 0.045 },
        [0, 0.09, 0.165, 0.225, 0.275, 0.315, 0.35, 0.38].map((at, i) => [at, 1 + i * 0.09]),
      ),
    ],
  },
  pounce: {
    means: 'the jaguar leaps',
    level: 2,
    varies: 0.05,
    layers: [
      {
        ...{ source: 'saw', pitch: [330, 260, 110], gain: 0.9, attack: 0.01, hold: 0.12 },
        ...{ decay: 0.4, filter: 'band', cutoff: [2600, 1900, 700], narrow: 1.1 },
        flutter: { rate: 44, depth: 0.55 },
      },
      {
        ...{ source: 'noise', gain: 0.8, attack: 0.03, decay: 0.35 },
        ...{ filter: 'band', cutoff: [1200, 3200, 900], narrow: 1 },
      },
    ],
  },
  darts: {
    means: 'darts fly',
    level: 2,
    varies: 0.05,
    layers: repeated(
      {
        ...{ source: 'noise', gain: 1, attack: 0.002, decay: 0.09 },
        ...{ filter: 'band', cutoff: [6500, 1800], narrow: 2.2 },
      },
      [
        [0, 1],
        [0.02, 1.15],
        [0.045, 0.9],
        [0.065, 1.1],
        [0.09, 0.95],
      ],
    ),
  },
  'hit-given': {
    means: 'your spell strikes a monster',
    level: 0,
    varies: 0.07,
    layers: [
      { source: 'noise', gain: 1, decay: 0.025, filter: 'high', cutoff: 3500 },
      { ...KNOCK, cutoff: 1500, gain: 2.2, decay: 0.11, narrow: 3 },
      { source: 'triangle', pitch: [520, 210], gain: 0.8, decay: 0.13 },
    ],
  },
  stagger: {
    means: 'a monster reels',
    level: 1,
    varies: 0.04,
    layers: [
      ...repeated({ ...KNOCK, cutoff: 620, gain: 1.8 }, [
        [0, 1],
        [0.09, 0.8],
      ]),
      {
        ...{ source: 'triangle', pitch: [760, 330], gain: 0.5, attack: 0.03, decay: 0.55 },
        vibrato: { rate: 9, depth: 0.16 },
      },
    ],
  },
  slowed: {
    means: 'frost clings to a monster',
    level: -1,
    varies: 0.04,
    layers: [
      ...repeated({ ...GLASS, pitch: [1900, 1300], decay: 0.35 }, [
        [0, 1],
        [0.05, 0.71],
      ]),
      {
        source: 'noise',
        gain: 0.5,
        attack: 0.02,
        decay: 0.3,
        filter: 'band',
        cutoff: [3600, 900],
        narrow: 2,
      },
    ],
  },
  'monster-death': {
    means: 'a monster falls apart',
    level: 1,
    varies: 0.05,
    layers: [
      {
        source: 'saw',
        pitch: [150, 45],
        gain: 0.7,
        decay: 0.45,
        filter: 'low',
        cutoff: [900, 200],
      },
      ...repeated({ ...KNOCK, gain: 1.4 }, [
        [0.16, 1],
        [0.25, 1.4],
        [0.31, 0.75],
        [0.42, 1.15, 0.9],
        [0.5, 1.5, 0.7],
        [0.63, 0.9, 0.6],
        [0.78, 1.3, 0.4],
      ]),
      {
        ...{ source: 'noise', gain: 0.25, at: 0.2, attack: 0.15, decay: 0.7 },
        ...{ filter: 'low', cutoff: [1200, 300] },
      },
    ],
  },
} as const satisfies Readonly<Record<string, Sound>>;

export type SoundName = keyof typeof SOUNDS;
export const SOUND_NAMES = Object.keys(SOUNDS) as readonly SoundName[];

/** dB below full (see `loudnessOf`) of a sound whose `level` is 0. */
export const USUAL_LOUDNESS = -20;
