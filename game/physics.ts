import RAPIER, { type Collider, type Shape, type World } from '@dimforge/rapier3d-compat';
import type { Level, Solid } from './level.ts';
import { MONSTERS } from './monsters.ts';
import type { Box, Point } from './shapes.ts';
import type { GameState } from './state.ts';
import { STEEPEST_SLOPE, STEP_HEIGHT } from './tuning.ts';

/** The gap that stays between a body and what it touches. Without one, moving along a wall jams. */
const GAP = 0.01;
/** Too short a way to count, in metres. */
const NOTHING = 1e-4;
const UPRIGHT = { x: 0, y: 0, z: 0, w: 1 };
const DOWN = { x: 0, y: -1, z: 0 };
const UP = { x: 0, y: 1, z: 0 };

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

export interface Moved extends Point {
  readonly onGround: boolean;
}

/**
 * The level as Rapier knows it, to ask what is in the way. It simulates nothing and remembers
 * nothing that matters: what never changes is built once, and everything else is put where a state
 * says before that state is asked about. Otherwise the same state could give two results.
 */
export class Physics {
  readonly #world: World;
  readonly #level: Level;
  readonly #movable = new Map<string, Collider>();
  readonly #idOf = new Map<number, string>();
  readonly #unsafe = new Set<number>();
  #arranged: Pick<GameState, 'objects' | 'monsters'> | undefined;

  static async create(level: Level): Promise<Physics> {
    await RAPIER.init();
    return new Physics(level);
  }

  private constructor(level: Level) {
    this.#level = level;
    this.#world = new RAPIER.World({ x: 0, y: 0, z: 0 });
    for (const solid of level.solids) {
      const collider = this.#world.createCollider(
        shapeOf(solid)
          .setTranslation(...middle(solid))
          .setCollisionGroups(isFor(SOLID)),
      );
      if (solid.unsafe) this.#unsafe.add(collider.handle);
    }
    for (const shrine of level.shrines) this.#addNamed(shrine.id, shrine, SOLID | TARGET);
    for (const trap of level.traps) this.#addNamed(trap.id, trap, TARGET);
    for (const object of level.objects) {
      this.#movable.set(object.id, this.#addNamed(object.id, object, 0));
    }
    for (const { id, kind, ...at } of level.monsters) {
      const { radius, height } = MONSTERS[kind];
      const size = { ...at, width: radius * 2, height, depth: radius * 2 };
      const cylinder = RAPIER.ColliderDesc.cylinder(height / 2, radius);
      this.#movable.set(id, this.#addNamed(id, size, 0, cylinder));
    }
    // Rapier finds things only where they were at its last step.
    this.#world.step();
  }

  #addNamed(id: string, box: Box, kinds: number, shape = cuboid(box)): Collider {
    const collider = this.#world.createCollider(
      shape.setTranslation(...middle(box)).setCollisionGroups(isFor(kinds)),
    );
    if ([...this.#idOf.values()].includes(id)) {
      throw new Error(`Two things in the level are called "${id}"`);
    }
    this.#idOf.set(collider.handle, id);
    return collider;
  }

  /** Puts everything that can change where this state has it. Call it before asking anything. */
  arrange({ objects, monsters }: Pick<GameState, 'objects' | 'monsters'>): void {
    if (this.#arranged?.objects === objects && this.#arranged.monsters === monsters) return;
    this.#arranged = { objects, monsters };
    let moved = false;
    for (const [i, { id, height }] of this.#level.objects.entries()) {
      const state = named(objects, i, id);
      const solid = state.solid ? SOLID : 0;
      const target = state.hidden || state.burnt ? 0 : TARGET;
      moved = this.#put(id, state, height, solid | target) || moved;
    }
    for (const [i, { id, kind }] of this.#level.monsters.entries()) {
      const state = named(monsters, i, id);
      moved =
        this.#put(id, state, MONSTERS[kind].height, state.phase === 'dead' ? 0 : TARGET) || moved;
    }
    if (moved) this.#world.step();
  }

  /** Returns whether it stood somewhere else until now. */
  #put(id: string, { x, y, z }: Point, height: number, kinds: number): boolean {
    const collider = this.#movable.get(id);
    if (!collider) throw new Error(`The level has no "${id}"`);
    if (collider.collisionGroups() !== isFor(kinds)) collider.setCollisionGroups(isFor(kinds));
    const [at, middle] = [collider.translation(), y + height / 2];
    if (same(at.x, x) && same(at.y, middle) && same(at.z, z)) return false;
    collider.setTranslation({ x, y: middle, z });
    return true;
  }

  /** How far a ball gets before it touches something solid, at most `distance`. */
  castBall(from: Point, direction: Point, radius: number, distance: number): number {
    const free = this.#free(new RAPIER.Ball(radius), from, direction, distance);
    return free ? free.distance : distance;
  }

  /** The first thing on the way that can be aimed at or that blocks the view. */
  castRay(from: Point, direction: Point, distance: number): RayHit | null {
    const ray = new RAPIER.Ray(from, direction);
    const hit = this.#world.castRay(ray, distance, true, undefined, looksFor(SOLID | TARGET));
    if (!hit) return null;
    const { x, y, z } = ray.pointAt(hit.timeOfImpact);
    return { x, y, z, id: this.#aimedAt(hit.collider), distance: hit.timeOfImpact };
  }

  /** Whether no stone lies between two places. */
  isClear(from: Point, to: Point): boolean {
    const by = { x: to.x - from.x, y: to.y - from.y, z: to.z - from.z };
    const ray = new RAPIER.Ray(from, by);
    return this.#world.castRay(ray, 1, true, undefined, looksFor(SOLID)) === null;
  }

  /** The floor straight under a point. It is safe when it never changes and holds no trap. */
  floorUnder(from: Point, distance: number): { readonly y: number; readonly safe: boolean } | null {
    const ray = new RAPIER.Ray(from, DOWN);
    const hit = this.#world.castRay(ray, distance, true, undefined, looksFor(SOLID));
    if (!hit) return null;
    const { handle } = hit.collider;
    return {
      y: from.y - hit.timeOfImpact,
      safe: !this.#idOf.has(handle) && !this.#unsafe.has(handle),
    };
  }

  /** Whether someone there, on the ground or in the air, has only a pit or deep water below. */
  isPit(at: Point, fallBelow: number): boolean {
    const y = at.y + STEP_HEIGHT;
    return this.floorUnder({ ...at, y }, y - fallBelow) === null;
  }

  /** A body that walks. It is not in anybody's way, and it keeps no place of its own. */
  createWalker(radius: number, height: number): Walker {
    const collider = this.#world.createCollider(
      RAPIER.ColliderDesc.cylinder(height / 2, radius).setCollisionGroups(isFor(0)),
    );
    const controller = this.#world.createCharacterController(GAP);
    controller.setMaxSlopeClimbAngle(STEEPEST_SLOPE);
    controller.setMinSlopeSlideAngle(STEEPEST_SLOPE);
    const slide = (at: Point, by: Point): Moved => {
      collider.setTranslation(at);
      controller.computeColliderMovement(collider, by, undefined, looksFor(SOLID));
      const { x, y, z } = controller.computedMovement();
      return {
        x: at.x + x,
        y: at.y + y,
        z: at.z + z,
        onGround: controller.computedGrounded(),
      };
    };
    // Upwards a little thinner, or the riser that it stands against would hold it down.
    const thinner = new RAPIER.Cylinder(height / 2, radius - GAP);
    return new Walker(height, {
      slide,
      above: (at, distance) => this.#free(thinner, at, UP, distance)?.distance ?? distance,
      below: (at, distance) => this.#free(collider.shape, at, DOWN, distance),
    });
  }

  /** How far a shape can move before the gap to something solid closes, or null if all the way. */
  #free(shape: Shape, from: Point, direction: Point, distance: number): Free | null {
    const hit = this.#world.castShape(
      from,
      UPRIGHT,
      direction,
      shape,
      0,
      distance + GAP,
      false,
      undefined,
      looksFor(SOLID),
    );
    return hit && { distance: hit.time_of_impact - GAP, steepness: Math.acos(hit.normal1.y) };
  }

  /** The name of something hidden is never told. It looks like the stone around it. */
  #aimedAt(collider: Collider): string | null {
    const isTarget = ((collider.collisionGroups() >> 16) & TARGET) !== 0;
    return isTarget ? (this.#idOf.get(collider.handle) ?? null) : null;
  }
}

interface Free {
  readonly distance: number;
  /** The angle between what was touched and flat ground, in radians. */
  readonly steepness: number;
}

/** What a walker asks of the world about its own body, with its middle `at` some place. */
interface Asks {
  /** Goes there, along walls and up slopes if need be. */
  slide(at: Point, by: Point): Moved;
  /** How much room there is overhead. */
  above(at: Point, distance: number): number;
  /** The floor, or null when there is none within `distance`. */
  below(at: Point, distance: number): Free | null;
}

/**
 * Rapier's character controller slides along walls. Steps are climbed and descended here: its own
 * way of doing it stops for a tick now and then, takes off at the top of stairs, and lets a body
 * with a round underside climb more than it should.
 */
export class Walker {
  readonly #middle: number;
  readonly #ask: Asks;

  constructor(height: number, ask: Asks) {
    this.#middle = height / 2 + GAP;
    this.#ask = ask;
  }

  /** `feet` is where it stands, and `x` and `z` are how far it wants to go. */
  walk(feet: Point, x: number, z: number): Moved {
    const at = this.#middleOf(feet);
    const low = this.#ask.slide(at, { x, y: 0, z });
    const wanted = Math.hypot(x, z);
    if (this.#progress(at, low, x, z) < wanted * 0.99) {
      const high = this.#step(at, x, z);
      if (high && this.#progress(at, high, x, z) > this.#progress(at, low, x, z)) {
        return this.#feetOf(high);
      }
    }
    // Follow stairs and slopes down. Without floor in reach, this is where it begins to fall.
    const floor = this.#ask.below(low, STEP_HEIGHT + GAP);
    if (!floor) return this.#feetOf({ ...low, onGround: false });
    // Rapier's last digits change from tick to tick. Standing still is standing still.
    const drop = Math.abs(floor.distance) < NOTHING ? 0 : floor.distance;
    return this.#feetOf({ ...low, y: low.y - drop, onGround: true });
  }

  /** As `walk`, in the air, with `down` metres to fall. */
  fall(feet: Point, x: number, z: number, down: number): Moved {
    return this.#feetOf(this.#ask.slide(this.#middleOf(feet), { x, y: -down, z }));
  }

  /** The same way one step higher, or null when that does not end on something to stand on. */
  #step(at: Point, x: number, z: number): Moved | null {
    // Half a gap more than the step, or less than the ceiling, so that it scrapes neither.
    const lift = this.#ask.above(at, STEP_HEIGHT + GAP) - GAP / 2;
    const over = this.#ask.slide({ ...at, y: at.y + lift }, { x, y: 0, z });
    const floor = this.#ask.below(over, over.y - at.y + STEP_HEIGHT);
    if (!floor || floor.steepness > STEEPEST_SLOPE) return null;
    return { ...over, y: over.y - floor.distance, onGround: true };
  }

  /** How far it came in the direction it wanted. */
  #progress(from: Point, to: Point, x: number, z: number): number {
    return ((to.x - from.x) * x + (to.z - from.z) * z) / Math.hypot(x, z);
  }

  #middleOf(feet: Point): Point {
    return { x: feet.x, y: feet.y + this.#middle, z: feet.z };
  }

  #feetOf(moved: Moved): Moved {
    return { ...moved, y: moved.y - this.#middle };
  }
}

/** Rapier keeps fewer digits. */
const same = (a: number, b: number): boolean => a === Math.fround(b);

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
