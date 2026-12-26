import { describe, expect, it } from 'vitest';
import { SOUND_NAMES, SOUNDS, USUAL_LOUDNESS, type SoundName } from './sounds.ts';
import { loudnessOf, noise, PEAK, RATE, synthesize } from './synth.ts';

const made = new Map(
  SOUND_NAMES.map((name) => [
    name,
    synthesize(SOUNDS[name].layers, USUAL_LOUDNESS + SOUNDS[name].level),
  ]),
);
const sound = (name: SoundName): Float32Array => made.get(name) ?? new Float32Array();
const peak = (samples: Float32Array): number =>
  samples.reduce((most, sample) => Math.max(most, Math.abs(sample)), 0);

/** How far two sounds have to be apart, from 0 to 1. */
const CLEARLY = 0.11;

const BANDS = 18;
/** The parts of a sound that the ear tells apart, in seconds. Its length follows from them. */
const PARTS = [0, 0.05, 0.1, 0.2, 0.4, 0.8, 2.1];

/** What the ear goes by: how loud each pitch is, from 60 Hz to 11 kHz, in each part of a sound. */
function print(samples: Float32Array): number[] {
  const bands = Array.from({ length: BANDS }, (_, i) => 60 * (11_000 / 60) ** (i / (BANDS - 1)));
  const energies = PARTS.slice(1).flatMap((end, i) => {
    const part = samples.subarray((PARTS[i] ?? 0) * RATE, end * RATE);
    return bands.map((pitch) => energy(part, pitch));
  });
  // What is far softer than the loudest is not noticed.
  const most = Math.max(...energies);
  const loud = energies.map((value) => Math.max(0, 25 + 10 * Math.log10(value / most + 1e-9)));
  const mean = loud.reduce((sum, value) => sum + value, 0) / loud.length;
  const size = Math.hypot(...loud.map((value) => value - mean));
  return loud.map((value) => (value - mean) / size);
}

/** The energy around one pitch: a filter that lets through a third of an octave. */
function energy(samples: Float32Array, pitch: number): number {
  const width = Math.sin((2 * Math.PI * pitch) / RATE) * 0.23;
  const turn = 2 * Math.cos((2 * Math.PI * pitch) / RATE);
  let [in1, in2, out1, out2, sum] = [0, 0, 0, 0, 0];
  for (const sample of samples) {
    const out = (width * (sample - in2) + turn * out1 - (1 - width) * out2) / (1 + width);
    [in2, in1, out2, out1] = [in1, sample, out1, out];
    sum += out * out;
  }
  return sum;
}

/** 0 is the same, and 1 no more alike than chance. */
const apart = (a: readonly number[], b: readonly number[]): number =>
  1 - a.reduce((sum, value, i) => sum + value * (b[i] ?? 0), 0);

describe('every sound', () => {
  it.each(SOUND_NAMES)('%s is as loud as meant, unclipped, and begins and ends softly', (name) => {
    const samples = sound(name);
    expect(peak(samples)).toBeLessThanOrEqual(PEAK);
    expect(Math.abs(loudnessOf(samples) - USUAL_LOUDNESS - SOUNDS[name].level)).toBeLessThan(1);
    expect(Math.abs(samples[0] ?? 1)).toBeLessThan(0.05);
    // Quiet for the last hundredth of a second, and nothing at the very end.
    expect(peak(samples.subarray(-RATE / 100))).toBeLessThan(peak(samples) * 0.05);
    expect(Math.abs(samples.at(-1) ?? 1)).toBe(0);
    const seconds = samples.length / RATE;
    expect(seconds).toBeGreaterThan(0.05);
    expect(seconds).toBeLessThan(2.1);
  });

  it('is the same every time', () => {
    const { layers, level } = SOUNDS.burn;
    expect(synthesize(layers, USUAL_LOUDNESS + level)).toEqual(sound('burn'));
  });

  it('differs more from every other than from itself, played a little higher', () => {
    const prints = SOUND_NAMES.map((name) => ({ name, seen: print(sound(name)) }));
    const itself = prints.map(({ name, seen }) => {
      // Leaving out every so manieth sample plays it higher.
      const every = Math.max(2, Math.round(1 / SOUNDS[name].varies));
      return apart(seen, print(sound(name).filter((_, i) => i % every !== 0)));
    });
    expect(Math.max(...itself)).toBeLessThan(CLEARLY);
    const close = prints.flatMap((a, i) =>
      prints.slice(i + 1).map((b) => ({ pair: [a.name, b.name], by: apart(a.seen, b.seen) })),
    );
    expect(close.filter(({ by }) => by < CLEARLY)).toEqual([]);
  });

  it('is louder when it warns than when it does not matter', () => {
    const loud = (name: SoundName) => loudnessOf(sound(name));
    for (const warning of ['windup-jaguar', 'warn-darts'] as const) {
      for (const name of SOUND_NAMES) {
        if (name === 'windup-jaguar' || name === 'warn-darts') continue;
        expect(loud(warning), name).toBeGreaterThan(loud(name));
      }
    }
    expect(loud('step')).toBeLessThan(loud('roll') - 5);
  });

  it('has a warning that lasts until the attack', () => {
    // 30 ticks for the jaguar, 24 for the darts.
    expect(sound('windup-jaguar').length / RATE).toBeCloseTo(0.45, 1);
    expect(sound('warn-darts').length / RATE).toBeGreaterThan(0.4);
  });
});

describe('loudness', () => {
  it('counts what is low less, and twice as much as 6 dB more', () => {
    const tone = (pitch: number, gain: number) =>
      Float32Array.from(
        { length: RATE / 2 },
        (_, i) => gain * Math.sin((2 * Math.PI * pitch * i) / RATE),
      );
    expect(loudnessOf(tone(1000, 0.5)) - loudnessOf(tone(1000, 0.25))).toBeCloseTo(6, 1);
    expect(loudnessOf(tone(40, 0.5))).toBeLessThan(loudnessOf(tone(1000, 0.5)) - 3);
    expect(loudnessOf(tone(4000, 0.5))).toBeGreaterThan(loudnessOf(tone(500, 0.5)) + 2);
  });

  it('has noise that is even around nothing', () => {
    const next = noise(3);
    const mean = Array.from({ length: 10_000 }, next).reduce((sum, n) => sum + n, 0) / 10_000;
    expect(Math.abs(mean)).toBeLessThan(0.03);
  });
});
