import { readFile } from 'node:fs/promises';
import { NodeIO } from '@gltf-transform/core';
import { SkinnedMesh, Vector3, type Group, type Object3D } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { WraithState } from '../render/characters/wraith/state.ts';
import type { Wraith } from '../render/characters/wraith/wraith.ts';
import { WraithPlay, type WraithScene } from '../tools/wraith-strips/scenes.ts';

export const WRAITH = 'public/assets/characters/wraith.glb';

/** The wraith as the game loads it, but without its pictures, which Node cannot open. */
export async function realWraith(): Promise<Group> {
  const io = new NodeIO();
  const file = await io.readBinary(await readFile(WRAITH));
  for (const picture of file.getRoot().listTextures()) picture.dispose();
  const bytes = new Uint8Array(await io.writeBinary(file));
  return (await new GLTFLoader().parseAsync(bytes.buffer, '')).scene;
}

/** Both meshes: the body, and the haze that is there while it cannot be seen. */
export function meshesOf(wraith: Wraith): {
  readonly skin: SkinnedMesh;
  readonly haze: SkinnedMesh;
} {
  const found: SkinnedMesh[] = [];
  wraith.root.traverse((item) => {
    if (item instanceof SkinnedMesh) found.push(item as SkinnedMesh);
  });
  const haze = found.find(({ name }) => name === 'haze');
  const skin = found.find((mesh) => mesh !== haze);
  if (!skin || !haze) throw new Error('No skin');
  return { skin, haze };
}

/** Looking a bone up by its name goes through all of them, and tests ask for each in every picture. */
const known = new WeakMap<Wraith, Map<string, Object3D>>();

export function boneOf(wraith: Wraith, name: string): Object3D {
  const bones = known.get(wraith) ?? new Map<string, Object3D>();
  known.set(wraith, bones);
  const bone = bones.get(name) ?? wraith.root.getObjectByName(name);
  if (!bone) throw new Error(`No ${name}`);
  bones.set(name, bone);
  return bone;
}

/** Where a bone is, seen from the root but with the directions of the world. */
export function placeOf(wraith: Wraith, name: string): Vector3 {
  return new Vector3()
    .setFromMatrixPosition(boneOf(wraith, name).matrixWorld)
    .sub(wraith.root.position);
}

/** Plays a scene over the ground as the rules would, and calls `see` after each picture. */
export function play(
  wraith: Wraith,
  scene: Omit<WraithScene, 'name' | 'every'>,
  rate: number,
  see: (state: WraithState, before: WraithState, time: number) => void,
): void {
  const story = new WraithPlay({ name: '', every: 1, ...scene });
  const show = (seconds: number): void => {
    story.carry(wraith.root.position, seconds);
    wraith.update(seconds, story.shown);
    wraith.root.updateMatrixWorld(true);
  };
  show(0);
  // Asked anew each time: the story ends while it advances.
  const goesOn = (): boolean => {
    story.advance(1 / rate);
    return !story.over;
  };
  let before = story.shown;
  while (goesOn()) {
    show(1 / rate);
    see(story.shown, before, story.time);
    before = story.shown;
  }
}
