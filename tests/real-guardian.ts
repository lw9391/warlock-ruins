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
    const bone = this.#bones.find((other) => other.name === name);
    if (!bone) throw new Error(`No ${name}`);
    return (this.#corners.get(name) ?? []).map((place) =>
      place.clone().applyMatrix4(bone.matrixWorld),
    );
  }

  /** The heights of its lowest and highest corner. */
  heights(name: string): readonly [number, number] {
    const heights = this.of(name).map(({ y }) => y);
    return [Math.min(...heights), Math.max(...heights)];
  }
}
