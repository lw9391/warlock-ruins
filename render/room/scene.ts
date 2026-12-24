import {
  BoxGeometry,
  Color,
  Float32BufferAttribute,
  Mesh,
  type BufferGeometry,
  type Material,
  type Scene,
  type Texture,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Level, ObjectKind, Solid } from '../../game/level.ts';
import type { Box } from '../../game/shapes.ts';
import { blendMonster, type Moment } from '../blend.ts';
import { grainTexture, singleChannel } from '../grain.ts';
import { WorldMaterial, type SharedUniforms } from '../material.ts';
import { PALETTE } from '../palette.ts';
import type { RenderSettings } from '../settings.ts';

const GRAIN_SIZE = 512;

const COLOUR_OF: Readonly<Record<ObjectKind, string>> = {
  brazier: PALETTE.limestoneDark,
  vines: PALETTE.foliageLit,
  block: PALETTE.limestoneLight,
  water: PALETTE.skyTop,
  step: PALETTE.bone,
};

/**
 * A level in plain boxes, just enough to walk around in. Every box is exactly what the rules
 * collide with.
 */
export class RoomScene {
  readonly characterMaterial: WorldMaterial;
  readonly #level: Level;
  readonly #stone: WorldMaterial;
  readonly #grain: Texture;
  /** The same with one channel, only while the settings ask for it. */
  #greyGrain: Texture | undefined;
  readonly #objects: readonly Mesh[];
  readonly #monsters: readonly Mesh[];
  #fires: readonly Vector3[] = [];

  constructor(scene: Scene, shared: SharedUniforms, level: Level, settings: RenderSettings) {
    this.#level = level;
    this.#grain = grainTexture(GRAIN_SIZE, 11);
    const grain = this.#grain;
    this.#stone = new WorldMaterial({ shared, settings, grain, grainSize: 4 });
    this.characterMaterial = new WorldMaterial({
      shared,
      settings,
      grain,
      grainSize: 1.5,
      doubleSided: true,
      character: true,
    });

    const still = [
      ...level.solids.map((solid) => solidGeometry(solid, PALETTE.limestone)),
      ...level.shrines.map((shrine) => solidGeometry(shrine, PALETTE.bone)),
      ...level.traps.map((trap) => solidGeometry(trap, PALETTE.basalt)),
    ];
    scene.add(solidMesh(mergeGeometries(still), this.#stone));
    this.#objects = level.objects.map((object) =>
      solidMesh(boxGeometry(object, COLOUR_OF[object.kind]), this.#stone),
    );
    // Stand-ins for the bodies, with the head towards -Z.
    this.#monsters = level.monsters.map(() =>
      solidMesh(boxGeometry({ width: 0.6, height: 1.1, depth: 1.8 }, PALETTE.basalt), this.#stone),
    );
    scene.add(...this.#objects, ...this.#monsters);
  }

  /** Places that hold fire, for the point lights. */
  get fires(): readonly Vector3[] {
    return this.#fires;
  }

  /** The textures in use. */
  get textures(): readonly Texture[] {
    return [this.#greyGrain ?? this.#grain];
  }

  /** Slow: shaders are compiled again, and new textures sent, before the next picture. */
  configure(settings: RenderSettings): void {
    const grey = settings.grainChannels === 1;
    if (grey !== (this.#greyGrain !== undefined)) {
      (this.#greyGrain ?? this.#grain).dispose();
      this.#greyGrain = grey ? singleChannel(this.#grain) : undefined;
    }
    for (const material of [this.#stone, this.characterMaterial]) {
      material.configure(settings, this.#greyGrain ?? this.#grain);
    }
  }

  update(_player: Vector3, _seconds: number, { previous, current, blend }: Moment): void {
    const fires: Vector3[] = [];
    current.objects.forEach((object, i) => {
      const mesh = this.#objects[i];
      if (!mesh) return;
      mesh.position.set(object.x, object.y, object.z);
      mesh.visible = !object.hidden && !object.burnt;
      const height = this.#level.objects[i]?.height ?? 0;
      if (object.lit) fires.push(new Vector3(object.x, object.y + height + 0.4, object.z));
    });
    this.#fires = fires;
    current.monsters.forEach((monster, i) => {
      const { x, y, z, yaw } = blendMonster(previous.monsters[i] ?? monster, monster, blend);
      this.#monsters[i]?.position.set(x, y, z);
      this.#monsters[i]?.rotation.set(0, yaw, 0);
    });
  }
}

function solidMesh(geometry: BufferGeometry, material: Material): Mesh {
  const mesh = new Mesh(geometry, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** A box of one colour that stands on the point it is placed at. */
function boxGeometry(
  { width, height, depth }: Pick<Box, 'width' | 'height' | 'depth'>,
  colour: string,
): BufferGeometry {
  const geometry = new BoxGeometry(width, height, depth).translate(0, height / 2, 0).toNonIndexed();
  const { count } = geometry.getAttribute('position');
  const { r, g, b } = new Color(colour);
  const colours = Array.from({ length: count }, () => [r, g, b]).flat();
  geometry.setAttribute('color', new Float32BufferAttribute(colours, 3));
  geometry.setAttribute('_glow', new Float32BufferAttribute(new Float32Array(count), 1));
  return geometry;
}

function solidGeometry(solid: Solid, colour: string): BufferGeometry {
  const geometry = boxGeometry(solid, colour);
  if (solid.risesTo !== undefined) {
    // Lowers the side of the top opposite to the one that stays.
    const corners = geometry.getAttribute('position');
    for (let i = 0; i < corners.count; i++) {
      const [x, z] = [corners.getX(i), corners.getZ(i)];
      if ({ north: z > 0, south: z < 0, west: x > 0, east: x < 0 }[solid.risesTo]) {
        corners.setY(i, 0);
      }
    }
    geometry.computeVertexNormals();
  }
  return geometry.translate(solid.x, solid.y, solid.z);
}
