import { readFile } from 'node:fs/promises';
import { NodeIO } from '@gltf-transform/core';
import { Matrix4, SkinnedMesh, Vector3, type Bone, type Group } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { Guardian } from '../render/characters/guardian/guardian.ts';

export const GUARDIAN = 'public/assets/characters/guardian.glb';

/** The guardian as the game loads it, but without its pictures, which Node cannot open. */
export async function realGuardian(): Promise<Group> {
  const io = new NodeIO();
  const file = await io.readBinary(await readFile(GUARDIAN));
  for (const picture of file.getRoot().listTextures()) picture.dispose();
  const bytes = new Uint8Array(await io.writeBinary(file));
  return (await new GLTFLoader().parseAsync(bytes.buffer, '')).scene;
}

export function skinOf(guardian: Guardian): SkinnedMesh {
  let skin: SkinnedMesh | undefined;
  guardian.root.traverse((item) => {
    if (item instanceof SkinnedMesh) skin = item as SkinnedMesh;
  });
  if (!skin) throw new Error('No skin');
  return skin;
}

/** Where a bone is, in the world. */
export function placeOf(guardian: Guardian, name: string): Vector3 {
  const bone = guardian.root.getObjectByName(name);
  if (!bone) throw new Error(`No ${name}`);
  return bone.getWorldPosition(new Vector3());
}

/** The corner of a stone that lies furthest in a direction, and how far that is, seen from its bone. */
interface Outermost {
  readonly way: Vector3;
  readonly out: number;
  readonly corner: Vector3;
}
const STEPS = [-1, 0, 1];
const WAYS = STEPS.flatMap((x) => STEPS.flatMap((y) => STEPS.map((z) => new Vector3(x, y, z))))
  .filter((way) => way.length() > 0)
  .map((way) => way.normalize());

/** Every stone with all of its corners as they are drawn: measured on the mesh, not on the code. */
export class Stones {
  readonly #corners = new Map<string, Vector3[]>();
  readonly #bones: readonly Bone[];

  constructor(guardian: Guardian) {
    const { geometry, skeleton } = skinOf(guardian);
    const [places, bones] = [geometry.getAttribute('position'), geometry.getAttribute('skinIndex')];
    this.#bones = skeleton.bones;
    for (let i = 0; i < places.count; i++) {
      const bone = bones.getX(i);
      const name = skeleton.bones[bone]?.name ?? '';
      const list = this.#corners.get(name) ?? [];
      this.#corners.set(name, list);
      const place = new Vector3().fromBufferAttribute(places, i);
      list.push(place.applyMatrix4(skeleton.boneInverses[bone] ?? new Matrix4()));
    }
  }

  /** All of its corners in the world. */
  of(name: string): Vector3[] {
    const bone = this.#bone(name);
    return (this.#corners.get(name) ?? []).map((place) =>
      place.clone().applyMatrix4(bone.matrixWorld),
    );
  }

  /** Only its outermost corners, always in the same order: enough to see how it moves. */
  outermost(name: string): Vector3[] {
    const bone = this.#bone(name);
    return this.#hull(name).map(({ corner }) => corner.clone().applyMatrix4(bone.matrixWorld));
  }

  /** Metres that the deepest outermost corner of one of `names` is inside of one of `others`. */
  depth(names: readonly string[], others: readonly string[]): number {
    let deepest = 0;
    const corners = names.flatMap((name) => this.outermost(name));
    for (const other of others) {
      const inverse = new Matrix4().copy(this.#bone(other).matrixWorld).invert();
      for (const corner of corners) {
        const place = corner.clone().applyMatrix4(inverse);
        const depths = this.#hull(other).map(({ way, out }) => out - place.dot(way));
        deepest = Math.max(deepest, Math.min(...depths));
      }
    }
    return deepest;
  }

  readonly #hulls = new Map<string, readonly Outermost[]>();
  #hull(name: string): readonly Outermost[] {
    const known = this.#hulls.get(name);
    if (known) return known;
    const corners = this.#corners.get(name) ?? [];
    const hull = WAYS.map((way) => {
      let [out, corner] = [-Infinity, new Vector3()];
      for (const other of corners) {
        const far = other.dot(way);
        if (far > out) [out, corner] = [far, other];
      }
      return { way, out, corner };
    });
    this.#hulls.set(name, hull);
    return hull;
  }

  #bone(name: string): Bone {
    const bone = this.#bones.find((other) => other.name === name);
    if (!bone) throw new Error(`No ${name}`);
    return bone;
  }

  /** The heights of its lowest and highest corner. */
  heights(name: string): readonly [number, number] {
    const heights = this.of(name).map(({ y }) => y);
    return [Math.min(...heights), Math.max(...heights)];
  }
}
