/** Samples in a second of everything made here. */
export const RATE = 44_100;

/** One number, or several that follow each other evenly over the length of a layer. */
export type Curve = number | readonly number[];

/** A sound is made of layers: often a sharp attack, a body and a tail. All times are in seconds. */
export interface Layer {
  /** `crackle` is single sparks, `pitch` of them in a second. */
  readonly source: 'sine' | 'triangle' | 'saw' | 'square' | 'noise' | 'crackle';
  /** Hz. Noise has none. */
  readonly pitch?: Curve;
  readonly gain: number;
  readonly at?: number;
  readonly attack?: number;
  readonly hold?: number;
  /** Until a hundredth is left. */
  readonly decay: number;
  readonly filter?: 'low' | 'high' | 'band';
  /** Hz. */
  readonly cutoff?: Curve;
  /** How narrow the filter is. 0.7 is plain. */
  readonly narrow?: number;
  /** Louder and softer: how often in a second, and how much of it, up to 1. */
  readonly flutter?: { readonly rate: Curve; readonly depth: number };
  /** Higher and lower: how often in a second, and how far as a share of the pitch. */
  readonly vibrato?: { readonly rate: number; readonly depth: number };
}

/** Samples between two looks at the curves, which change slowly. */
const STEP = 16;
/** The last part of every sound goes to nothing, so that it does not end with a click. */
const FADE = 0.012;
/** Samples may not go beyond this, of 1. The rest is for several sounds at once. */
export const PEAK = 0.9;

export const lengthOf = ({ at = 0, attack = 0, hold = 0, decay }: Layer): number =>
  at + attack + hold + decay;

/** Adds the layers up and brings them to a loudness in dB (see `loudnessOf`). Always the same. */
export function synthesize(layers: readonly Layer[], loudness: number): Float32Array<ArrayBuffer> {
  const sound = new Float32Array(Math.ceil((Math.max(...layers.map(lengthOf)) + FADE) * RATE));
  layers.forEach((layer, i) => {
    addLayer(sound, layer, noise(i * 7919 + layers.length));
  });
  removeRumble(sound);
  // Twice, since rounding off the peaks takes a little loudness away.
  for (let i = 0; i < 2; i++) {
    const gain = 10 ** ((loudness - loudnessOf(sound)) / 20);
    for (let k = 0; k < sound.length; k++) sound[k] = roundOff((sound[k] ?? 0) * gain);
  }
  const fade = Math.round(FADE * RATE);
  for (let k = 0; k < fade; k++) {
    const at = sound.length - 1 - k;
    sound[at] = (sound[at] ?? 0) * (k / fade);
  }
  return sound;
}

/**
 * How loud the loudest tenth of a second is, in dB below full. Ears hear little of what is low, so
 * that counts less, and what is high counts more: the same weights as in broadcasting (BS.1770),
 * though over a shorter time, since these sounds are short.
 */
export function loudnessOf(sound: Float32Array): number {
  const shelf = biquad(
    [1.5308412300503478, -2.6509799951547297, 1.169079079921587],
    [-1.6636551132560204, 0.7125954280732254],
  );
  const high = biquad([1, -2, 1], [-1.9891696736297957, 0.9891990357870394]);
  const window = Math.round(RATE / 10);
  const squares = new Float32Array(sound.length);
  let [sum, most] = [0, 0];
  for (let i = 0; i < sound.length; i++) {
    squares[i] = high(shelf(sound[i] ?? 0)) ** 2;
    sum += (squares[i] ?? 0) - (i >= window ? (squares[i - window] ?? 0) : 0);
    most = Math.max(most, sum);
  }
  return 10 * Math.log10(most / window + 1e-12);
}

/** A filter made of the last two samples of what goes in and what comes out. */
function biquad(
  [b0, b1, b2]: readonly [number, number, number],
  [a1, a2]: readonly [number, number],
): (sample: number) => number {
  let [first, second] = [0, 0];
  return (sample) => {
    const out = b0 * sample + first;
    first = b1 * sample - a1 * out + second;
    second = b2 * sample - a2 * out;
    return out;
  };
}

function addLayer(sound: Float32Array, layer: Layer, random: () => number): void {
  const { source, at = 0, attack = 0.002, hold = 0, decay, gain, filter, narrow = 0.7 } = layer;
  const length = attack + hold + decay;
  const count = Math.floor(length * RATE);
  const start = Math.round(at * RATE);
  let [phase, flutter, spark] = [0, 0, 0];
  // The two memories of a state variable filter, which stays calm while its cutoff moves.
  let [first, second] = [0, 0];
  let [pitch, cut, loud] = [0, 0, 0];
  for (let i = 0; i < count; i++) {
    const time = i / RATE;
    if (i % STEP === 0) {
      const share = i / count;
      const { vibrato } = layer;
      const bend = vibrato ? 1 + vibrato.depth * Math.sin(TURN * vibrato.rate * time) : 1;
      pitch = on(layer.pitch ?? 0, share) * bend;
      cut = Math.tan((Math.PI * Math.min(on(layer.cutoff ?? 1000, share), RATE * 0.45)) / RATE);
      if (layer.flutter) {
        flutter += (TURN * on(layer.flutter.rate, share) * STEP) / RATE;
        loud = 1 - layer.flutter.depth * (0.5 + 0.5 * Math.cos(flutter));
      } else loud = 1;
    }
    phase = (phase + pitch / RATE) % 1;
    let sample: number;
    if (source === 'noise') sample = random();
    else if (source === 'crackle') {
      if (Math.abs(random()) < pitch / RATE) spark = random();
      sample = spark;
      spark *= 0.86;
    } else sample = WAVES[source](phase);

    if (filter) {
      const high = (sample - (1 / narrow + cut) * first - second) / (1 + cut / narrow + cut * cut);
      const band = cut * high + first;
      first = cut * high + band;
      const low = cut * band + second;
      second = cut * band + low;
      sample = { low, high, band: band / narrow }[filter];
    }
    const swells = time < attack ? time / attack : 1;
    const fades = Math.exp((-4.6 * Math.max(0, time - attack - hold)) / decay);
    sound[start + i] = (sound[start + i] ?? 0) + sample * gain * loud * swells * fades;
  }
}

const TURN = Math.PI * 2;
const WAVES = {
  sine: (phase: number) => Math.sin(TURN * phase),
  triangle: (phase: number) => 1 - 4 * Math.abs(phase - 0.5),
  saw: (phase: number) => 2 * phase - 1,
  square: (phase: number) => (phase < 0.5 ? 1 : -1),
} as const;

/** The value of a curve at a share of its length. Steps are even to the ear: equal ratios. */
function on(curve: Curve, share: number): number {
  if (typeof curve === 'number') return curve;
  const place = share * (curve.length - 1);
  const i = Math.min(curve.length - 2, Math.floor(place));
  const [from, to] = [curve[i] ?? 0, curve[i + 1] ?? 0];
  return from * (to / from) ** (place - i);
}

/** Takes away what is too low to be heard and only moves the loudspeaker. */
function removeRumble(sound: Float32Array): void {
  let slow = 0;
  for (let i = 0; i < sound.length; i++) {
    const sample = sound[i] ?? 0;
    slow += (sample - slow) * 0.004;
    sound[i] = sample - slow;
  }
}

/** Leaves what is soft as it is and bends the peaks, as an amplifier does. */
function roundOff(sample: number): number {
  const knee = PEAK * 0.6;
  const over = Math.abs(sample) - knee;
  if (over <= 0) return sample;
  const room = PEAK - knee;
  return Math.sign(sample) * (knee + room * Math.tanh(over / room));
}

/** The same row of numbers between -1 and 1 for the same seed ("mulberry32"). */
export function noise(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 31 - 1;
  };
}
