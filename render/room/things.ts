import {
  BoxGeometry,
  BufferGeometry,
  Color,
  DoubleSide,
  EdgesGeometry,
  Float32BufferAttribute,
  Group,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  type Object3D,
  type Vector3,
} from 'three';
import type { LevelObject, ObjectKind } from '../../game/level.ts';
import type { ObjectState } from '../../game/state.ts';
import { blendPoint, TICK_SECONDS } from '../blend.ts';
import type { Particles } from '../effects/particles.ts';
import { LIGHT_OF } from '../effects/signs.ts';
import type { WorldMaterial } from '../material.ts';
import { PALETTE } from '../palette.ts';
import { seededRandom } from '../random.ts';
import { boxGeometry, solidMesh } from './boxes.ts';
import { carving, sides } from './carving.ts';

/** What a picture tells a thing. */
export interface ThingMoment {
  readonly from: ObjectState;
  readonly to: ObjectState;
  readonly blend: number;
  /** Seconds that have passed in the game since the last picture. */
  readonly seconds: number;
}

/** Something that spells change, as drawn. `root` stands where the state has it. */
export interface Thing {
  readonly root: Object3D;
  update(moment: ThingMoment): void;
  /** It was touched in this tick, and this is what it did. */
  react?(did: 'light' | 'burn-away' | 'slide' | 'freeze' | 'show'): void;
  /** Where it holds fire, or null. */
  readonly fire?: Vector3 | null;
}

export interface ThingParts {
  readonly particles: Particles;
  /** Makes another world material, which is changed together with the others by the speed test. */
  readonly stone: () => WorldMaterial;
}

export function createThing(object: LevelObject, parts: ThingParts): Thing {
  return new MAKERS[object.kind](object, parts);
}

const SMOKE = new Color('#6B5F55');
const SOOT = new Color('#17120F');
const WHITE = new Color(1, 1, 1);
const DUST = new Color(PALETTE.limestoneLight);

/** Counts how many particles are due, whatever the length of a picture. */
class Rate {
  #owed = 0;

  take(seconds: number, perSecond: number): number {
    this.#owed = Math.min(this.#owed + seconds * perSecond, 30);
    const now = Math.floor(this.#owed);
    this.#owed -= now;
    return now;
  }
}

abstract class Still implements Thing {
  readonly root = new Group();
  protected readonly object: LevelObject;
  protected readonly particles: Particles;

  constructor(object: LevelObject, { particles }: ThingParts) {
    this.object = object;
    this.particles = particles;
  }

  update({ from, to, blend }: ThingMoment): void {
    const { x, y, z } = blendPoint(from, to, blend);
    this.root.position.set(x, y, z);
    this.root.visible = !to.hidden;
  }
}

/** A bowl that stays lit. */
class Brazier extends Still {
  readonly #coals: Mesh;
  readonly #rate = new Rate();
  #lit = false;

  constructor(object: LevelObject, parts: ThingParts) {
    super(object, parts);
    const { width, height, depth } = object;
    const body = solidMesh(boxGeometry(object, PALETTE.limestoneDark), parts.stone());
    this.#coals = new Mesh(
      new BoxGeometry(width * 0.7, 0.06, depth * 0.7),
      new MeshBasicMaterial({ color: new Color(PALETTE.fire).multiplyScalar(2) }),
    );
    this.#coals.position.y = height + 0.03;
    const ash = new Mesh(
      new BoxGeometry(width * 0.74, 0.04, depth * 0.74),
      new MeshLambertMaterial({ color: SOOT }),
    );
    ash.position.y = height + 0.02;
    this.root.add(body, ash, this.#coals);
    carving(this.root, 'triangle', 0.5, sides(width, depth, height * 0.55), 'dark');
  }

  get fire(): Vector3 | null {
    if (!this.#lit) return null;
    return this.root.position.clone().setY(this.root.position.y + this.object.height + 0.5);
  }

  override update(moment: ThingMoment): void {
    super.update(moment);
    this.#lit = moment.to.lit;
    this.#coals.visible = this.#lit;
    if (!this.#lit) return;
    flames(this.particles, this.root.position, this.object.height + 0.12, {
      count: this.#rate.take(moment.seconds, 38),
      room: this.object.width * 0.22,
      size: 0.42,
    });
  }
}

/** Dry growth that blackens, curls and is gone within a second (ART_DIRECTION, section 6). */
class Vines extends Still {
  readonly #material: WorldMaterial;
  readonly #body: Mesh;
  readonly #rate = new Rate();
  #burning = Infinity;

  constructor(object: LevelObject, parts: ThingParts) {
    super(object, parts);
    this.#material = parts.stone();
    this.#body = solidMesh(vineGeometry(object), this.#material);
    this.root.add(this.#body);
    const { height, depth } = object;
    const middle = { x: 0, y: height * 0.5, z: 0 };
    carving(this.#body, 'triangle', 0.8, [
      { at: { ...middle, z: depth / 2 + 0.03 }, normal: { x: 0, y: 0, z: 1 } },
      { at: { ...middle, z: -depth / 2 - 0.03 }, normal: { x: 0, y: 0, z: -1 } },
    ]);
  }

  react(): void {
    this.#burning = 0;
  }

  get fire(): Vector3 | null {
    return this.#burning < 1 ? this.root.position.clone().setY(this.root.position.y + 1.4) : null;
  }

  override update(moment: ThingMoment): void {
    super.update(moment);
    this.#burning += moment.seconds;
    const gone = moment.to.burnt ? Math.min(1, this.#burning) : 0;
    this.root.visible &&= gone < 1;
    this.#material.color.copy(WHITE).lerp(SOOT, Math.min(1, gone * 2));
    const { height, width } = this.object;
    // It hangs from above and rolls up.
    const left = 1 - gone * gone;
    this.#body.scale.set(1, Math.max(0.02, left), 1 + gone * 1.5);
    this.#body.position.y = height * (1 - left);
    if (gone === 0 || gone === 1) return;
    const count = this.#rate.take(moment.seconds, 150);
    for (let i = 0; i < count; i++) {
      const across = ((i * 0.618 + this.#burning * 7) % 1) - 0.5;
      const { x, y, z } = this.root.position;
      const at = { x: x + across * width, y, z };
      flames(this.particles, at, height * (1 - left * ((i * 0.37 + this.#burning * 3) % 1)), {
        count: 1,
        room: 0.12,
        size: 0.5,
      });
    }
  }
}

/** Slides within its groove. The rules may move it by a whole cell at once. */
class Block extends Still {
  static readonly speed = 3;
  readonly #rate = new Rate();
  #placed = false;

  constructor(object: LevelObject, parts: ThingParts) {
    super(object, parts);
    const { width, height, depth } = object;
    this.root.add(solidMesh(boxGeometry(object, PALETTE.limestoneLight), parts.stone()));
    carving(this.root, 'brokenRing', 0.75, sides(width, depth, height / 2));
  }

  override update({ from, to, blend, seconds }: ThingMoment): void {
    const { position } = this.root;
    const goal = blendPoint(from, to, blend);
    this.root.visible = !to.hidden;
    const [dx, dz] = [goal.x - position.x, goal.z - position.z];
    const away = Math.hypot(dx, dz);
    const step = Block.speed * seconds;
    // Two cells away it was put back, by a reset.
    if (!this.#placed || away > 1.5 || away <= Math.max(step, 0.001)) {
      position.set(goal.x, goal.y, goal.z);
      this.#placed = true;
      return;
    }
    position.set(position.x + (dx / away) * step, goal.y, position.z + (dz / away) * step);
    const count = this.#rate.take(seconds, 60);
    if (count === 0) return;
    this.particles.emit({
      at: { x: position.x, y: position.y + 0.08, z: position.z },
      count,
      sign: 'smoke',
      colour: DUST,
      light: 0.6,
      solid: 0.5,
      size: 0.4,
      life: 0.6,
      spread: 0.8,
      room: 0.5,
      grows: 2,
    });
  }
}

/** Water that a spell turns into a pale sheet, which cracks before it melts. */
class Water extends Still {
  /** Seconds before its end in which the sheet cracks (ART_DIRECTION, section 6). */
  static readonly cracks = 3;
  readonly #sheet = new Group();
  readonly #cracks: Mesh;
  readonly #cracksInAll: number;
  readonly #top: number;
  #frozen = Infinity;

  constructor(object: LevelObject, parts: ThingParts) {
    super(object, parts);
    const { width, height, depth } = object;
    this.#top = height;
    const water = new Mesh(boxGeometry(object, PALETTE.skyTop), parts.stone());
    water.receiveShadow = true;
    const ice = new Mesh(
      new BoxGeometry(width, 0.1, depth),
      new MeshLambertMaterial({
        color: '#DDF1FA',
        emissive: PALETTE.frost,
        emissiveIntensity: 0.22,
      }),
    );
    ice.receiveShadow = true;
    const cracks = crackGeometry(width, depth);
    this.#cracksInAll = cracks.getAttribute('position').count;
    this.#cracks = new Mesh(cracks, new MeshBasicMaterial({ color: '#1F5C7E', side: DoubleSide }));
    this.#cracks.position.y = 0.055;
    this.#sheet.add(ice, this.#cracks);
    this.#sheet.position.y = height - 0.04;
    this.root.add(water, this.#sheet);
    // On the floor in front of both banks. Always there, so it tells what the water is.
    const edge = depth / 2 + 0.55;
    carving(this.root, 'hexagon', 0.8, [
      { at: { x: 0, y: height + 0.15, z: edge }, normal: { x: 0, y: 1, z: 0 } },
      { at: { x: 0, y: height + 0.15, z: -edge }, normal: { x: 0, y: 1, z: 0 } },
    ]);
  }

  react(): void {
    this.#frozen = 0;
    this.#burst(70, 0.6);
  }

  override update(moment: ThingMoment): void {
    super.update(moment);
    const { from, to, seconds } = moment;
    this.#frozen += seconds;
    if (from.frozenTicks > 0 && to.frozenTicks === 0 && this.#sheet.visible) this.#burst(50, 1);
    this.#sheet.visible = to.frozenTicks > 0;
    if (!this.#sheet.visible) return;
    // Rime spreads from the middle.
    const spread = Math.min(1, 0.15 + this.#frozen / 0.35);
    this.#sheet.scale.set(spread, 1, spread);
    const left = to.frozenTicks * TICK_SECONDS;
    const share = Math.min(1, Math.max(0, 1 - left / Water.cracks));
    // Whole triangles only.
    this.#cracks.geometry.setDrawRange(0, Math.ceil((share * this.#cracksInAll) / 6) * 6);
    this.#cracks.visible = share > 0;
  }

  #burst(count: number, up: number): void {
    const { x, y, z } = this.root.position;
    const { width, depth } = this.object;
    for (let i = 0; i < count; i++) {
      const [a, b] = [((i * 0.618) % 1) - 0.5, ((i * 0.414) % 1) - 0.5];
      this.particles.emit({
        at: { x: x + a * width, y: y + this.#top + 0.05, z: z + b * depth },
        count: 1,
        sign: 'hexagon',
        colour: LIGHT_OF.frost,
        light: 1.6,
        size: 0.14,
        life: 0.7,
        spread: 0.8,
        along: { x: 0, y: 1.2 * up, z: 0 },
        weight: 2,
      });
    }
  }
}

/** Shows as violet lines that turn solid, and says so when it is about to go. */
class Step extends Still {
  /** Seconds until the lines are filled, and before the end in which it flickers. */
  static readonly fills = 0.5;
  static readonly warns = 1;
  readonly #material: WorldMaterial;
  readonly #body: Mesh;
  readonly #lines: LineSegments;
  readonly #violet = new Color(PALETTE.sight);
  #shown = Infinity;

  constructor(object: LevelObject, parts: ThingParts) {
    super(object, parts);
    this.#material = parts.stone();
    this.#material.emissive.copy(this.#violet);
    // Always, since changing it would compile a shader in the middle of the game.
    this.#material.transparent = true;
    this.#body = solidMesh(boxGeometry(object, PALETTE.bone), this.#material);
    this.#lines = new LineSegments(
      new EdgesGeometry(this.#body.geometry),
      new LineBasicMaterial({ color: this.#violet.clone().multiplyScalar(3) }),
    );
    this.#lines.scale.setScalar(1.01);
    this.root.add(this.#body, this.#lines);
  }

  react(): void {
    this.#shown = 0;
    const { x, y, z } = this.root.position;
    this.particles.emit({
      at: { x, y: y + this.object.height, z },
      count: 26,
      sign: 'dot',
      colour: this.#violet,
      light: 2.5,
      size: 0.14,
      life: 0.8,
      spread: 0.9,
      room: 0.5,
      weight: -1,
    });
  }

  override update(moment: ThingMoment): void {
    super.update(moment);
    this.#shown += moment.seconds;
    const filled = Math.min(1, this.#shown / Step.fills);
    const left = moment.to.shownTicks * TICK_SECONDS;
    const ends = left > 0 && left < Step.warns;
    const flicker = ends && Math.floor(left * 10) % 2 === 0;
    this.#body.visible = filled > 0.15 && !flicker;
    this.#material.opacity = filled;
    // What is there only for a while keeps a violet light, unlike stone.
    this.#material.emissiveIntensity = moment.to.shownTicks > 0 ? 0.25 + 1.2 * (1 - filled) : 0;
    this.#lines.visible = moment.to.shownTicks > 0;
  }
}

const MAKERS: Readonly<Record<ObjectKind, new (object: LevelObject, parts: ThingParts) => Thing>> =
  { brazier: Brazier, vines: Vines, block: Block, water: Water, step: Step };

function flames(
  particles: Particles,
  { x, y, z }: { readonly x: number; readonly y: number; readonly z: number },
  height: number,
  { count, room, size }: { readonly count: number; readonly room: number; readonly size: number },
): void {
  if (count <= 0) return;
  const at = { x, y: y + height, z };
  particles.emit({
    at,
    count,
    sign: 'dot',
    colour: LIGHT_OF.ember,
    light: 1.5,
    size,
    life: 0.55,
    along: { x: 0, y: 1.1, z: 0 },
    spread: 0.25,
    room,
    weight: -1.2,
    grows: 0.25,
  });
  if (Math.floor(at.x * 13 + count) % 3 !== 0) return;
  particles.emit({
    at: { ...at, y: at.y + 0.5 },
    count: 1,
    sign: 'smoke',
    colour: SMOKE,
    light: 0.4,
    solid: 0.3,
    size: 0.4,
    life: 1.2,
    along: { x: 0.1, y: 1.1, z: 0 },
    spread: 0.2,
    grows: 2.4,
  });
}

/** Hanging strands of different lengths and greens, dry in between. */
function vineGeometry({ width, height, depth }: LevelObject): BufferGeometry {
  const random = seededRandom(19);
  const [positions, normals, colours]: [number[], number[], number[]] = [[], [], []];
  const [dry, green] = [new Color('#8A7A45'), new Color(PALETTE.foliageDeep)];
  const colour = new Color();
  const strands = 34;
  for (let i = 0; i < strands; i++) {
    const x = ((i + 0.5) / strands - 0.5) * width;
    const z = (random() - 0.5) * depth;
    const half = 0.05 + random() * 0.05;
    const low = i % 3 === 0 ? height * random() * 0.35 : 0.02;
    colour.copy(dry).lerp(green, random() * 0.7);
    const strand = new BoxGeometry(half * 2, height - low, 0.06)
      .rotateY(random() * 1.2)
      .translate(x, low + (height - low) / 2, z)
      .toNonIndexed();
    positions.push(...strand.getAttribute('position').array);
    normals.push(...strand.getAttribute('normal').array);
    for (let k = 0; k < strand.getAttribute('position').count; k++) {
      colours.push(colour.r, colour.g, colour.b);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new Float32BufferAttribute(normals, 3));
  geometry.setAttribute('color', new Float32BufferAttribute(colours, 3));
  geometry.setAttribute(
    '_glow',
    new Float32BufferAttribute(new Float32Array(positions.length / 3), 1),
  );
  return geometry;
}

/** Thin jagged lines from a few points outwards, in the order in which they open. */
function crackGeometry(width: number, depth: number): BufferGeometry {
  const random = seededRandom(8);
  const pieces: { readonly when: number; readonly corners: readonly number[] }[] = [];
  for (let crack = 0; crack < 16; crack++) {
    let [x, z] = [(random() - 0.5) * width * 0.7, (random() - 0.5) * depth * 0.7];
    let way = random() * Math.PI * 2;
    const start = random() * 0.6;
    for (let i = 0; i < 9; i++) {
      way += (random() - 0.5) * 1.3;
      const length = 0.18 + random() * 0.25;
      const [nx, nz] = [
        Math.max(-width / 2, Math.min(width / 2, x + Math.cos(way) * length)),
        Math.max(-depth / 2, Math.min(depth / 2, z + Math.sin(way) * length)),
      ];
      const half = 0.028 * (1 - i / 12);
      const [sx, sz] = [-Math.sin(way) * half, Math.cos(way) * half];
      pieces.push({
        when: start + i * 0.06,
        corners: [
          ...[x - sx, 0, z - sz, x + sx, 0, z + sz, nx + sx, 0, nz + sz],
          ...[x - sx, 0, z - sz, nx + sx, 0, nz + sz, nx - sx, 0, nz - sz],
        ],
      });
      [x, z] = [nx, nz];
    }
  }
  pieces.sort((a, b) => a.when - b.when);
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    'position',
    new Float32BufferAttribute(
      pieces.flatMap(({ corners }) => corners),
      3,
    ),
  );
  return geometry;
}
