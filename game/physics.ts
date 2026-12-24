import RAPIER, { type Collider, type Shape, type World } from '@dimforge/rapier3d-compat';
import type { Level, Solid } from './level.ts';
import { MONSTERS } from './monsters.ts';
import { along, type Box, type Point } from './shapes.ts';
import type { GameState } from './state.ts';
import { STEP_HEIGHT } from './tuning.ts';
import { Walker } from './walker.ts';

/** The gap that stays between the camera and what it touches, in metres. */
const GAP = 0.01;
const UPRIGHT = { x: 0, y: 0, z: 0, w: 1 };
const RESTING = { x: 0, y: 0, z: 0 };
const DOWN = { x: 0, y: -1, z: 0 };

/** What a collider is there for. It may be both. */
const SOLID = 1;
const TARGET = 2;
const ANYTHING = 0xffff;
const isFor = (kinds: number): number => (kinds << 16) | ANYTHING;
const looksFor = (kinds: number): number => (ANYTHING << 16) | kinds;

export interface RayHit extends Point {
  /** Null for stone that never changes. */
  readonly id: string | null;
  readonly distance: number;
}

/** Something that can move or change. Where it is comes from the state that is asked about. */
interface Movable {
  readonly id: string;
  readonly shape: Shape;
  readonly height: number;
  /** Its middle. */
  at: Point;
  kinds: number;
}

/**
 * The level as Rapier knows it, to ask what is in the way. Rapier only answers questions about
 * shapes here; it moves nothing and simulates nothing.
 *
 * What never changes is a world that is built once and never touched again. Everything else is kept
 * apart from it and asked about one by one, because a world in which things have moved answers a
 * little differently from a new one, and then the same state could give two results.
 */
export class Physics {
  readonly #still: World;
  readonly #level: Level;
  readonly #movable = new Map<string, Movable>();
  readonly #idOf = new Map<number, string>();
  readonly #unsafe = new Set<number>();
  /** Everything solid, for bodies that walk. */
  #walls: readonly Solid[] = [];

  static async create(level: Level): Promise<Physics> {
    await RAPIER.init();
    return new Physics(level);
  }

  private constructor(level: Level) {
    this.#level = level;
    this.#still = new RAPIER.World(RESTING);
    const ids = new Set<string>();
    for (const { id } of [...level.objects, ...level.monsters, ...level.traps, ...level.shrines]) {
      if (ids.has(id)) throw new Error(`Two things in the level are called "${id}"`);
      ids.add(id);
    }
    for (const solid of level.solids) {
      const { handle } = this.#addStill(solid, shapeOf(solid), SOLID);
      if (solid.unsafe) this.#unsafe.add(handle);
    }
    const named = [
      ...level.shrines.map((shrine) => ({ ...shrine, kinds: SOLID | TARGET })),
      ...level.traps.map((trap) => ({ ...trap, kinds: TARGET })),
    ];
    for (const { id, kinds, ...box } of named) {
      this.#idOf.set(this.#addStill(box, cuboid(box), kinds).handle, id);
    }
    for (const { id, width, height, depth } of level.objects) {
      const shape = new RAPIER.Cuboid(width / 2, height / 2, depth / 2);
      this.#movable.set(id, { id, shape, height, at: RESTING, kinds: 0 });
    }
    for (const { id, kind } of level.monsters) {
      const { radius, height } = MONSTERS[kind];
      const shape = new RAPIER.Cylinder(height / 2, radius);
      this.#movable.set(id, { id, shape, height, at: RESTING, kinds: 0 });
    }
    // Rapier finds things only after a step.
    this.#still.step();
  }

  #addStill(box: Box, shape: RAPIER.ColliderDesc, kinds: number): Collider {
    return this.#still.createCollider(
      shape.setTranslation(...middle(box)).setCollisionGroups(isFor(kinds)),
    );
  }

  /** Puts everything that can change where this state has it. Call it before asking anything. */
  arrange({ objects, monsters }: Pick<GameState, 'objects' | 'monsters'>): void {
    const walls: Solid[] = [...this.#level.solids, ...this.#level.shrines];
    for (const [i, { id, width, height, depth }] of this.#level.objects.entries()) {
      const state = named(objects, i, id);
      if (state.solid) walls.push({ x: state.x, y: state.y, z: state.z, width, height, depth });
      const target = state.hidden || state.burnt ? 0 : TARGET;
      this.#put(id, state, (state.solid ? SOLID : 0) | target);
    }
    for (const [i, { id }] of this.#level.monsters.entries()) {
      const state = named(monsters, i, id);
      this.#put(id, state, state.phase === 'dead' ? 0 : TARGET);
    }
    this.#walls = walls;
  }

  #put(id: string, { x, y, z }: Point, kinds: number): void {
    const movable = this.#movable.get(id);
    if (!movable) throw new Error(`The level has no "${id}"`);
    movable.at = { x, y: y + movable.height / 2, z };
    movable.kinds = kinds;
  }

  *#movables(kinds: number): Generator<Movable> {
    for (const movable of this.#movable.values()) if (movable.kinds & kinds) yield movable;
  }

  /** How far a shape gets before it touches something solid, or null if it touches nothing. */
  #stop(shape: Shape, from: Point, way: Point, distance: number): number | null {
    const groups = looksFor(SOLID);
    const still = this.#still.castShape(
      ...([from, UPRIGHT, way, shape, 0, distance, false, undefined, groups] as const),
    );
    let first = still?.time_of_impact ?? null;
    for (const { shape: other, at } of this.#movables(SOLID)) {
      const hit = other.castShape(
        ...([
          at,
          UPRIGHT,
          RESTING,
          shape,
          from,
          UPRIGHT,
          way,
          0,
          first ?? distance,
          false,
        ] as const),
      );
      if (hit) first = hit.time_of_impact;
    }
    return first;
  }

  #isFree(shape: Shape, at: Point): boolean {
    const groups = looksFor(SOLID);
    if (this.#still.intersectionWithShape(at, UPRIGHT, shape, undefined, groups)) return false;
    for (const other of this.#movables(SOLID)) {
      if (other.shape.intersectsShape(other.at, UPRIGHT, shape, at, UPRIGHT)) return false;
    }
    return true;
  }

  /** How far a ball gets before it touches something solid, at most `distance`. */
  castBall(from: Point, direction: Point, radius: number, distance: number): number {
    const ball = new RAPIER.Ball(radius);
    const stop = this.#stop(ball, from, direction, distance + GAP);
    const free = Math.max(0, stop === null ? distance : stop - GAP);
    if (free === 0 || this.#isFree(ball, along(from, direction, free))) return free;
    // Rapier misses something once in a while. Then look step by step.
    let step = 0;
    while (step + GAP < free && this.#isFree(ball, along(from, direction, step + GAP))) step += GAP;
    return step;
  }

  /** The first thing on the way that can be aimed at or that blocks the view. */
  castRay(from: Point, direction: Point, distance: number): RayHit | null {
    const hit = this.#ray(from, direction, distance, SOLID | TARGET);
    if (!hit) return null;
    const isTarget = (hit.kinds & TARGET) !== 0;
    // The name of something hidden is never told. It looks like the stone around it.
    const id = isTarget ? hit.id : null;
    return { ...along(from, direction, hit.distance), id, distance: hit.distance };
  }

  #ray(
    from: Point,
    direction: Point,
    distance: number,
    kinds: number,
  ): { distance: number; id: string | null; kinds: number; safe: boolean } | null {
    const ray = new RAPIER.Ray(from, direction);
    const still = this.#still.castRay(ray, distance, true, undefined, looksFor(kinds));
    let first = null;
    if (still) {
      const { handle } = still.collider;
      const id = this.#idOf.get(handle) ?? null;
      first = {
        distance: still.timeOfImpact,
        id,
        kinds: still.collider.collisionGroups() >> 16,
        safe: id === null && !this.#unsafe.has(handle),
      };
    }
    for (const { id, shape, at, kinds: its } of this.#movables(kinds)) {
      const far = shape.castRay(ray, at, UPRIGHT, first?.distance ?? distance, true);
      if (far >= 0) first = { distance: far, id, kinds: its, safe: false };
    }
    return first;
  }

  /** Whether no stone lies between two places. */
  isClear(from: Point, to: Point): boolean {
    const by = { x: to.x - from.x, y: to.y - from.y, z: to.z - from.z };
    return this.#ray(from, by, 1, SOLID) === null;
  }

  /** The floor straight under a point. It is safe when it never changes and holds no trap. */
  floorUnder(from: Point, distance: number): { readonly y: number; readonly safe: boolean } | null {
    const hit = this.#ray(from, DOWN, distance, SOLID);
    return hit && { y: from.y - hit.distance, safe: hit.safe };
  }

  /** Whether someone there, on the ground or in the air, has only a pit or deep water below. */
  isPit(at: Point, fallBelow: number): boolean {
    const y = at.y + STEP_HEIGHT;
    return this.floorUnder({ ...at, y }, y - fallBelow) === null;
  }

  /** A body that walks. It is not in anybody's way, and it keeps no place of its own. */
  createWalker(radius: number, height: number): Walker {
    return new Walker(radius, height, () => this.#walls);
  }
}

function named<T extends { readonly id: string }>(list: readonly T[], i: number, id: string): T {
  const one = list[i];
  if (one?.id !== id) throw new Error(`The state does not fit the level at "${id}"`);
  return one;
}

const middle = ({ x, y, z, height }: Box): [number, number, number] => [x, y + height / 2, z];

const cuboid = ({ width, height, depth }: Box): RAPIER.ColliderDesc =>
  RAPIER.ColliderDesc.cuboid(width / 2, height / 2, depth / 2);

function shapeOf(solid: Solid): RAPIER.ColliderDesc {
  if (solid.risesTo === undefined) return cuboid(solid);
  const points: number[] = [];
  for (const x of [-1, 1]) {
    for (const z of [-1, 1]) {
      const stays = { north: z < 0, south: z > 0, west: x < 0, east: x > 0 }[solid.risesTo];
      for (const y of stays ? [-1, 1] : [-1]) {
        points.push((x * solid.width) / 2, (y * solid.height) / 2, (z * solid.depth) / 2);
      }
    }
  }
  const ramp = RAPIER.ColliderDesc.convexHull(new Float32Array(points));
  if (!ramp) throw new Error('A ramp needs a size');
  return ramp;
}
