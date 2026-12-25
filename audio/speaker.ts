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
/** Seconds in which a sound that is broken off fades, since it would click otherwise. */
const BREAKS_OFF = 0.04;
/** How many sounds back `heard` goes. */
const REMEMBERED = 200;

/**
 * Makes and plays the sounds. Silent until it runs for the first time, which has to be in a click.
 * Where there is no sound, or it fails, the game goes on in silence.
 */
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
  /** By who does it. */
  readonly #held = new Map<string, Held>();
  #volume = 1;
  #sound: Playing | undefined;

  /** From 0 to 1, as on the slider. Halfway sounds about half as loud. */
  set volume(volume: number) {
    this.#volume = volume;
    this.#sound?.listener.setMasterVolume(GAIN * volume ** 2);
  }

  /**
   * Off during a pause: what sounds stops in the middle and goes on later. Turn it on in a click.
   */
  set running(running: boolean) {
    this.#attempt(() => {
      if (running) this.#sound ??= this.#start();
      const context = this.#sound?.listener.context;
      // A browser may also refuse later, and then says so in the promise.
      (running ? context?.resume() : context?.suspend())?.catch(() => undefined);
    });
  }

  /** The ear is where the picture is seen from. */
  listenFrom({ x, y, z, yaw, pitch }: Camera): void {
    this.#attempt(() => {
      const ear = this.#sound?.listener.context.listener;
      if (!ear) return;
      const level = Math.cos(pitch);
      const ahead = [-Math.sin(yaw) * level, Math.sin(pitch), -Math.cos(yaw) * level] as const;
      // Three would let it glide here for as long as the last picture took, which is long after
      // a pause.
      if ('positionX' in ear) {
        [ear.positionX.value, ear.positionY.value, ear.positionZ.value] = [x, y, z];
        [ear.forwardX.value, ear.forwardY.value, ear.forwardZ.value] = ahead;
      } else {
        // Firefox knows only the old way.
        const old = ear as OldEar;
        old.setPosition(x, y, z);
        old.setOrientation(...ahead, 0, 1, 0);
      }
    });
  }

  play(cue: Cue): void {
    this.heard.push(cue.sound);
    if (this.heard.length > REMEMBERED) this.heard.shift();
    this.#attempt(() => {
      this.#play(cue);
    });
  }

  /** Someone stopped what they were doing, and the sound of it stops too. */
  breakOff(who: string): void {
    this.#attempt(() => {
      const held = this.#held.get(who);
      this.#held.delete(who);
      if (!held?.voice.isPlaying) return;
      const { voice } = held;
      voice.gain.gain.setTargetAtTime(0, voice.context.currentTime, BREAKS_OFF / 4);
      voice.stop(BREAKS_OFF);
    });
  }

  /** Whoever is slowed down is heard longer and lower. Call it after every tick. */
  keepPace(paceOf: (who: string) => number): void {
    this.#attempt(() => {
      for (const [who, held] of this.#held) {
        const pace = paceOf(who);
        if (!held.voice.isPlaying) this.#held.delete(who);
        else if (pace !== held.pace) held.voice.setPlaybackRate(held.rate * pace);
        held.pace = pace;
      }
    });
  }

  #start(): Playing {
    const listener = new AudioListener();
    const press = listener.context.createDynamicsCompressor();
    for (const [name, value] of Object.entries(PRESS)) {
      press[name as keyof typeof PRESS].value = value;
    }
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
    return { listener, buffers, own, placed };
  }

  #play({ sound, at, of, louder = 0, higher = 1 }: Cue): void {
    // Nothing piles up for later while the browser holds the sound back.
    if (this.#sound?.listener.context.state !== 'running') return;
    const { own, placed, buffers } = this.#sound;
    const voice = at ? takeOldest(placed) : takeOldest(own);
    const buffer = buffers.get(sound);
    if (!voice || !buffer) return;
    for (const [who, held] of this.#held) if (held.voice === voice) this.#held.delete(who);
    if (voice.isPlaying) voice.stop();
    const { varies } = SOUNDS[sound];
    if (at && voice instanceof PositionalAudio) {
      // Three would let it glide here from its last place. A sound stays where it began.
      const { positionX, positionY, positionZ } = voice.panner;
      [positionX.value, positionY.value, positionZ.value] = [at.x, at.y + 1, at.z];
    }
    // Small differences each time, or repeats tire.
    const rate = higher * (1 + varies * this.#random());
    voice.setBuffer(buffer);
    voice.setPlaybackRate(rate);
    const share = 10 ** ((louder + 12 * varies * this.#random()) / 20);
    // Not `setVolume`, which glides there and blunts the beginning.
    voice.gain.gain.value = at ? share : share * AHEAD;
    voice.play();
    if (of !== undefined) this.#held.set(of, { voice, rate, pace: 1 });
  }

  /** Whatever fails here must not stop the game. The next click begins again. */
  #attempt(work: () => void): void {
    try {
      work();
    } catch {
      this.#sound = undefined;
      this.#held.clear();
    }
  }
}

/** A sound that lasts as long as what someone does. */
interface Held {
  readonly voice: Audio<AudioNode>;
  /** How fast it is played when nobody is slowed down. */
  readonly rate: number;
  pace: number;
}

/** What Firefox has in place of `positionX` and the others. */
interface OldEar {
  setPosition(x: number, y: number, z: number): void;
  setOrientation(x: number, y: number, z: number, upX: number, upY: number, upZ: number): void;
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
