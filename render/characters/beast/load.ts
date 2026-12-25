import { Color, Mesh, MeshStandardMaterial, type Object3D, type Texture } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { bodyMaterial } from '../../heroes/material.ts';
import type { SharedUniforms } from '../../material.ts';
import { Beast } from './beast.ts';

/** `folder` is the address of the characters' files, ending in a slash. */
export async function loadJaguar(folder: string, shared: SharedUniforms): Promise<Beast> {
  const { scene } = await new GLTFLoader().loadAsync(`${folder}jaguar.glb`);
  return beastFrom(scene, shared);
}

/** Animals from one body in its resting pose. The body itself is only copied. */
export function beastFrom(body: Object3D, shared: SharedUniforms): Beast {
  const make = (): Beast => {
    const own = clone(body);
    const eyes = new Color(0);
    const textures = dress(own, { ...shared, spellColour: { value: eyes } });
    return new Beast(own, eyes, textures, make);
  };
  return make();
}

/**
 * Gives a body the material of the game. What glows on a character does so in the colour of the
 * chosen spell; on this one only the eyes do, and each animal has a colour of its own for them.
 */
function dress(body: Object3D, shared: SharedUniforms): readonly Texture[] {
  const textures = new Set<Texture>();
  body.traverse((item) => {
    if (!(item instanceof Mesh)) return;
    const from: unknown = item.material;
    if (!(from instanceof MeshStandardMaterial)) throw new Error('The jaguar has one material');
    for (const texture of [from.map, from.normalMap]) if (texture) textures.add(texture);
    item.material = bodyMaterial(shared, from);
    item.castShadow = true;
    item.receiveShadow = true;
    // Its bounds are those of the resting pose, and a leap goes far out of them.
    item.frustumCulled = false;
  });
  return [...textures];
}
