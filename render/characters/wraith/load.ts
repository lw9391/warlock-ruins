import { Color, MeshStandardMaterial, SkinnedMesh, type Object3D, type Texture } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import type { SharedUniforms } from '../../material.ts';
import { clothMaterial, hazeMaterial, newVeil, shadowMaterial, type Veil } from './look.ts';
import { Wraith } from './wraith.ts';

/** `folder` is the address of the characters' files, ending in a slash. */
export async function loadWraith(folder: string, shared: SharedUniforms): Promise<Wraith> {
  const { scene } = await new GLTFLoader().loadAsync(`${folder}wraith.glb`);
  return wraithFrom(scene, shared);
}

/** Wraiths from one body in its resting pose. The body itself is only copied. */
export function wraithFrom(body: Object3D, shared: SharedUniforms): Wraith {
  const make = (): Wraith => {
    const own = clone(body);
    const [eyes, veil] = [new Color(0), newVeil()];
    const { haze, textures } = dress(own, { ...shared, spellColour: { value: eyes } }, veil);
    return new Wraith(own, haze, { eyes, veil }, textures, make);
  };
  return make();
}

/**
 * Gives a body its materials. The haze is the same mesh once more, on the same bones; it is only
 * drawn while the body cannot be seen whole.
 */
function dress(
  body: Object3D,
  shared: SharedUniforms,
  veil: Veil,
): { readonly haze: SkinnedMesh; readonly textures: readonly Texture[] } {
  const skins: SkinnedMesh[] = [];
  body.traverse((item) => {
    if (item instanceof SkinnedMesh) skins.push(item as SkinnedMesh);
  });
  const [skin] = skins;
  const from: unknown = skin?.material;
  if (!skin || !(from instanceof MeshStandardMaterial)) {
    throw new Error('The wraith has one skin with one material');
  }
  skin.material = clothMaterial(shared, from, veil);
  skin.customDepthMaterial = shadowMaterial(veil);
  skin.castShadow = true;
  skin.receiveShadow = true;
  // Its bounds are those of the resting pose, and the cloth flies out of them.
  skin.frustumCulled = false;
  const haze = new SkinnedMesh(skin.geometry, hazeMaterial(veil));
  haze.name = 'haze';
  haze.bind(skin.skeleton, skin.bindMatrix);
  haze.frustumCulled = false;
  skin.parent?.add(haze);
  return {
    haze,
    textures: [from.map, from.normalMap].filter((texture) => texture !== null),
  };
}
