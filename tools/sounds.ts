import { mkdir, writeFile } from 'node:fs/promises';
import { SOUND_NAMES, SOUNDS, USUAL_LOUDNESS } from '../audio/sounds.ts';
import { loudnessOf, RATE, synthesize } from '../audio/synth.ts';

/**
 * Saves every sound of the game to `shots/sounds/`, to listen to: one file each, and `all.wav`
 * with one after another in the order that is printed.
 *
 *   npm run sounds
 */
const FOLDER = 'shots/sounds';
const PAUSE = 0.45;

const sounds = SOUND_NAMES.map((name) => {
  const { layers, level } = SOUNDS[name];
  return { name, samples: synthesize(layers, USUAL_LOUDNESS + level) };
});
await mkdir(FOLDER, { recursive: true });

const pause = new Float32Array(PAUSE * RATE);
const all: Float32Array[] = [];
let at = 0;
console.log('from   length  loudness  peak  sound');
for (const { name, samples } of sounds) {
  await writeFile(`${FOLDER}/${name}.wav`, wav([samples]));
  const peak = samples.reduce((most, sample) => Math.max(most, Math.abs(sample)), 0);
  const seconds = samples.length / RATE;
  console.log(
    `${at.toFixed(1).padStart(4)} s  ${seconds.toFixed(2)} s  ${loudnessOf(samples).toFixed(1)} dB  ` +
      `${peak.toFixed(2)}  ${name}: ${SOUNDS[name].means}`,
  );
  all.push(samples, pause);
  at += seconds + PAUSE;
}
await writeFile(`${FOLDER}/all.wav`, wav(all));
console.log(`\n${FOLDER}/all.wav plays all ${sounds.length} in this order.`);

/** One channel of whole numbers with 16 bits. */
function wav(parts: readonly Float32Array[]): Buffer {
  const count = parts.reduce((sum, { length }) => sum + length, 0);
  const file = Buffer.alloc(44 + count * 2);
  file.write('RIFF', 0);
  file.writeUInt32LE(36 + count * 2, 4);
  file.write('WAVEfmt ', 8);
  file.writeUInt32LE(16, 16);
  file.writeUInt16LE(1, 20);
  file.writeUInt16LE(1, 22);
  file.writeUInt32LE(RATE, 24);
  file.writeUInt32LE(RATE * 2, 28);
  file.writeUInt16LE(2, 32);
  file.writeUInt16LE(16, 34);
  file.write('data', 36);
  file.writeUInt32LE(count * 2, 40);
  let place = 44;
  for (const samples of parts) {
    for (const sample of samples) place = file.writeInt16LE(Math.round(sample * 32767), place);
  }
  return file;
}
