import { readFile, stat } from 'node:fs/promises';
import { NodeIO } from '@gltf-transform/core';
import { describe, expect, it } from 'vitest';
import { BONE_NAMES } from '../render/characters/wraith/rig.ts';
import { WRAITH } from './real-wraith.ts';

const LIMITS = { triangles: 6000, bytes: 3 * 1024 * 1024, picture: 1024, pictures: 2 };

const file = await new NodeIO().readBinary(await readFile(WRAITH));
const root = file.getRoot();
const parts = root.listMeshes().flatMap((mesh) => mesh.listPrimitives());
const [part] = parts;

/** One corner of the mesh after the other. */
function cornersOf(name: string): number[][] {
  const values = part?.getAttribute(name);
  if (!values) throw new Error(`No ${name}`);
  return Array.from({ length: values.getCount() }, (_, i) => values.getElement(i, []));
}

const placeOf = (name: string): readonly number[] => {
  const bone = root.listNodes().find((node) => node.getName() === name);
  if (!bone) throw new Error(`No ${name}`);
  return bone.getWorldTranslation();
};

describe('wraith.glb', () => {
  it('is one mesh with one material, small enough for several on a slow laptop', async () => {
    expect(parts).toHaveLength(1);
    expect(root.listMaterials()).toHaveLength(1);
    expect(root.listSkins()).toHaveLength(1);
    expect((part?.getIndices()?.getCount() ?? Infinity) / 3).toBeLessThanOrEqual(LIMITS.triangles);
    expect((await stat(WRAITH)).size).toBeLessThanOrEqual(LIMITS.bytes);
    expect(part?.listSemantics()).not.toContain('JOINTS_1');
  });

  it('has only a picture of colours and one of normals', () => {
    const [material] = root.listMaterials();
    expect(material?.getBaseColorTexture()).toBeTruthy();
    expect(material?.getNormalTexture()).toBeTruthy();
    expect(root.listTextures()).toHaveLength(LIMITS.pictures);
    for (const picture of root.listTextures()) {
      expect(Math.max(...(picture.getSize() ?? [Infinity]))).toBeLessThanOrEqual(LIMITS.picture);
    }
  });

  it('is torn cloth with nobody in it, so its inside can be seen', () => {
    expect(root.listMaterials()[0]?.getDoubleSided()).toBe(true);
  });

  it('has every bone that the code moves, none turned at rest, and no clips', () => {
    const bones = root.listSkins().flatMap((skin) => skin.listJoints());
    expect(bones.map((bone) => bone.getName()).sort()).toEqual([...BONE_NAMES].sort());
    for (const bone of bones) {
      const [x, y, z] = bone.getRotation();
      expect(Math.hypot(x, y, z), bone.getName()).toBeLessThan(1e-4);
    }
    expect(root.listAnimations()).toHaveLength(0);
  });

  it('is a little taller than a man, begins at the ground and faces +Z', () => {
    const heights = cornersOf('POSITION').map(([, y = 0]) => y);
    expect(Math.abs(Math.min(...heights))).toBeLessThan(0.03);
    expect(Math.max(...heights)).toBeGreaterThan(1.9);
    expect(Math.max(...heights)).toBeLessThan(2.3);
    expect(placeOf('mask')[2]).toBeGreaterThan(placeOf('cloth_0_1')[2] ?? Infinity);
    expect(placeOf('hand_l')[0]).toBeGreaterThan(0);
  });

  it('gives each corner a full share of its bones', () => {
    for (const weights of cornersOf('WEIGHTS_0')) {
      expect(weights.reduce((sum, weight) => sum + weight, 0)).toBeCloseTo(1, 2);
    }
  });

  it('glows only at the eyes', () => {
    const glow = cornersOf('_GLOW').map(([value = 0]) => value);
    const places = cornersOf('POSITION').filter((_, i) => (glow[i] ?? 0) > 0);
    expect(places.length).toBeGreaterThan(5);
    expect(places.length).toBeLessThan(glow.length / 50);
    const [, height = 0] = placeOf('mask');
    for (const side of [-1, 1]) {
      expect(places.some(([x = 0]) => x * side > 0.02)).toBe(true);
    }
    for (const [x = 0, y = 0] of places) {
      expect(Math.abs(x)).toBeLessThan(0.12);
      expect(Math.abs(y - height)).toBeLessThan(0.12);
    }
  });
});
