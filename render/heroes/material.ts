import {
  DataTexture,
  RGBAFormat,
  type Material,
  type MeshLambertMaterial,
  type MeshStandardMaterial,
} from 'three';
import { worldMaterial, type SharedUniforms } from '../material.ts';

/** The world's grain, but without any: a body has its own picture. This grey changes nothing. */
function noGrain(): DataTexture {
  const grey = new DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1, RGBAFormat);
  grey.needsUpdate = true;
  return grey;
}

/**
 * A body with its own colours and folds. All else is the character's material of the world, so sun
 * through leaves, fog, shadows and the light rim are the same as on everything around it.
 */
export function bodyMaterial(shared: SharedUniforms, from: MeshStandardMaterial): Material {
  const material: MeshLambertMaterial = worldMaterial({
    shared,
    grain: noGrain(),
    character: true,
  });
  material.vertexColors = false;
  material.side = from.side;
  material.map = from.map;
  material.normalMap = from.normalMap;
  material.normalScale.copy(from.normalScale);
  return material;
}

/** For the staff: colours and glow from the vertices, and no grain that would slide along it. */
export function staffMaterial(shared: SharedUniforms): Material {
  return worldMaterial({ shared, grain: noGrain(), character: true });
}
