import { Audio, AudioListener, PositionalAudio } from 'three';
import type { Camera } from '../game/state.ts';
import type { Cue } from './cues.ts';
import { SOUND_NAMES, SOUNDS, USUAL_LOUDNESS, type SoundName } from './sounds.ts';
import { noise, RATE, synthesize } from './synth.ts';

/** Sounds of the player and of the world at once. A new one takes the place of the oldest. */
const VOICES = { own: 10, placed: 16 };
/** The ear is at the camera, some metres behind the player: from here on it gets softer. */
const NEAR = 6;
const FAR = 60;
/** What a sound right ahead has in each ear. The player's own are as loud, but have no place. */
const AHEAD = Math.SQRT1_2;
/** On top of the slider. As loud as it can be without cracking when eight sounds begin at once. */
const GAIN = 1.4;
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
  #volume = 1;
  #running = true;
  #sound: Playing | undefined;

  /** From 0 to 1, as on the slider. Halfway sounds about half as loud. */
  set volume(volume: number) {
    this.#volume = volume;
    this.#sound?.listener.setMasterVolume(GAIN * volume ** 2);
  }

  /** Call it in a click. Later calls do nothing. */
  start(): void {
    if (this.#sound) return;
    const listener = new AudioListener();
    const press = listener.context.createDynamicsCompressor();
    for (const [name, value] of Object.entries(PRESS))
      press[name as keyof typeof PRESS].value = value;
    listener.setFilter(press);
    listener.gain.gain.value = GAIN * this.#volume ** 2;
    const buffers = new Map(
      [...this.#samples].map(([name, samples]) => {
        const buffer = listener.context.createBuffer(1, samples.length, RATE);
        buffer.copyToChannel(samples, 0);
        return [name, buffer];
      }),
    );
    const own = Array.from({ length: VOICES.own }, () => new Audio(listener));
    const placed = Array.from({ length: VOICES.placed }, () => {
      const voice = new PositionalAudio(listener);
      // The other way of placing sounds loads its data first, and loses the first of them.
      voice.panner.panningModel = 'equalpower';
      return voice.setRefDistance(NEAR).setMaxDistance(FAR);
    });
    this.#sound = { listener, buffers, own, placed };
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
    const listener = this.#sound?.listener;
    if (!listener) return;
    listener.position.set(x, y, z);
    listener.rotation.set(pitch, yaw, 0, 'YXZ');
    listener.updateMatrixWorld();
  }

  play({ sound, at, louder = 0, higher = 1 }: Cue): void {
    this.heard.push(sound);
    if (this.heard.length > REMEMBERED) this.heard.shift();
    // Nothing piles up for later while the browser holds the sound back.
    if (this.#sound?.listener.context.state !== 'running') return;
    const { own, placed, buffers } = this.#sound;
    const voice = at ? takeOldest(placed) : takeOldest(own);
    const buffer = buffers.get(sound);
    if (!voice || !buffer) return;
    if (voice.isPlaying) voice.stop();
    const { varies } = SOUNDS[sound];
    if (at && voice instanceof PositionalAudio) {
      // Three would let it glide here from its last place. A sound stays where it began.
      const { positionX, positionY, positionZ } = voice.panner;
      [positionX.value, positionY.value, positionZ.value] = [at.x, at.y + 1, at.z];
    }
    // Small differences each time, or repeats tire.
    voice.setBuffer(buffer);
    voice.setPlaybackRate(higher * (1 + varies * this.#random()));
    const share = 10 ** ((louder + 12 * varies * this.#random()) / 20);
    // Not `setVolume`, which glides there and blunts the beginning.
    voice.gain.gain.value = at ? share : share * AHEAD;
    voice.play();
  }
}

interface Playing {
  readonly listener: AudioListener;
  readonly buffers: ReadonlyMap<SoundName, AudioBuffer>;
  /** For what the player does or feels. It is always near, however far the player gets. */
  readonly own: Audio[];
  /** For what happens somewhere. */
  readonly placed: PositionalAudio[];
}

/** The one that has been in use the longest, which is now the one in use the shortest. */
function takeOldest<Voice>(voices: Voice[]): Voice | undefined {
  const voice = voices.shift();
  if (voice) voices.push(voice);
  return voice;
}
