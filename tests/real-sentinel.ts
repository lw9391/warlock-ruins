import { readFile } from 'node:fs/promises';
import { NodeIO } from '@gltf-transform/core';
import { SkinnedMesh, Vector3, type Group } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { SentinelState } from '../render/characters/sentinel/posture.ts';
import type { Sentinel } from '../render/characters/sentinel/sentinel.ts';

export const SENTINEL = 'public/assets/characters/sentinel.glb';

/** The sentinel as the game loads it, but without its pictures, which Node cannot open. */
export async function realSentinel(): Promise<Group> {
  const io = new NodeIO();
  const file = await io.readBinary(await readFile(SENTINEL));
  for (const picture of file.getRoot().listTextures()) picture.dispose();
  const bytes = new Uint8Array(await io.writeBinary(file));
  return (await new GLTFLoader().parseAsync(bytes.buffer, '')).scene;
}

export function skinOf(sentinel: Sentinel): SkinnedMesh {
  let skin: SkinnedMesh | undefined;
  sentinel.root.traverse((item) => {
    if (item instanceof SkinnedMesh) skin = item as SkinnedMesh;
  });
  if (!skin) throw new Error('No skin');
  return skin;
}

/** Shows a state, and moves the root over the ground as the game does. */
export function show(sentinel: Sentinel, seconds: number, state: SentinelState): void {
  sentinel.root.position.x -= Math.sin(state.yaw) * state.speed * seconds;
  sentinel.root.position.z -= Math.cos(state.yaw) * state.speed * seconds;
  sentinel.update(seconds, state);
  sentinel.root.updateMatrixWorld(true);
}

/** Where a bone is, seen from the root. */
export function placeOf(sentinel: Sentinel, name: string): Vector3 {
  return sentinel.root.worldToLocal(inWorld(sentinel, name));
}

/** A point of a stone in the world; without one, its joint. */
export function inWorld(sentinel: Sentinel, name: string, point = new Vector3()): Vector3 {
  const bone = sentinel.root.getObjectByName(name);
  if (!bone) throw new Error(`No ${name}`);
  return bone.localToWorld(point.clone());
}

/** The lowest and the highest corner of the whole body in the world, of every `each`th corner. */
export function heights(sentinel: Sentinel, each = 5): readonly [low: number, high: number] {
  const skin = skinOf(sentinel);
  skin.skeleton.update();
  const corner = new Vector3();
  let [low, high] = [Infinity, -Infinity];
  for (let i = 0; i < skin.geometry.getAttribute('position').count; i += each) {
    const { y } = skin.getVertexPosition(i, corner).applyMatrix4(skin.matrixWorld);
    low = Math.min(low, y);
    high = Math.max(high, y);
  }
  return [low, high];
}
