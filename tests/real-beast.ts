import { readFile } from 'node:fs/promises';
import { NodeIO } from '@gltf-transform/core';
import { SkinnedMesh, Vector3, type Group } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { Beast } from '../render/characters/beast/beast.ts';
import type { BeastState } from '../render/characters/beast/posture.ts';
import { asideOf } from '../tools/beast-strips/scenes.ts';

export const JAGUAR = 'public/assets/characters/jaguar.glb';

/** The jaguar as the game loads it, but without its pictures, which Node cannot open. */
export async function realJaguar(): Promise<Group> {
  const io = new NodeIO();
  const file = await io.readBinary(await readFile(JAGUAR));
  for (const picture of file.getRoot().listTextures()) picture.dispose();
  const bytes = new Uint8Array(await io.writeBinary(file));
  return (await new GLTFLoader().parseAsync(bytes.buffer, '')).scene;
}

export function skinOf(beast: Beast): SkinnedMesh {
  let skin: SkinnedMesh | undefined;
  beast.root.traverse((item) => {
    if (item instanceof SkinnedMesh) skin = item as SkinnedMesh;
  });
  if (!skin) throw new Error('No skin');
  return skin;
}

/** Shows a state, and moves the root over the ground as the game does. */
export function show(beast: Beast, seconds: number, state: BeastState): void {
  beast.root.position.x -= Math.sin(state.yaw) * state.speed * seconds;
  beast.root.position.z -= Math.cos(state.yaw) * state.speed * seconds;
  const aside = asideOf(state, seconds);
  beast.root.position.x -= Math.cos(state.yaw) * aside;
  beast.root.position.z += Math.sin(state.yaw) * aside;
  beast.update(seconds, state);
  beast.root.updateMatrixWorld(true);
}

/** Where a bone is, seen from the root. */
export function placeOf(beast: Beast, name: string): Vector3 {
  const bone = beast.root.getObjectByName(name);
  if (!bone) throw new Error(`No ${name}`);
  return beast.root.worldToLocal(bone.getWorldPosition(new Vector3()));
}
