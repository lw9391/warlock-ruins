import {
  Color,
  Group,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  type Material,
  type Object3D,
} from 'three';
import type { MonsterKind } from '../../game/state.ts';
import type { ShownMonster } from '../blend.ts';
import { Jaguar } from '../characters/jaguar.ts';
import type { SharedUniforms } from '../material.ts';
import { PALETTE } from '../palette.ts';

/** What the room uses of a monster's body, whoever made it. */
export interface MonsterFigure {
  /** Placed and turned by the room. */
  readonly root: Object3D;
  /** `seconds` have passed in the game since the last picture. */
  update(seconds: number, shown: ShownMonster): void;
}

export interface MonsterParts {
  /** Address of public/assets/characters, ending in a slash. */
  readonly folder: string;
  readonly shared: SharedUniforms;
  readonly material: Material;
}

/** The only place that knows which body a kind of monster has. */
const BODIES: Readonly<Record<MonsterKind, (parts: MonsterParts) => Promise<MonsterFigure>>> = {
  jaguar: ({ material }) => Promise.resolve(new StandInJaguar(material)),
};

export const loadMonster = (kind: MonsterKind, parts: MonsterParts): Promise<MonsterFigure> =>
  BODIES[kind](parts);

const HEAD = 2;
/** Metres that the body covers in one gallop, and the speed at which it is stretched out. */
const GALLOP = 2.6;
const FULL_SPEED = 5.5;

const ease = (x: number): number => x * x * (3 - 2 * x);

/**
 * The jaguar of the stress scene, which can only gallop, moved as a whole for everything else. It
 * is here until the real one is ready.
 */
class StandInJaguar implements MonsterFigure {
  readonly root = new Group();
  readonly #jaguar: Jaguar;
  readonly #eyes: Mesh;
  #stride = 0;

  constructor(material: Material) {
    this.#jaguar = new Jaguar(material);
    const { mesh } = this.#jaguar;
    this.root.add(mesh);
    const eye = new PlaneGeometry(0.34, 0.07).rotateY(Math.PI).translate(0, 0.27, -0.36);
    const danger = new Color(PALETTE.danger).multiplyScalar(4);
    this.#eyes = new Mesh(eye, new MeshBasicMaterial({ color: danger }));
    mesh.skeleton.bones[HEAD]?.add(this.#eyes);
  }

  update(seconds: number, { phase, seconds: time, length, speed }: ShownMonster): void {
    const { mesh } = this.#jaguar;
    const share = length > 0 ? Math.min(1, time / length) : 0;
    const effort = Math.min(1, speed / FULL_SPEED);
    this.#stride += seconds * (speed > 0 ? speed / GALLOP : 0.3);
    // DESIGN, section 6: red only while an attack is winding up.
    this.#eyes.visible = phase === 'windup';
    let [up, pitch, roll, back, stretch, stride, reach] = [0, 0, 0, 0, 1, this.#stride, effort];
    if (phase === 'notice') {
      const raised = ease(Math.min(1, time / 0.15));
      [pitch, up] = [0.16 * raised, 0.04 * raised];
    } else if (phase === 'windup') {
      const crouched = ease(Math.min(1, time / 0.2));
      const tremble = Math.sin(time * 70) * 0.012 * share;
      [up, pitch, back, stretch] = [
        -0.24 * crouched,
        -0.14 * crouched,
        0.35 * crouched + tremble,
        0.88,
      ];
      [stride, reach] = [0.5, 0.45 * crouched];
    } else if (phase === 'strike') {
      up = Math.sin(Math.PI * share) * 0.75;
      pitch = 0.45 * Math.cos(Math.PI * share);
      [stretch, stride, reach] = [1.15, 0.25 + share * 0.5, 1];
    } else if (phase === 'recover') {
      pitch = -0.14 * (1 - ease(share));
      up = -0.12 * (1 - ease(share));
    } else if (phase === 'stagger') {
      const left = 1 - share;
      [roll, pitch] = [Math.sin(time * 19) * 0.22 * left, 0.3 * left];
      [stride, reach] = [0.7, 0.5 * left];
    } else if (phase === 'dead') {
      const fallen = ease(Math.min(1, time / 0.35));
      const sunk = Math.max(0, share - 0.6) / 0.4;
      [roll, up] = [(Math.PI / 2) * fallen, 0.2 * fallen - 0.9 * sunk];
      [stride, reach] = [0.6, 0.4];
    }
    this.#jaguar.pose(stride, reach);
    mesh.position.set(0, up, back);
    mesh.rotation.set(pitch, 0, roll);
    mesh.scale.set(1, 1, stretch);
  }
}
