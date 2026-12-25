import {
  BoxGeometry,
  Color,
  Group,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Mesh,
  type Scene,
} from 'three';
import type { LevelTrap } from '../../game/level.ts';
import type { TrapState } from '../../game/state.ts';
import { TICK_SECONDS, type Moment } from '../blend.ts';
import type { Lanes } from '../effects/lanes.ts';
import type { Particles } from '../effects/particles.ts';
import { LIGHT_OF } from '../effects/signs.ts';
import type { WorldMaterial } from '../material.ts';
import { PALETTE } from '../palette.ts';
import { boxGeometry, solidMesh } from './boxes.ts';
import { carving } from './carving.ts';
import { progress } from './monsters.ts';

/** Holes in the wall, across and up. */
const HOLES = [5, 2] as const;
const HOLE = 0.11;
/** Metres per second. A dart crosses the lane in less time than it strikes. */
const DART_SPEED = 26;
/** Metres that the plate stands out of the floor. */
const PLATE = 0.04;

/** The wall with the holes, its plate on the floor, and its darts. */
class DartWall {
  readonly #trap: LevelTrap;
  readonly #particles: Particles;
  readonly #holes: InstancedMesh;
  readonly #hole = new MeshBasicMaterial();
  readonly #ice: Mesh;
  readonly #dark = new Color('#0B0A10');
  readonly #danger = new Color(PALETTE.danger).multiplyScalar(4);

  constructor(scene: Scene, trap: LevelTrap, stone: WorldMaterial, particles: Particles) {
    this.#trap = trap;
    this.#particles = particles;
    const root = new Group();
    root.position.set(trap.x, trap.y, trap.z);
    root.add(solidMesh(boxGeometry(trap, PALETTE.basalt), stone));

    // Seen from the wall, -Z is the way the darts fly. The box is longest along its wall.
    const front = new Group();
    front.rotation.y = trap.lane.yaw;
    front.position.y = trap.height / 2;
    const [along, thick] = [Math.max(trap.width, trap.depth), Math.min(trap.width, trap.depth)];
    this.#holes = new InstancedMesh(
      new BoxGeometry(HOLE, HOLE, 0.02),
      this.#hole,
      HOLES[0] * HOLES[1],
    );
    this.#places().forEach(({ across, up }, i) => {
      this.#holes.setMatrixAt(i, new Matrix4().makeTranslation(across, up, -thick / 2 - 0.005));
    });
    this.#ice = new Mesh(
      new BoxGeometry(along + 0.06, trap.height + 0.06, thick + 0.12),
      new MeshLambertMaterial({
        color: '#DDF1FA',
        emissive: PALETTE.frost,
        emissiveIntensity: 0.25,
        transparent: true,
        opacity: 0.82,
      }),
    );
    this.#ice.name = 'dart-ice';
    front.add(this.#holes, this.#ice);
    carving(
      front,
      'hexagon',
      0.5,
      [
        // Beside the holes, where Frost has to go.
        { at: { x: 0, y: trap.height / 2 + 0.35, z: -thick / 2 }, normal: { x: 0, y: 0, z: -1 } },
      ],
      'dark',
    );
    root.add(front);

    const { minX, maxX, minZ, maxZ } = trap.plate;
    const plate = solidMesh(
      boxGeometry(
        { width: maxX - minX - 0.12, height: PLATE, depth: maxZ - minZ - 0.12 },
        PALETTE.limestoneLight,
      ),
      stone,
    );
    plate.position.set((minX + maxX) / 2, trap.lane.y, (minZ + maxZ) / 2);
    scene.add(root, plate);
  }

  update(from: TrapState, to: TrapState, blend: number, lanes: Lanes): void {
    const goesOn = from.phase === to.phase && from.tick <= to.tick;
    const seconds = ((goesOn ? from.tick : 0) * (1 - blend) + to.tick * blend) * TICK_SECONDS;
    const warns = to.phase === 'warning';
    const strikes = to.phase === 'strike';
    if (warns || strikes) {
      const filled = warns ? progress({ seconds, length: to.length * TICK_SECONDS }) : 1;
      lanes.add(this.#trap.lane, filled);
    }
    this.#hole.color.copy(warns ? this.#danger : this.#dark);
    this.#ice.visible = to.frozenTicks > 0;
  }

  strike(): void {
    const { lane, x, z, y, height } = this.#trap;
    const [sin, cos] = [Math.sin(lane.yaw), Math.cos(lane.yaw)];
    for (const { across, up } of this.#places()) {
      this.#particles.emit({
        at: { x: x + cos * across, y: y + height / 2 + up, z: z - sin * across },
        count: 1,
        sign: 'streak',
        colour: LIGHT_OF.force,
        light: 1.6,
        solid: 0.6,
        size: 0.8,
        life: lane.length / DART_SPEED,
        along: { x: -sin * DART_SPEED, y: 0, z: -cos * DART_SPEED },
      });
    }
  }

  freeze(): void {
    const { x, y, z, height } = this.#trap;
    this.#particles.emit({
      at: { x, y: y + height / 2, z },
      count: 40,
      sign: 'hexagon',
      colour: LIGHT_OF.frost,
      light: 1.6,
      size: 0.13,
      life: 0.6,
      spread: 1.6,
      room: 0.5,
      weight: 2,
    });
  }

  /** Metres from the middle of the wall to each hole. */
  #places(): readonly { readonly across: number; readonly up: number }[] {
    const { width, depth, height } = this.#trap;
    const [count, rows] = HOLES;
    const [along, upwards] = [Math.max(width, depth) / count, height / rows];
    return Array.from({ length: count * rows }, (_, i) => ({
      across: ((i % count) - (count - 1) / 2) * along,
      up: (Math.floor(i / count) - (rows - 1) / 2) * upwards,
    }));
  }
}

export class Traps {
  readonly #traps: ReadonlyMap<string, DartWall>;

  constructor(
    scene: Scene,
    traps: readonly LevelTrap[],
    stone: WorldMaterial,
    particles: Particles,
  ) {
    this.#traps = new Map(
      traps.map((trap) => [trap.id, new DartWall(scene, trap, stone, particles)]),
    );
  }

  get(id: string): DartWall | undefined {
    return this.#traps.get(id);
  }

  update({ previous, current, blend }: Moment, lanes: Lanes): void {
    current.traps.forEach((state, i) => {
      this.#traps.get(state.id)?.update(previous.traps[i] ?? state, state, blend, lanes);
    });
  }
}
