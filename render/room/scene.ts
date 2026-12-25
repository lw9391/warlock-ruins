import {
  DoubleSide,
  type BufferGeometry,
  type Camera,
  type Mesh,
  type Scene,
  type Texture,
  type Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { GameEvent } from '../../game/events.ts';
import type { Level, LevelObject } from '../../game/level.ts';
import type { Box } from '../../game/shapes.ts';
import type { Moment } from '../blend.ts';
import type { Lanes } from '../effects/lanes.ts';
import type { Particles } from '../effects/particles.ts';
import { grainTexture, singleChannel } from '../grain.ts';
import { WorldMaterial, type SharedUniforms } from '../material.ts';
import { PALETTE } from '../palette.ts';
import type { RenderSettings } from '../settings.ts';
import { solidGeometry, solidMesh } from './boxes.ts';
import { loadMonsters, type MonsterFigure } from './monster-figure.ts';
import { Monsters } from './monsters.ts';
import { createThing, type Thing } from './things.ts';
import { Traps } from './traps.ts';

const GRAIN_SIZE = 512;
const GROOVE = '#2B2620';

export interface RoomParts {
  readonly shared: SharedUniforms;
  readonly level: Level;
  readonly settings: RenderSettings;
  /** Address of public/assets/characters, ending in a slash. */
  readonly folder: string;
  readonly particles: Particles;
  readonly lanes: Lanes;
}

/**
 * A level in plain boxes, just enough to walk around in, with the things and the monsters in it.
 * Every box is exactly what the rules collide with.
 */
export class RoomScene {
  readonly characterMaterial: WorldMaterial;
  readonly #lanes: Lanes;
  readonly #materials: readonly WorldMaterial[];
  readonly #grain: Texture;
  /** The same with one channel, only while the settings ask for it. */
  #greyGrain: Texture | undefined;
  readonly #things: readonly Thing[];
  /** The line on the floor along which a thing slides, for those that do. */
  readonly #grooves: readonly (Mesh | null)[];
  readonly #ids: readonly string[];
  readonly #monsters: Monsters;
  readonly #traps: Traps;
  readonly #fires: Vector3[] = [];

  static async load(scene: Scene, parts: RoomParts): Promise<RoomScene> {
    const { shared, level, folder } = parts;
    const kinds = level.monsters.map(({ kind }) => kind);
    return new RoomScene(scene, parts, await loadMonsters(kinds, { folder, shared }));
  }

  /** `bodies` are those of the level's monsters, in the same order. */
  constructor(scene: Scene, parts: Omit<RoomParts, 'folder'>, bodies: readonly MonsterFigure[]) {
    const { shared, settings, level, particles, lanes } = parts;
    const grain = grainTexture(GRAIN_SIZE, 11);
    this.characterMaterial = new WorldMaterial({
      shared,
      settings,
      grain,
      grainSize: 1.5,
      doubleSided: true,
      character: true,
    });
    this.#lanes = lanes;
    this.#grain = grain;
    this.#monsters = new Monsters(scene, level.monsters, bodies, particles);
    const materials = [this.characterMaterial];
    this.#materials = materials;
    const stone = (): WorldMaterial => {
      const material = new WorldMaterial({ shared, settings, grain, grainSize: 4 });
      materials.push(material);
      return material;
    };

    const plain = stone();
    // With only the far sides, as usual, light gets in where two walls meet.
    plain.shadowSide = DoubleSide;
    const still = [
      ...level.solids.map((solid) => solidGeometry(solid, PALETTE.limestone)),
      ...level.shrines.flatMap((shrine) => [
        solidGeometry(shrine, PALETTE.bone),
        // Jade is for secrets and rewards, and shrines are among them.
        solidGeometry(band(shrine), PALETTE.jade, 1.6),
      ]),
    ];
    scene.add(solidMesh(mergeGeometries(still), plain));
    this.#things = level.objects.map((object) => createThing(object, { particles, stone }));
    this.#grooves = level.objects.map((object) => {
      if (!object.groove) return null;
      const groove = solidMesh(grooveGeometry(object, object.groove), plain);
      groove.name = 'groove';
      scene.add(groove);
      return groove;
    });
    this.#ids = level.objects.map(({ id }) => id);
    scene.add(...this.#things.map(({ root }) => root));
    this.#traps = new Traps(scene, level.traps, plain, particles);
  }

  /** Places that hold fire, for the point lights. */
  get fires(): readonly Vector3[] {
    return this.#fires;
  }

  /** The textures in use. */
  get textures(): readonly Texture[] {
    return [this.#greyGrain ?? this.#grain, ...this.#monsters.textures];
  }

  /** Slow: shaders are compiled again, and new textures sent, before the next picture. */
  configure(settings: RenderSettings): void {
    const grey = settings.grainChannels === 1;
    if (grey !== (this.#greyGrain !== undefined)) {
      (this.#greyGrain ?? this.#grain).dispose();
      this.#greyGrain = grey ? singleChannel(this.#grain) : undefined;
    }
    for (const material of this.#materials) {
      material.configure(settings, this.#greyGrain ?? this.#grain);
    }
  }

  handle(events: readonly GameEvent[]): void {
    this.#monsters.handle(events);
    for (const event of events) {
      if (event.type === 'trap-phase' && event.phase === 'strike') {
        this.#traps.get(event.who)?.strike();
      }
      if (event.type !== 'reacted') continue;
      const { who, did } = event;
      if (did === 'freeze') this.#traps.get(who)?.freeze();
      if (did === 'hurt' || did === 'stagger' || did === 'slow' || did === 'shove') continue;
      this.#things[this.#ids.indexOf(who)]?.react?.(did);
    }
  }

  /** `world` is how many seconds have passed in the game, and `seconds` for whoever plays it. */
  update(moment: Moment, eye: Camera, world: number, seconds: number): void {
    const { previous, current, blend } = moment;
    this.#fires.length = 0;
    current.objects.forEach((to, i) => {
      const thing = this.#things[i];
      thing?.update({ from: previous.objects[i] ?? to, to, blend, seconds: world });
      // It would give away what is hidden.
      const groove = this.#grooves[i];
      if (groove) groove.visible = !to.hidden;
      if (thing?.fire) this.#fires.push(thing.fire);
    });
    this.#lanes.begin();
    this.#monsters.update(moment, this.#lanes, eye, [world, seconds]);
    this.#traps.update(moment, this.#lanes);
  }
}

/** The glowing line around a shrine, a little below its top. */
function band(shrine: Box): Box {
  return {
    ...shrine,
    y: shrine.y + shrine.height * 0.72,
    height: 0.06,
    width: shrine.width + 0.03,
    depth: shrine.depth + 0.03,
  };
}

/** The dark line on the floor along which a block slides. */
function grooveGeometry(block: Box, groove: NonNullable<LevelObject['groove']>): BufferGeometry {
  const [length, middle] = [groove.to - groove.from + 1, (groove.from + groove.to) / 2];
  const flat = { y: block.y, height: 0.012 };
  const line =
    groove.axis === 'x'
      ? { ...flat, x: middle, z: block.z, width: length, depth: 0.3 }
      : { ...flat, x: block.x, z: middle, width: 0.3, depth: length };
  return solidGeometry(line, GROOVE);
}
