import type { Object3D } from 'three';
import { Color, Vector3, type Scene } from 'three';
import type { GameEvent } from '../game/events.ts';
import type { GameState, Player, PlayerAction } from '../game/state.ts';
import { blendPlayer, TICK_SECONDS, type Moment } from './blend.ts';
import { StepSmoother } from './camera-rig.ts';
import type { Act, Character } from './characters/character.ts';
import { AfterImage, Cover, FlatMaterial } from './effects/cover.ts';

/** After a fall the player only stands for a moment, which is no movement. */
const ACT_OF: Readonly<Record<Exclude<PlayerAction['kind'], 'cast'>, Act | null>> = {
  sight: 'sight',
  roll: 'roll',
  heal: 'heal',
  die: 'death',
  return: null,
};

/** Seconds that a hit turns the body white: as long as the world stands still after it. */
const WHITE = 5 * TICK_SECONDS;
/** Ticks between seen and unseen while a hit protects the player. */
const BLINK = 4;
/**
 * The warlock fades when the camera is nearer than this, and is at its faintest at the other, but
 * never gone: with the back to a wall, players still have to see where they stand (DESIGN, 9).
 */
const FADES_BELOW = 1;
const FAINTEST_BELOW = 0.45;
/** How much of the light behind the body is kept away: from all to a quarter and a little. */
const FAINT = { most: 2.9, least: 0.8, body: 0.1 };
/** Seen from nearer than this, in metres, the outline of a roll gets weaker, or it would dazzle. */
const DAZZLES_BELOW = 3.5;
/** Ticks of a roll after which the second image is left behind. */
const SECOND_IMAGE = 5;
/** Metres that one foot must be lower than the other to have taken over the weight. */
const WEIGHT_SHIFT = 0.03;

/** Metres in a tick below which nobody goes anywhere, as when pushing against a wall. */
const STANDS = 0.002;

export type PlayerLook = 'own' | 'outline' | 'white' | 'unseen' | 'faint';

/** How the warlock looks. `white` is true for a moment after a hit. */
export function lookOf(
  player: Pick<Player, 'rollInvulnerable' | 'hitInvulnerableTicks' | 'doing'>,
  white: boolean,
  cameraDistance: number,
): PlayerLook {
  // Exactly while attacks pass through, whatever else goes on.
  if (player.rollInvulnerable) return 'outline';
  if (white) return 'white';
  // The dead need no protection, and their fall has to be seen.
  const blinks = player.doing?.kind !== 'die';
  if (blinks && Math.floor(player.hitInvulnerableTicks / BLINK) % 2 === 1) return 'unseen';
  return cameraDistance < FADES_BELOW ? 'faint' : 'own';
}

/** Where the player goes, in radians to the left of where they face. */
function wayOf({ previous, current }: Moment, facing: number): number {
  const [x, z] = [current.player.x - previous.player.x, current.player.z - previous.player.z];
  if (current.player.speed === 0 || Math.hypot(x, z) < STANDS) return 0;
  const way = Math.atan2(-x, -z) - facing;
  return Math.atan2(Math.sin(way), Math.cos(way));
}

/** Actions that go on after a hit. Of a drink, that is only what follows the sip. */
const UNSHAKEN: readonly PlayerAction['kind'][] = ['cast', 'sight', 'heal'];

/** The player's body: it stands where the state has it, does what the state says, and shows harm. */
export class PlayerFigure {
  /** Called when a foot takes over the weight, with the speed in metres per second. */
  onStep: ((speed: number) => void) | undefined;
  readonly #character: Character;
  readonly #steps = new StepSmoother();
  readonly #cover: Cover;
  readonly #flat = new FlatMaterial({ adds: false });
  readonly #images: readonly [AfterImage, AfterImage];
  readonly #glow = new Color();
  readonly #white = new Color(1, 1, 1);
  readonly #feet: readonly Object3D[];
  readonly #foot = new Vector3();
  #doing: { readonly kind: PlayerAction['kind']; readonly began: number } | null = null;
  #backwards = false;
  #whiteFor = 0;
  #rolledFor = 0;
  #standsOn = 0;

  constructor(scene: Scene, character: Character) {
    this.#character = character;
    this.#cover = new Cover(character.root);
    this.#images = [new AfterImage(scene, character.root), new AfterImage(scene, character.root)];
    // The bodies come from several places, which name their bones in their own way.
    this.#feet = ['l', 'r'].flatMap((side) => {
      const names = new RegExp(`^foot[._]?${side}$`);
      let found: Object3D | undefined;
      character.root.traverse((item) => {
        if (names.test(item.name)) found = item;
      });
      return found ? [found] : [];
    });
  }

  handle(events: readonly GameEvent[], { player }: GameState): void {
    for (const event of events) {
      if (event.type === 'hit' && event.who === 'player') {
        this.#whiteFor = WHITE;
        // What a hit does not break off is shown to its end. The white and the stop tell of the hit.
        const goesOn = player.doing !== null && UNSHAKEN.includes(player.doing.kind);
        if (player.health > 0 && !goesOn) this.#character.act('hit', player.speed);
      }
      if (event.type === 'rolled') this.#backwards = event.backwards;
      if (event.type === 'returned') {
        this.#doing = null;
        this.#character.startAfresh();
      }
    }
  }

  /**
   * `world` is how much time has passed in the game, and `seconds` for whoever plays it: more, while
   * the game stands still after a hit.
   */
  update(moment: Moment, world: number, seconds: number, colour: Color, distance: number): void {
    const { previous, current, blend } = moment;
    const player = blendPlayer(previous.player, current.player, blend);
    const { root } = this.#character;
    root.position.set(
      player.x,
      player.feetY + this.#steps.update(player.feetY, world, player.onGround),
      player.z,
    );
    // Whoever casts faces what they aim at. The pack's characters face +Z, the game's zero -Z.
    const { doing } = player;
    const aims = doing?.kind === 'cast' || doing?.kind === 'sight';
    root.rotation.y = (aims ? doing.yaw : player.yaw) + Math.PI;
    this.#perform(moment, world, aims ? wayOf(moment, doing.yaw) : 0);
    root.updateMatrixWorld(true);
    this.#step(player);
    this.#dress(current.player, seconds, colour, distance);
  }

  /** Keeps the movement at exactly the tick of the state, also when it began between two pictures. */
  #perform({ current, blend }: Moment, world: number, way: number): void {
    const { doing, speed } = current.player;
    const character = this.#character;
    // The same for as long as one action goes on, since both stand still together.
    const began = current.tick - (doing?.tick ?? 0);
    const last = this.#doing;
    this.#doing = doing && { kind: doing.kind, began };
    const act = doing && (doing.kind === 'cast' ? doing.spell : ACT_OF[doing.kind]);
    if (!act || (last?.kind === doing.kind && last.began === began)) {
      character.update(world, speed, way);
      return;
    }
    const since = Math.max(0, doing.tick - 1 + blend) * TICK_SECONDS;
    character.update(Math.max(0, world - since), speed, way);
    character.act(
      act,
      doing.kind === 'roll' && this.#backwards ? 0 : Math.max(speed, 1),
      doing.length * TICK_SECONDS,
    );
    // In steps, since cloth does not take a long one well.
    for (let left = since; left > 0; left -= TICK_SECONDS) {
      character.update(Math.min(left, TICK_SECONDS), speed, way);
    }
  }

  #dress(player: Player, seconds: number, colour: Color, distance: number): void {
    const look = lookOf(player, this.#whiteFor > 0, distance);
    this.#whiteFor = Math.max(0, this.#whiteFor - seconds);
    const { root } = this.#character;
    root.visible = look !== 'unseen';
    const near = Math.max(0.35, Math.min(1, distance / DAZZLES_BELOW));
    if (look === 'outline') {
      this.#flat.look(this.#glow.copy(colour).multiplyScalar(1.7 * near), {
        edge: 1.2,
        body: 0.04,
        cover: 1.2,
        thin: 2.6,
      });
    } else if (look === 'white') {
      this.#flat.look(this.#white, { edge: 0.5, body: 1, cover: 1 });
    } else if (look === 'faint') {
      const share = Math.max(0, (distance - FAINTEST_BELOW) / (FADES_BELOW - FAINTEST_BELOW));
      this.#flat.look(this.#glow.copy(colour).multiplyScalar(0.3), {
        edge: 0.8,
        body: FAINT.body,
        cover: FAINT.least + (FAINT.most - FAINT.least) * share,
      });
    }
    this.#cover.wear(look === 'own' || look === 'unseen' ? null : this.#flat);
    this.#trail(player, colour, near);
  }

  /** Two images stay behind where the roll began to protect, and are gone when it stops. */
  #trail({ rollInvulnerable, doing }: Player, colour: Color, near: number): void {
    const [first, second] = this.#images;
    if (!rollInvulnerable) {
      this.#rolledFor = 0;
      first.hide();
      second.hide();
      return;
    }
    const tick = doing?.tick ?? 0;
    if (this.#rolledFor === 0) {
      this.#rolledFor = tick || 1;
      first.take();
    }
    const since = Math.max(0, tick - this.#rolledFor);
    if (since >= SECOND_IMAGE && !second.visible) second.take();
    for (const [image, age] of [
      [first, since],
      [second, since - SECOND_IMAGE],
    ] as const) {
      const left = Math.max(0.25, 1 - age / 20);
      image.material.look(this.#glow.copy(colour).multiplyScalar(0.55 * near * left), {
        edge: 0.9,
        body: 0.06,
        cover: left,
      });
    }
  }

  #step({ speed, onGround }: Player): void {
    const [left, right] = this.#feet;
    if (!left || !right || !onGround || speed === 0) return;
    const heightOf = (foot: Object3D): number => foot.getWorldPosition(this.#foot).y;
    const higher = heightOf(left) - heightOf(right);
    if (Math.abs(higher) < WEIGHT_SHIFT || Math.sign(higher) === this.#standsOn) return;
    this.#standsOn = Math.sign(higher);
    this.onStep?.(speed);
  }

  /** How it looks now, for tests. */
  get shown(): { readonly worn: boolean; readonly images: number; readonly visible: boolean } {
    return {
      worn: this.#cover.worn !== null,
      images: this.#images.filter(({ visible }) => visible).length,
      visible: this.#character.root.visible,
    };
  }
}
