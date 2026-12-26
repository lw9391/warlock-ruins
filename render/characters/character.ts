import type { Object3D, Texture, Vector3 } from 'three';
import type { Action } from '../../game/intent.ts';
import type { Spell } from '../../game/spells.ts';

/**
 * Everything that has a movement of its own: what the player does, and what is done to them. Each
 * spell has one.
 */
export type Act = Exclude<Action, 'cast'> | Spell | 'hit' | 'death';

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
  /**
   * Plays the movement of an action once, if there is one, from its beginning. `speed` is that of
   * the same tick, and 0 for a roll backwards. `seconds` is how long the rules take for it.
   */
  act(action: Act, speed: number, seconds?: number): void;
  /**
   * Ends everything that plays, death above all, and stands where the view has put it. For a
   * player who returns to the shrine: call it in the tick in which the rules put them there.
   */
  startAfresh(): void;
  /** Holds one moment of a movement, to look at it. */
  freeze(name: string, seconds: number): void;
  /**
   * `speed` is in metres per second over the ground. `way` is where it goes, in radians to the left
   * of where `root` faces: whoever casts may walk sideways or backwards.
   */
  update(seconds: number, speed: number, way?: number): void;
}
