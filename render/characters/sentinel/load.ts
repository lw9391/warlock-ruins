import { Color, Mesh, MeshStandardMaterial, type Object3D, type Texture } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import type { SharedUniforms } from '../../material.ts';
import { sentinelMaterial, type Light } from './material.ts';
import { Sentinel } from './sentinel.ts';

/** `folder` is the address of the characters' files, ending in a slash. */
export async function loadSentinel(folder: string, shared: SharedUniforms): Promise<Sentinel> {
  const { scene } = await new GLTFLoader().loadAsync(`${folder}sentinel.glb`);
  return sentinelFrom(scene, shared);
}

/** Sentinels from one body in its resting pose. The body itself is only copied. */
export function sentinelFrom(body: Object3D, shared: SharedUniforms): Sentinel {
  const make = (): Sentinel => {
    const own = clone(body);
    // Each has its own light: one can be awake while another one sleeps.
    const light: Light = { eyes: new Color(0), core: new Color(0), reach: { value: 0 } };
    return new Sentinel(own, light, dress(own, shared, light), make);
  };
  return make();
}

/** Gives a body the material of the game, and returns its pictures. */
function dress(body: Object3D, shared: SharedUniforms, light: Light): readonly Texture[] {
  const textures = new Set<Texture>();
  body.traverse((item) => {
    if (!(item instanceof Mesh)) return;
    const from: unknown = item.material;
    if (!(from instanceof MeshStandardMaterial)) throw new Error('The sentinel has one material');
    for (const texture of [from.map, from.normalMap]) if (texture) textures.add(texture);
    item.material = sentinelMaterial(shared, from, light);
    item.castShadow = true;
    item.receiveShadow = true;
    // Its bounds are those of the resting pose, and a slam goes far out of them.
    item.frustumCulled = false;
  });
  return [...textures];
}
