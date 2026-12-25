import { Color, Mesh, MeshStandardMaterial, type Object3D, type Texture } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { bodyMaterial } from '../../heroes/material.ts';
import type { SharedUniforms } from '../../material.ts';
import { Guardian } from './guardian.ts';

/** `folder` is the address of the characters' files, ending in a slash. */
export async function loadGuardian(folder: string, shared: SharedUniforms): Promise<Guardian> {
  const { scene } = await new GLTFLoader().loadAsync(`${folder}guardian.glb`);
  return guardianFrom(scene, shared);
}

/** Guardians from one body in its resting pose. The body itself is only copied. */
export function guardianFrom(body: Object3D, shared: SharedUniforms): Guardian {
  const make = (): Guardian => {
    const own = clone(body);
    // Only its eyes glow, in a colour of their own instead of that of the chosen spell.
    const eyes = new Color(0);
    const textures = dress(own, { ...shared, spellColour: { value: eyes } });
    return new Guardian(own, eyes, textures, make);
  };
  return make();
}

function dress(body: Object3D, shared: SharedUniforms): readonly Texture[] {
  const textures = new Set<Texture>();
  body.traverse((item) => {
    if (!(item instanceof Mesh)) return;
    const from: unknown = item.material;
    if (!(from instanceof MeshStandardMaterial)) throw new Error('The guardian has one material');
    for (const texture of [from.map, from.normalMap]) if (texture) textures.add(texture);
    item.material = bodyMaterial(shared, from);
    item.castShadow = true;
    item.receiveShadow = true;
    // Its bounds are those of the resting pose, and the hands go far out of them.
    item.frustumCulled = false;
  });
  return [...textures];
}
