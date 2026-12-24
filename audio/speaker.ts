import { AudioListener, PositionalAudio, Vector3 } from 'three';
import type { Camera } from '../game/state.ts';
import type { Cue } from './cues.ts';
import { SOUND_NAMES, SOUNDS, USUAL_LOUDNESS, type SoundName } from './sounds.ts';
import { noise, RATE, synthesize } from './synth.ts';

/** Sounds at once. A new one takes the place of the oldest. */
const VOICES = 24;
/** The ear is at the camera, some metres behind the player: from here on it gets softer. */
const NEAR = 6;
const FAR = 60;
/** Metres in front of the ear for the player's own sounds. */
const AHEAD = 1;
/** Several loud sounds at once are pressed together, in dB and seconds, instead of cracking. */
const PRESS = { threshold: -14, knee: 8, ratio: 6, attack: 0.002, release: 0.15 };
/** How many sounds back `heard` goes. */
const REMEMBERED = 200;

/** Makes and plays the sounds. Silent until `start`, since browsers want a click first. */
export class Speaker {
  /** What was asked for so far, also while there is no sound yet. For tests. */
  readonly heard: SoundName[] = [];
  /** Made in advance, so that the click does not make the picture stand still. */
  readonly #samples = new Map(
    SOUND_NAMES.map((name) => [
      name,
      synthesize(SOUNDS[name].layers, USUAL_LOUDNESS + SOUNDS[name].level),
    ]),
  );
  readonly #random = noise(5);
  readonly #ear = new Vector3();
  readonly #ahead = new Vector3();
  #volume = 1;
  #running = true;
  #sound: Playing | undefined;

  /** From 0 to 1, as on the slider. Halfway sounds about half as loud. */
  set volume(volume: number) {
    this.#volume = volume;
    this.#sound?.listener.setMasterVolume(volume ** 2);
  }

  /** Call it in a click. Later calls do nothing. */
  start(): void {
    if (this.#sound) return;
    const listener = new AudioListener();
    const press = listener.context.createDynamicsCompressor();
    for (const [name, value] of Object.entries(PRESS))
      press[name as keyof typeof PRESS].value = value;
    listener.setFilter(press);
    listener.gain.gain.value = this.#volume ** 2;
    const buffers = new Map(
      [...this.#samples].map(([name, samples]) => {
        const buffer = listener.context.createBuffer(1, samples.length, RATE);
        buffer.copyToChannel(samples, 0);
        return [name, buffer];
      }),
    );
    const voices = Array.from({ length: VOICES }, () => {
      const voice = new PositionalAudio(listener);
      // The other way of placing sounds loads its data first, and loses the first of them.
      voice.panner.panningModel = 'equalpower';
      return voice.setRefDistance(NEAR).setMaxDistance(FAR);
    });
    this.#sound = { listener, buffers, voices, next: 0 };
    this.running = this.#running;
  }

  /** Off during a pause: what sounds stops in the middle and goes on later. */
  set running(running: boolean) {
    this.#running = running;
    const context = this.#sound?.listener.context;
    if (!context) return;
    // A browser that says no here says no to all sound. The game goes on without.
    (running ? context.resume() : context.suspend()).catch(() => undefined);
  }

  /** The ear is where the picture is seen from. */
  listenFrom({ x, y, z, yaw, pitch }: Camera): void {
    const level = Math.cos(pitch);
    this.#ahead.set(-Math.sin(yaw) * level, Math.sin(pitch), -Math.cos(yaw) * level);
    this.#ear.set(x, y, z);
    const listener = this.#sound?.listener;
    if (!listener) return;
    listener.position.copy(this.#ear);
    listener.rotation.set(pitch, yaw, 0, 'YXZ');
    listener.updateMatrixWorld();
  }

  play({ sound, at, louder = 0, higher = 1 }: Cue): void {
    this.heard.push(sound);
    if (this.heard.length > REMEMBERED) this.heard.shift();
    // Nothing piles up for later while the browser holds the sound back.
    if (this.#sound?.listener.context.state !== 'running') return;
    const { voices, buffers } = this.#sound;
    const voice = voices[this.#sound.next];
    const buffer = buffers.get(sound);
    if (!voice || !buffer) return;
    this.#sound.next = (this.#sound.next + 1) % VOICES;
    if (voice.isPlaying) voice.stop();
    const { varies } = SOUNDS[sound];
    if (at) voice.position.set(at.x, at.y + 1, at.z);
    else voice.position.copy(this.#ear).addScaledVector(this.#ahead, AHEAD);
    // Small differences each time, or repeats tire.
    voice.setBuffer(buffer);
    voice.setPlaybackRate(higher * (1 + varies * this.#random()));
    voice.setVolume(10 ** ((louder + 12 * varies * this.#random()) / 20));
    voice.play();
    voice.updateMatrixWorld();
  }
}

interface Playing {
  readonly listener: AudioListener;
  readonly buffers: ReadonlyMap<SoundName, AudioBuffer>;
  readonly voices: readonly PositionalAudio[];
  /** The voice that has been in use the longest. */
  next: number;
}
