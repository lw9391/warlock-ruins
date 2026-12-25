import { readFile } from 'node:fs/promises';
import { NodeIO } from '@gltf-transform/core';
import { SkinnedMesh, Vector3, type Group, type Object3D } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { ConvexHull } from 'three/addons/math/ConvexHull.js';
import type { BoneName } from '../../../render/characters/sentinel/rig.ts';

export const SENTINEL = 'public/assets/characters/sentinel.glb';

/** The sentinel as the game loads it, but without its pictures, which Node cannot open. */
export async function realSentinel(): Promise<Group> {
  const io = new NodeIO();
  const file = await io.readBinary(await readFile(SENTINEL));
  for (const picture of file.getRoot().listTextures()) picture.dispose();
  const bytes = new Uint8Array(await io.writeBinary(file));
  return (await new GLTFLoader().parseAsync(bytes.buffer, '')).scene;
}

export function skinIn(body: Object3D): SkinnedMesh {
  let skin: SkinnedMesh | undefined;
  body.traverse((item) => {
    if (item instanceof SkinnedMesh) skin = item as SkinnedMesh;
  });
  if (!skin) throw new Error('No skin');
  return skin;
}

/** One convex stone of the body, seen from the joint of its bone. */
export interface Stone {
  readonly bone: BoneName;
  readonly corners: readonly Vector3[];
  /** Every point p within has normal·p < far for all of them. */
  readonly planes: readonly { readonly normal: Vector3; readonly far: number }[];
}

/** Corners nearer to each other than this many metres are the same. */
const SAME = 0.0002;

/** The stones of a body at rest, taken apart: what hangs together in the net of triangles is one. */
export function stonesOf(body: Object3D): readonly Stone[] {
  const { geometry, skeleton } = skinIn(body);
  const position = geometry.getAttribute('position');
  const bones = geometry.getAttribute('skinIndex');
  const { index } = geometry;
  if (!index) throw new Error('The sentinel has an index');
  body.updateMatrixWorld(true);

  /** For each corner another one of the same stone, until one that stands for all. */
  const others = Array.from({ length: position.count }, (_, i) => i);
  const first = (i: number): number => {
    let at = i;
    while (others[at] !== at) at = others[at] ?? at;
    return at;
  };
  const known = new Map<string, number>();
  for (let i = 0; i < position.count; i++) {
    const place = [position.getX(i), position.getY(i), position.getZ(i)];
    const key = [bones.getX(i), ...place.map((value) => Math.round(value / SAME))].join();
    const same = known.get(key);
    if (same === undefined) known.set(key, i);
    else others[i] = same;
  }
  for (let i = 0; i < index.count; i += 3) {
    for (const k of [1, 2]) others[first(index.getX(i + k))] = first(index.getX(i));
  }
  const groups = new Map<number, number[]>();
  for (const i of known.values()) groups.set(first(i), [...(groups.get(first(i)) ?? []), i]);

  return [...groups.values()].flatMap((corners) => {
    const bone = skeleton.bones[bones.getX(corners[0] ?? 0)];
    if (!bone) throw new Error('A stone without a bone');
    const joint = body.worldToLocal(bone.getWorldPosition(new Vector3()));
    const places = corners.map((i) => new Vector3().fromBufferAttribute(position, i).sub(joint));
    // The plates of the eyes are flat.
    if (places.length < 4) return [];
    const planes = new ConvexHull()
      .setFromPoints(places)
      .faces.map(({ normal, constant }) => ({ normal: normal.clone(), far: constant }));
    return [{ bone: bone.name as BoneName, corners: places, planes }];
  });
}
