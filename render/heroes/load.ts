import { Mesh, MeshStandardMaterial, type Object3D, type Texture } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { SharedUniforms } from '../material.ts';
import { Hero } from './hero.ts';
import { bodyMaterial, staffMaterial } from './material.ts';

/** The three bodies on the shared skeleton. `makehuman` is the game's; the others stay to try things on. */
export type HeroName = 'own' | 'makehuman' | 'quaternius';

/** `folder` is the address of the heroes' files, ending in a slash. */
export async function loadHero(
  folder: string,
  name: HeroName,
  shared: SharedUniforms,
): Promise<Hero> {
  const loader = new GLTFLoader();
  const [body, motion] = await Promise.all([
    loader.loadAsync(`${folder}${name}.glb`),
    loader.loadAsync(`${folder}motion.glb`),
  ]);
  const textures = dress(body.scene, shared);
  return new Hero(body.scene, motion.scene, motion.animations, staffMaterial(shared), textures);
}

/** Gives a loaded body the material of the game. Returns the pictures it uses. */
function dress(body: Object3D, shared: SharedUniforms): readonly Texture[] {
  const textures = new Set<Texture>();
  body.traverse((item) => {
    if (!(item instanceof Mesh)) return;
    const from: unknown = item.material;
    if (!(from instanceof MeshStandardMaterial)) throw new Error('A body has one plain material');
    for (const texture of [from.map, from.normalMap]) if (texture) textures.add(texture);
    item.material = bodyMaterial(shared, from);
    item.castShadow = true;
    item.receiveShadow = true;
    // Its bounds are those of the resting pose, and the player is always in view.
    item.frustumCulled = false;
  });
  return [...textures];
}
