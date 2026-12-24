import type { Object3D, Texture, Vector3 } from 'three';
import type { Action } from '../../game/intent.ts';

/** What the rest of the game uses of the main character, whichever body it has. */
export interface Character {
  /** Placed and turned by the view. The body may follow a little later. */
  readonly root: Object3D;
  /** Its own pictures, which count towards the budget. */
  readonly textures: readonly Texture[];
  readonly clipNames: readonly string[];
  /** The name of the movement that is playing. */
  readonly playing: string;
  /** Where the staff's orb is in the world. */
  orb(target: Vector3): Vector3;
  /** Plays the movement of an action once, if there is one. */
  act(action: Action): void;
  /** Holds one moment of a movement, to look at it. */
  freeze(name: string, seconds: number): void;
  /** `speed` is in metres per second over the ground. */
  update(seconds: number, speed: number): void;
}
