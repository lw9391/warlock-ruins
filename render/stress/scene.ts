import {
  BufferGeometry,
  DataTexture,
  Float32BufferAttribute,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  Points,
  PointsMaterial,
  Quaternion,
  RGBAFormat,
  Vector3,
  type Material,
  type Scene,
  type Texture,
} from 'three';
import { Jaguar } from '../characters/jaguar.ts';
import { grainTexture, singleChannel } from '../grain.ts';
import { WorldMaterial, type SharedUniforms } from '../material.ts';
import { PALETTE } from '../palette.ts';
import { seededRandom, spread } from '../random.ts';
import type { RenderSettings } from '../settings.ts';
import { backdropPyramid, createPieces, type PieceName } from './pieces.ts';

/** Repeated pieces are grouped by squares of this many metres, so that unseen ones are skipped. */
const REGION = 64 / 3;
/** Half the side of the square that is built, in metres. */
const EXTENT = 32;
/**
 * One grain texture with its smaller copies takes 5 MB; four and the shadow map take 53. That is far
 * below the budget since the grain has one channel (task 0.8), so this scene measures no memory.
 */
const GRAIN_SIZE = 2048;

const FLAMES_HEIGHT = 1.5;

interface Placement {
  readonly piece: PieceName;
  readonly at: Vector3;
  readonly yaw: number;
  readonly scale: number;
}

interface Runner {
  readonly jaguar: Jaguar;
  readonly centre: Vector3;
  readonly radius: number;
  readonly pace: number;
  readonly start: number;
}

/**
 * A made-up plaza with as much to draw as the budgets of ART_DIRECTION, section 8, allow. It is there to
 * measure, not to play: nothing in it is a rule, a level or final art.
 */
export class StressScene {
  /** Places that hold fire, for the point lights. */
  readonly fires: readonly Vector3[];
  readonly characterMaterial: Material;
  /** Four grains: ground, walls, props, bodies. */
  readonly #grains: readonly Texture[];
  /** The same with one channel, only while the settings ask for them. */
  #greyGrains: readonly Texture[] = [];
  /** Every material of the world, with the number of its grain. */
  readonly #materials: readonly (readonly [material: WorldMaterial, grain: number])[];
  readonly #runners: readonly Runner[];
  readonly #blobs: InstancedMesh;
  readonly #dust: Points;

  constructor(
    scene: Scene,
    shared: SharedUniforms,
    options: {
      readonly realShadows: boolean;
      readonly landmark: boolean;
      readonly settings: RenderSettings;
    },
  ) {
    const { settings } = options;
    const grains = [11, 22, 33, 44].map((seed) => grainTexture(GRAIN_SIZE, seed));
    const [ground, walls, props, bodies] = grains;
    if (!ground || !walls || !props || !bodies) throw new Error('Four grains expected');
    this.#grains = grains;

    const materials: Readonly<Record<PieceName, WorldMaterial>> = {
      floor: new WorldMaterial({ shared, settings, grain: ground, grainSize: 4 }),
      stairs: new WorldMaterial({ shared, settings, grain: ground, grainSize: 4 }),
      wall: new WorldMaterial({ shared, settings, grain: walls }),
      cornice: new WorldMaterial({ shared, settings, grain: walls }),
      column: new WorldMaterial({ shared, settings, grain: props, grainSize: 2 }),
      brazier: new WorldMaterial({ shared, settings, grain: props, grainSize: 2 }),
      rubble: new WorldMaterial({ shared, settings, grain: props, grainSize: 2 }),
      plant: new WorldMaterial({ shared, settings, grain: props, grainSize: 2, doubleSided: true }),
    };
    const characterMaterial = new WorldMaterial({
      shared,
      settings,
      grain: bodies,
      grainSize: 1.5,
      doubleSided: true,
      character: true,
    });
    this.characterMaterial = characterMaterial;
    this.#materials = [...Object.values(materials), characterMaterial].map((material) => [
      material,
      grains.indexOf(material.grain),
    ]);

    const placements = layOut();
    this.fires = placements
      .filter(({ piece }) => piece === 'brazier')
      .map(({ at }) => at.clone().setY(at.y + FLAMES_HEIGHT));
    addInstances(scene, placements, materials);

    const pyramid = new Mesh(
      backdropPyramid(),
      new MeshBasicMaterial({ vertexColors: true, fog: false }),
    );
    pyramid.position.set(-14, -4, -150);
    pyramid.visible = options.landmark;
    scene.add(pyramid);

    this.#runners = createRunners(scene, this.characterMaterial);
    this.#blobs = createBlobs(this.#runners.length + 1);
    this.#blobs.visible = !options.realShadows;
    this.#dust = createDust();
    scene.add(this.#blobs, this.#dust);
  }

  /** The textures in use. */
  get textures(): readonly Texture[] {
    return this.#greyGrains.length > 0 ? this.#greyGrains : this.#grains;
  }

  /** Slow: shaders are compiled again, and new textures sent, before the next picture. */
  configure(settings: RenderSettings): void {
    const grey = settings.grainChannels === 1;
    if (grey !== this.#greyGrains.length > 0) {
      for (const texture of this.textures) texture.dispose();
      this.#greyGrains = grey ? this.#grains.map(singleChannel) : [];
    }
    for (const [material, grain] of this.#materials) {
      const texture = this.textures[grain];
      if (texture) material.configure(settings, texture);
    }
  }

  update(player: Vector3, seconds: number): void {
    const place = new Matrix4();
    const lift = new Vector3(0, 0.03, 0);
    this.#runners.forEach(({ jaguar, centre, radius, pace, start }, i) => {
      const angle = start + (seconds * pace) / Math.max(radius, 1);
      const { mesh } = jaguar;
      if (radius > 0) {
        mesh.position.set(
          centre.x + Math.cos(angle) * radius,
          centre.y,
          centre.z + Math.sin(angle) * radius,
        );
        // It faces -Z when unturned, and runs along the circle.
        mesh.rotation.y = -angle + Math.PI;
      }
      jaguar.pose(start + seconds * (radius > 0 ? pace / 2.6 : 0.4), radius > 0 ? 1 : 0);
      this.#blobs.setMatrixAt(i, place.makeTranslation(mesh.position.clone().add(lift)));
    });
    this.#blobs.setMatrixAt(this.#runners.length, place.makeTranslation(player.clone().add(lift)));
    this.#blobs.instanceMatrix.needsUpdate = true;

    this.#dust.position.set(
      player.x + Math.sin(seconds * 0.11) * 2,
      Math.sin(seconds * 0.23) * 0.4,
      player.z + Math.cos(seconds * 0.13) * 2,
    );
  }
}

/** Where every piece stands: a floor, ruins in rows that leave a road open, and growth between. */
function layOut(): Placement[] {
  const random = seededRandom(2026);
  const placements: Placement[] = [];
  const put = (piece: PieceName, x: number, y: number, z: number, yaw = 0, scale = 1): void => {
    placements.push({ piece, at: new Vector3(x, y, z), yaw, scale });
  };
  const quarter = Math.PI / 2;

  for (let x = -EXTENT + 2; x < EXTENT; x += 4) {
    for (let z = -EXTENT + 2; z < EXTENT; z += 4) {
      put('floor', x, 0, z, Math.floor(random() * 4) * quarter);
    }
  }

  // Two terraces of walls on each side of the road, and a stair with walls at its end.
  for (const side of [-1, 1]) {
    for (let z = -EXTENT + 2; z < EXTENT; z += 4) {
      const facing = -side * quarter;
      if (random() < 0.85) {
        put('wall', side * 13, 0, z, facing);
        put('cornice', side * 13.3, 2.97, z, facing);
      }
      put('wall', side * 21, 0, z, facing);
      put('wall', side * 21.3, 2.95, z, facing);
      if (random() < 0.7) put('cornice', side * 21.6, 5.9, z, facing);
    }
    for (let z = -22; z <= 10; z += 8) {
      put('column', side * 8, 0, z, random());
      put('brazier', side * 6, 0, z + 4);
    }
  }
  for (let x = -10; x <= 10; x += 4) {
    const open = Math.abs(x) < 4;
    put('stairs', x, 0, -25, 0);
    put('stairs', x, 1.5, -27, 0);
    if (!open) {
      put('wall', x, 3, -30);
      put('cornice', x, 5.97, -30.3);
    }
  }

  for (let i = 0; i < 72; i++) {
    const side = random() < 0.5 ? -1 : 1;
    put(
      'rubble',
      side * (7 + random() * 12),
      0,
      spread(random, 28),
      random() * 6,
      0.6 + random() * 0.7,
    );
  }
  // As many as the budget leaves beside the warlock's 12,000 triangles.
  for (let i = 0; i < 220; i++) {
    const side = random() < 0.5 ? -1 : 1;
    const x = side * (4.5 + random() * 15);
    put('plant', x, 0, spread(random, 30), random() * 6, 0.6 + random() * 0.9);
  }
  return placements;
}

function addInstances(
  scene: Scene,
  placements: readonly Placement[],
  materials: Readonly<Record<PieceName, Material>>,
): void {
  const groups = new Map<string, Placement[]>();
  for (const placement of placements) {
    const { piece, at } = placement;
    const key = `${piece} ${Math.floor((at.x + EXTENT) / REGION)} ${Math.floor((at.z + EXTENT) / REGION)}`;
    const group = groups.get(key);
    if (group) group.push(placement);
    else groups.set(key, [placement]);
  }

  const pieces = createPieces();
  const matrix = new Matrix4();
  const up = new Vector3(0, 1, 0);
  for (const group of groups.values()) {
    const [first] = group;
    if (!first) continue;
    const { piece } = first;
    const mesh = new InstancedMesh(pieces[piece], materials[piece], group.length);
    group.forEach(({ at, yaw, scale }, i) => {
      matrix.compose(
        at,
        new Quaternion().setFromAxisAngle(up, yaw),
        new Vector3(scale, scale, scale),
      );
      mesh.setMatrixAt(i, matrix);
    });
    mesh.computeBoundingSphere();
    // The floor receives shadows but throws none that could be seen.
    mesh.castShadow = piece !== 'floor';
    mesh.receiveShadow = true;
    scene.add(mesh);
  }
}

function createRunners(scene: Scene, material: Material): Runner[] {
  const runners: Runner[] = [];
  const add = (centre: Vector3, radius: number, pace: number, start: number): Jaguar => {
    const jaguar = new Jaguar(material);
    jaguar.mesh.position.copy(centre);
    scene.add(jaguar.mesh);
    runners.push({ jaguar, centre, radius, pace, start });
    return jaguar;
  };
  // Two rings run ahead of the player, and the others stand and watch.
  for (let i = 0; i < 6; i++) add(new Vector3(0, 0, -9), 4.2, 5.5, (i / 6) * Math.PI * 2);
  for (let i = 0; i < 8; i++) add(new Vector3(0, 0, -18), 4.6, 5.5, (i / 8) * Math.PI * 2);
  for (const [x, z, yaw] of [
    [-3.4, -3, -2.5],
    [3.6, -4, 2.4],
    [-6.2, -11, -2.6],
    [6.2, -12, 2.6],
    [-9.5, -6, -1.9],
    [9.5, -7, 1.9],
    [-9.5, -18, -2.4],
    [9.5, -18, 2.4],
    [0, -9, 3.1],
  ] as const) {
    add(new Vector3(x, 0, z), 0, 0, x).mesh.rotation.y = yaw;
  }
  return runners;
}

/** Soft dark spots under the characters, for rooms without real shadows. */
function createBlobs(count: number): InstancedMesh {
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const x = ((i % size) / (size - 1)) * 2 - 1;
    const y = (Math.floor(i / size) / (size - 1)) * 2 - 1;
    data[i * 4 + 3] = Math.round(190 * Math.max(0, 1 - Math.hypot(x, y)) ** 1.3);
  }
  const map = new DataTexture(data, size, size, RGBAFormat);
  map.needsUpdate = true;
  const material = new MeshBasicMaterial({ map, transparent: true, depthWrite: false });
  const blobs = new InstancedMesh(new PlaneGeometry(2, 2).rotateX(-Math.PI / 2), material, count);
  blobs.frustumCulled = false;
  return blobs;
}

function createDust(): Points {
  const random = seededRandom(5);
  const places = Array.from({ length: 400 }, () => [
    spread(random, 14),
    0.2 + random() * 5,
    spread(random, 14),
  ]);
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(places.flat(), 3));
  const material = new PointsMaterial({
    color: PALETTE.bone,
    size: 0.035,
    transparent: true,
    opacity: 0.3,
    depthWrite: false,
  });
  return new Points(geometry, material);
}
