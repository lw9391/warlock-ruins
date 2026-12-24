import { DataTexture, RGBAFormat, type Material, type MeshStandardMaterial } from 'three';
import { WorldMaterial, type SharedUniforms } from '../material.ts';
import { CURRENT_SETTINGS } from '../settings.ts';

/**
 * The world's material for characters, without the grain: a body has its own picture. The speed test
 * does not change these settings, since one character covers little of the screen.
 */
function characterMaterial(shared: SharedUniforms): WorldMaterial {
  const unused = new DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1, RGBAFormat);
  unused.needsUpdate = true;
  const settings = { ...CURRENT_SETTINGS, grain: false };
  return new WorldMaterial({ shared, settings, grain: unused, character: true });
}

/**
 * A body with its own colours and folds. All else is the character's material of the world, so sun
 * through leaves, fog, shadows and the light rim are the same as on everything around it.
 */
export function bodyMaterial(shared: SharedUniforms, from: MeshStandardMaterial): Material {
  const material = characterMaterial(shared);
  material.vertexColors = false;
  material.side = from.side;
  material.map = from.map;
  material.normalMap = from.normalMap;
  material.normalScale.copy(from.normalScale);
  return material;
}

/** For the staff: colours and glow from the vertices, and no grain that would slide along it. */
export function staffMaterial(shared: SharedUniforms): Material {
  return characterMaterial(shared);
}
