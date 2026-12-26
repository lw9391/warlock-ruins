import { Color, Vector3, type Scene } from 'three';
import type { GameEvent } from '../../game/events.ts';
import type { Level } from '../../game/level.ts';
import type { Box, Point } from '../../game/shapes.ts';
import type { Spell } from '../../game/spells.ts';
import type { GameState, ObjectState, Pulse } from '../../game/state.ts';
import type { Glow } from '../atmosphere.ts';
import { TICK_SECONDS, type Moment } from '../blend.ts';
import type { Unrest } from '../camera-rig.ts';
import { PALETTE } from '../palette.ts';
import { seededRandom, spread } from '../random.ts';
import { Bolts } from './bolts.ts';
import { Lanes } from './lanes.ts';
import { Marks, surfaceAt } from './marks.ts';
import { above, Particles, Rate } from './particles.ts';
import { LIGHT_OF, SIGN_OF } from './signs.ts';
import { Veil } from './veil.ts';
import { Waves } from './waves.ts';

/** ART_DIRECTION, section 6. All in seconds. */
const ORB_FLARE = 0.15;
/** How bright the flare is, and how wide in metres. */
const ORB_LIGHT = 3.2;
const ORB_SIZE = 0.9;
const DARK_EDGES = 0.3;
const SHAKE = 0.28;
/** While the staff is raised, light gathers at the orb: seconds until it is at its brightest. */
const GATHERS = 0.4;
const GATHERED = 0.45;
/** Sparks in a second, from how far away in metres, and the seconds they need. */
const DRAWN = { rate: 70, from: 0.55, life: 0.24 };
/** Short and weak, since flashes tire and can harm. */
const WHITE = 0.09;
const WHITE_MOST = 0.16;
const LANDING_LIGHT = 0.18;
/** The picture goes dark at the end of dying and comes back at the shrine, or after a fall. */
const GOES_DARK = 0.5;
const COMES_BACK = 0.45;

/** How far the shaking picture turns, in radians, and how far it is pushed ahead, in metres. */
const SHAKE_ROLL = 0.024;
const SHAKE_PUSH = 0.16;

/** Spells may take this many of the four point lights, so that fires keep the rest. */
const MOST_GLOWS = 2;
/** Metres above the feet: the middle of a body. */
const CHEST = 1.1;

const DUST = new Color(PALETTE.limestoneLight);
const DULL = new Color('#8C8478');
const BONE = new Color(PALETTE.bone);
const JADE = new Color(PALETTE.jade);
const WARM = new Color('#FFE3A8');

/** Something that begins at 1 and is over after some seconds. */
class Fading {
  #left = 0;
  readonly #length: number;

  constructor(length: number) {
    this.#length = length;
  }

  start(): void {
    this.#left = this.#length;
  }

  stop(): void {
    this.#left = 0;
  }

  /** From 1 to 0. */
  get share(): number {
    return this.#left / this.#length;
  }

  pass(seconds: number): void {
    this.#left = Math.max(0, this.#left - seconds);
  }
}

/** Everything that spells, hits and warnings add to the picture. All of it is made once, at the start. */
export class Effects {
  readonly particles: Particles;
  readonly lanes: Lanes;
  readonly #level: Level;
  readonly #bolts: Bolts;
  readonly #waves: Waves;
  readonly #marks: Marks;
  readonly #veil: Veil;
  readonly #flare = new Fading(ORB_FLARE);
  readonly #edges = new Fading(DARK_EDGES);
  readonly #shake = new Fading(SHAKE);
  readonly #white = new Fading(WHITE);
  readonly #back = new Fading(COMES_BACK);
  readonly #landed = new Fading(LANDING_LIGHT);
  readonly #landedAt = new Vector3();
  readonly #landedColour = new Color();
  readonly #random = seededRandom(31);
  readonly #orb = new Vector3();
  readonly #light = new Color();
  #orbColour: Color = LIGHT_OF.ember;
  #seconds = 0;
  /** Casts whose light at the orb is still to be drawn, since the orb is known only with the body. */
  #cast: Spell | null = null;
  /** The spell for which the staff is raised, and for how many seconds it is. */
  #raised: { readonly spell: Spell; seconds: number } | null = null;
  readonly #drawn = new Rate();
  #wasFalling = false;

  constructor(scene: Scene, level: Level) {
    this.#level = level;
    this.particles = new Particles(scene);
    this.lanes = new Lanes(scene);
    this.#bolts = new Bolts(scene, this.particles);
    this.#waves = new Waves(scene);
    this.#marks = new Marks(scene);
    this.#veil = new Veil(scene);
  }

  handle(events: readonly GameEvent[], state: GameState): void {
    for (const event of events) this.#handle(event, state);
  }

  #handle(event: GameEvent, { player, monsters, objects }: GameState): void {
    const feet = { x: player.x, y: player.feetY, z: player.z };
    const chest = above(feet, CHEST);
    const { particles } = this;
    switch (event.type) {
      case 'cast-started':
        this.#raised = { spell: event.spell, seconds: 0 };
        return;
      case 'cast-broken-off':
        this.#raised = null;
        this.#puff(this.#orb, 5, 0.18);
        return;
      case 'spell-cast': {
        const { spell, from, to, cone } = event;
        this.#raised = null;
        this.#cast = spell;
        if (!cone) return;
        const yaw = Math.atan2(from.x - to.x, from.z - to.z);
        if (spell === 'frost') this.#breathe(from, to, cone);
        const show = spell === 'frost' ? 'frost' : 'force';
        this.#waves[show](from, player.feetY, yaw, cone);
        if (show === 'force') this.#raiseDust(feet, yaw, cone);
        return;
      }
      case 'spell-refused':
        // The staff coughs. There is no more than that to see, since the display says why.
        this.#puff(this.#orb, 5, 0.18);
        return;
      case 'spell-landed':
        this.#land(event, objects);
        return;
      case 'sight-pulse':
        this.#flare.start();
        this.#orbColour = SIGHT;
        return;
      case 'rolled':
        this.#puff(above(feet, 0.1), 10, 0.45);
        return;
      case 'roll-dodged':
        this.#rush(feet, this.#wayOf(event.by, monsters));
        return;
      case 'hit':
        if (event.who === 'player') {
          this.#edges.start();
          this.#shake.start();
          this.#white.start();
          particles.emit({
            at: event.at,
            count: 16,
            sign: 'streak',
            colour: WHITE_LIGHT,
            light: 2,
            size: 0.4,
            life: 0.25,
            spread: 6,
          });
          return;
        }
        this.#strike(event.at, event.spell);
        return;
      case 'healed':
        particles.emit({ ...motes(chest, 40, WARM), spread: 1.8, room: 0.4 });
        this.#flareAt(chest, WARM);
        return;
      case 'heal-interrupted':
        this.#puff(chest, 12, 0.3);
        return;
      case 'fell':
        this.#puff(event.at, 14, 0.6);
        return;
      case 'returned':
        this.#back.start();
        if (event.to === 'shrine') {
          this.#clear();
          particles.emit({ ...motes(chest, 60, JADE), room: 0.9 });
        }
        return;
      case 'rested': {
        const shrine = this.#level.shrines.find(({ id }) => id === event.shrine);
        const top = shrine ? above(shrine, shrine.height) : chest;
        particles.emit({ ...motes(top, 60, JADE), room: 0.5, spread: 1.4 });
        particles.emit({ ...motes(chest, 24, JADE), room: 0.4 });
        this.#flareAt(top, JADE);
        return;
      }
      case 'reacted':
        if (event.did === 'light') this.#flareAt(event.at, LIGHT_OF.ember);
        return;
      case 'monster-phase': {
        const monster = monsters.find(({ id }) => id === event.who);
        if (!monster) return;
        if (event.phase === 'strike') this.#puff(above(monster, 0.1), 12, 0.6);
        if (event.phase === 'dodge') this.#puff(above(monster, 0.1), 8, 0.5);
        if (event.phase === 'stagger') {
          particles.emit({
            at: above(monster, 1),
            count: 7,
            sign: 'brokenRing',
            colour: LIGHT_OF.force,
            light: 1.8,
            size: 0.34,
            life: 0.8,
            spread: 1.2,
            weight: 1,
          });
        }
        if (event.phase === 'dead') this.#puff(above(monster, 0.2), 14, 0.7);
        return;
      }
      default:
        return;
    }
  }

  /**
   * `orb` is where the staff's orb is now. `world` is how much time has passed in the game, and
   * `seconds` for whoever plays it.
   */
  update(moment: Moment, orb: Vector3, world: number, seconds: number): void {
    const { player } = moment.current;
    this.#seconds += seconds;
    this.#orb.copy(orb);
    if (this.#cast) {
      this.#orbColour = LIGHT_OF[this.#cast];
      this.#flare.start();
      this.particles.emit({
        at: orb,
        count: 9,
        sign: SIGN_OF[this.#cast],
        colour: this.#orbColour,
        light: 3,
        size: 0.16,
        life: 0.25,
        spread: 2.2,
      });
      this.#cast = null;
    }
    if (player.doing?.kind !== 'cast') this.#raised = null;
    this.#gather(orb, world);
    const flare = Math.max(this.#flare.share, this.#gathered);
    this.#light.copy(this.#orbColour).multiplyScalar(ORB_LIGHT * flare);
    this.particles.light(orb, this.#light, flare > 0 ? ORB_SIZE : 0);
    if (this.#wasFalling && player.onGround) this.#puff(player, 14, 0.5);
    this.#wasFalling = !player.onGround;

    this.#bolts.update(moment, orb, world);
    this.#waves.update(world);
    const { pulse } = moment.current;
    if (pulse) this.#waves.sight(pulse, radiusOf(pulse, moment));
    this.#marks.update(world);
    this.particles.update(world);
    for (const fading of [this.#flare, this.#landed]) fading.pass(world);

    // These are for the eyes of the player and go on while the world stands still.
    this.#veil.show({
      edges: Math.min(1, this.#edges.share * 1.6) * 0.8,
      dark: Math.max(this.#darkness(moment), this.#back.share),
      white: WHITE_MOST * this.#white.share,
    });
    for (const fading of [this.#edges, this.#shake, this.#white, this.#back]) fading.pass(seconds);
  }

  /** How the picture shakes now. */
  get unrest(): Unrest {
    const left = this.#shake.share ** 2;
    return {
      roll: SHAKE_ROLL * left * Math.sin(this.#seconds * 71),
      push: SHAKE_PUSH * left * Math.sin(this.#seconds * 53) ** 2,
    };
  }

  /** What shines for a moment, with the most important first. */
  get glows(): readonly Glow[] {
    const glows: Glow[] = [];
    if (this.#landed.share > 0) {
      glows.push({
        at: this.#landedAt,
        colour: this.#landedColour,
        intensity: 22 * this.#landed.share,
      });
    }
    for (const { at, spell } of this.#bolts.flying) {
      glows.push({ at, colour: LIGHT_OF[spell], intensity: 9 });
    }
    const flare = Math.max(this.#flare.share, this.#gathered);
    if (flare > 0) glows.push({ at: this.#orb, colour: this.#orbColour, intensity: 12 * flare });
    return glows.slice(0, MOST_GLOWS);
  }

  /** How bright the light is that a raised staff has gathered. */
  get #gathered(): number {
    return GATHERED * Math.min(1, (this.#raised?.seconds ?? 0) / GATHERS) ** 2;
  }

  /** Sparks of the spell are drawn into the orb. */
  #gather(orb: Point, seconds: number): void {
    if (!this.#raised) return;
    const { spell } = this.#raised;
    this.#raised.seconds += seconds;
    this.#orbColour = LIGHT_OF[spell];
    for (let due = this.#drawn.take(seconds, DRAWN.rate); due > 0; due--) {
      const [up, around] = [spread(this.#random, 1), this.#random() * 2 * Math.PI];
      const flat = Math.sqrt(1 - up * up) * DRAWN.from;
      const from = { x: Math.cos(around) * flat, y: up * DRAWN.from, z: Math.sin(around) * flat };
      this.particles.emit({
        at: { x: orb.x + from.x, y: orb.y + from.y, z: orb.z + from.z },
        count: 1,
        sign: SIGN_OF[spell],
        colour: this.#orbColour,
        light: 2.4,
        size: 0.1,
        life: DRAWN.life,
        along: { x: -from.x / DRAWN.life, y: -from.y / DRAWN.life, z: -from.z / DRAWN.life },
      });
    }
  }

  #darkness({ current, blend }: Moment): number {
    const { doing } = current.player;
    if (doing?.kind !== 'die') return 0;
    const left = (doing.length - doing.tick + 1 - blend) * TICK_SECONDS;
    return Math.max(0, 1 - left / GOES_DARK);
  }

  /** A spell touched something: it did what it does, met plain stone, or was the wrong one. */
  #land(
    { at, on, reacted, spell }: Extract<GameEvent, { type: 'spell-landed' }>,
    objects: readonly ObjectState[],
  ): void {
    if (on !== null && !reacted) {
      // The wrong spell: no light at all, only its shape falling as ash.
      this.#puff(at, 14, 0.4);
      this.particles.emit({
        at,
        count: 7,
        sign: SIGN_OF[spell],
        colour: DULL,
        light: 0.5,
        solid: 0.9,
        size: 0.17,
        life: 0.7,
        spread: 1.1,
        weight: 5,
      });
      return;
    }
    const strength = spell === 'ember' ? 1 : 0.4;
    this.particles.emit({
      at,
      count: Math.round(26 * strength),
      sign: SIGN_OF[spell],
      colour: LIGHT_OF[spell],
      light: 2.6,
      size: 0.17,
      life: 0.45,
      spread: 4,
      weight: 7,
    });
    if (spell !== 'ember') return;
    this.#flareAt(at, LIGHT_OF.ember);
    this.#puff(at, 6, 0.45);
    // Null is plain stone or something hidden. Both take soot, so that nothing is given away.
    const surface =
      on === null ? surfaceAt([...this.#level.solids, ...this.#hidden(objects)], at) : null;
    if (surface) this.#marks.add(at, surface, 0.9);
  }

  /** What is there and solid, but that the rules tell nothing of. */
  #hidden(objects: readonly ObjectState[]): readonly Box[] {
    return objects.flatMap(({ x, y, z, hidden, solid }, i) => {
      const box = this.#level.objects[i];
      return box && hidden && solid ? [{ ...box, x, y, z }] : [];
    });
  }

  /** The way an attack goes, in radians. */
  #wayOf(who: string, monsters: GameState['monsters']): number {
    const by = monsters.find(({ id }) => id === who);
    return by?.yaw ?? this.#level.traps.find(({ id }) => id === who)?.lane.yaw ?? 0;
  }

  /**
   * An attack went through: a few short lines along its way, at the feet. The attacker must stay in
   * sight, so the sound says the rest.
   */
  #rush(feet: Point, yaw: number): void {
    this.particles.emit({
      at: above(feet, 0.3),
      count: 9,
      sign: 'streak',
      colour: BONE,
      light: 1.3,
      size: 0.34,
      life: 0.2,
      along: { x: -Math.sin(yaw) * 5, y: 0, z: -Math.cos(yaw) * 5 },
      spread: 1,
      room: 0.3,
    });
  }

  #strike(at: Point, spell: Spell | null): void {
    this.particles.emit({
      at,
      count: 24,
      sign: spell ? SIGN_OF[spell] : 'streak',
      colour: spell ? LIGHT_OF[spell] : BONE,
      light: 3,
      size: 0.2,
      life: 0.5,
      spread: 5,
      weight: 9,
    });
    // Chips of the stone that monsters are made of.
    this.particles.emit({
      at,
      count: 8,
      sign: 'dot',
      colour: DARK_STONE,
      solid: 1,
      size: 0.16,
      life: 0.6,
      spread: 3.5,
      weight: 12,
    });
    this.#flareAt(at, spell ? LIGHT_OF[spell] : BONE);
  }

  #flareAt(at: Point, colour: Color): void {
    this.#landedAt.set(at.x, at.y + 0.2, at.z);
    this.#landedColour.copy(colour);
    this.#landed.start();
  }

  #breathe(from: Point, to: Point, { reach, angle }: { reach: number; angle: number }): void {
    const way = new Vector3(to.x - from.x, to.y - from.y, to.z - from.z).normalize();
    const speed = reach / 0.4;
    const start = { x: from.x + way.x * 0.6, y: from.y + way.y * 0.6, z: from.z + way.z * 0.6 };
    for (const [size, count, light] of [
      [0.2, 46, 2],
      [0.09, 60, 3],
    ] as const) {
      this.particles.emit({
        at: start,
        count,
        sign: 'hexagon',
        colour: LIGHT_OF.frost,
        light,
        size,
        life: 0.42,
        along: { x: way.x * speed, y: way.y * speed, z: way.z * speed },
        spread: speed * Math.tan(angle / 2),
        weight: 2,
      });
    }
  }

  /** Dust that runs ahead of Force's ring over the ground. */
  #raiseDust(feet: Point, yaw: number, { reach, angle }: { reach: number; angle: number }): void {
    for (let i = 0; i < 26; i++) {
      const way = yaw + (((i * 0.618) % 1) - 0.5) * angle;
      const away = reach * (0.15 + 0.8 * ((i * 0.414) % 1));
      const [x, z] = [-Math.sin(way), -Math.cos(way)];
      this.particles.emit({
        at: { x: feet.x + x * away, y: feet.y + 0.12, z: feet.z + z * away },
        count: 1,
        sign: 'smoke',
        colour: DUST,
        light: 0.7,
        solid: 0.45,
        size: 0.5,
        life: 0.7,
        along: { x: x * 3, y: 0.5, z: z * 3 },
        glide: 0.05,
        grows: 2.4,
      });
    }
  }

  #puff(at: Point, count: number, size: number): void {
    this.particles.emit({
      at,
      count,
      sign: 'smoke',
      colour: DUST,
      light: 0.6,
      solid: 0.4,
      size,
      life: 0.6,
      spread: 1.6,
      // Many of them make a wide cloud and not a solid ball.
      room: 0.1 + 0.02 * count,
      weight: -0.4,
      glide: 0.1,
      grows: 2.2,
    });
  }

  #clear(): void {
    this.particles.clear();
    this.#waves.clear();
    this.#marks.clear();
  }
}

const SIGHT = new Color(PALETTE.sight);
const WHITE_LIGHT = new Color(1, 1, 1);
const DARK_STONE = new Color(PALETTE.basalt);

/** How far Sight reaches in this picture, in metres. */
function radiusOf({ reach, tick, length }: Pulse, { previous, blend }: Moment): number {
  const before = previous.pulse && previous.pulse.tick <= tick ? previous.pulse.tick : 0;
  return (reach * (before + (tick - before) * blend)) / length;
}

/** Small lights that rise, for what does good. */
const motes = (at: Point, count: number, colour: Color) =>
  ({
    at,
    count,
    sign: 'dot',
    colour,
    light: 2.2,
    size: 0.13,
    life: 0.9,
    spread: 0.7,
    room: 0.3,
    weight: -1.6,
  }) as const;
