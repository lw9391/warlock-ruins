import { Vector3, type PerspectiveCamera } from 'three';
import type { GameEvent } from '../game/events.ts';
import type { GameState, Player } from '../game/state.ts';
import type { Glow } from './atmosphere.ts';
import { blendCamera, isJump, WorldClock, type Moment } from './blend.ts';
import { CameraRig } from './camera-rig.ts';
import type { Character } from './characters/character.ts';
import type { Effects } from './effects/effects.ts';
import { LIGHT_OF } from './effects/signs.ts';
import type { PlayerFigure } from './player-figure.ts';
import type { RoomScene } from './room/scene.ts';

export interface PlayParts {
  readonly room: RoomScene;
  readonly effects: Effects;
  readonly figure: PlayerFigure;
  readonly character: Pick<Character, 'orb'>;
}

/**
 * What the game itself has on top of what is measured in the stress scene. It says what goes by the
 * time of the game, which stands still in hit-stop, and what by that of whoever plays it.
 */
export class Play {
  readonly #parts: PlayParts;
  readonly #clock = new WorldClock();
  readonly #rig = new CameraRig();
  readonly #orb = new Vector3();
  #last: Player | undefined;

  constructor(parts: PlayParts) {
    this.#parts = parts;
  }

  get glows(): readonly Glow[] {
    return this.#parts.effects.glows;
  }

  /** In pixels, for the size of sparks. */
  set height(height: number) {
    this.#parts.effects.particles.height = height;
  }

  /** Called when a foot takes over the weight, with the speed in metres per second. */
  set onStep(listener: (speed: number) => void) {
    this.#parts.figure.onStep = listener;
  }

  handle(events: readonly GameEvent[], state: GameState): void {
    const { room, effects, figure } = this.#parts;
    figure.handle(events, state);
    effects.handle(events, state);
    room.handle(events);
  }

  /** `stands` is true for a camera that stands somewhere else, and does not follow the player. */
  update(moment: Moment, seconds: number, camera: PerspectiveCamera, stands: boolean): void {
    const { room, effects, figure, character } = this.#parts;
    const { player } = moment.current;
    const world = this.#clock.pass(moment, seconds);
    if (this.#last && isJump(this.#last, player)) this.#rig.reset();
    this.#last = player;
    if (!stands) this.#rig.place(camera, blendCamera(moment), world, effects.unrest);
    // The chosen spell may change before a cast is over.
    const light = LIGHT_OF[player.doing?.spell ?? player.spell];
    figure.update(moment, world, seconds, light, stands ? Infinity : this.#rig.distance);
    room.update(moment, camera, world, seconds);
    effects.update(moment, character.orb(this.#orb), world, seconds);
  }
}
