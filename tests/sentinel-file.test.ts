import { readFile, stat } from 'node:fs/promises';
import { NodeIO } from '@gltf-transform/core';
import { describe, expect, it } from 'vitest';
import { BONE_NAMES } from '../render/characters/sentinel/rig.ts';
import { SENTINEL } from './real-sentinel.ts';

const LIMITS = { triangles: 8000, bytes: 3 * 1024 * 1024, picture: 1024, pictures: 2 };

const file = await new NodeIO().readBinary(await readFile(SENTINEL));
const root = file.getRoot();
const parts = root.listMeshes().flatMap((mesh) => mesh.listPrimitives());
const [part] = parts;

/** One corner of the mesh after the other. */
function cornersOf(name: string): number[][] {
  const values = part?.getAttribute(name);
  if (!values) throw new Error(`No ${name}`);
  return Array.from({ length: values.getCount() }, (_, i) => values.getElement(i, []));
}
const bones = root.listSkins().flatMap((skin) => skin.listJoints());
const placeOf = (name: string): readonly number[] =>
  bones.find((bone) => bone.getName() === name)?.getWorldTranslation() ?? [];

describe('sentinel.glb', () => {
  it('is one mesh with one material, small enough for a slow laptop', async () => {
    expect(parts).toHaveLength(1);
    expect(root.listMaterials()).toHaveLength(1);
    expect(root.listSkins()).toHaveLength(1);
    expect((part?.getIndices()?.getCount() ?? Infinity) / 3).toBeLessThanOrEqual(LIMITS.triangles);
    expect((await stat(SENTINEL)).size).toBeLessThanOrEqual(LIMITS.bytes);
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

  it('has every bone that the code moves, none turned at rest, and no clips', () => {
    expect(bones.map((bone) => bone.getName()).sort()).toEqual([...BONE_NAMES].sort());
    for (const bone of bones) {
      const [x, y, z] = bone.getRotation();
      expect(Math.hypot(x, y, z), bone.getName()).toBeLessThan(1e-4);
    }
    expect(root.listAnimations()).toHaveLength(0);
  });

  it('is as tall as planned, stands on the ground and faces +Z', () => {
    const places = cornersOf('POSITION');
    const heights = places.map(([, y = 0]) => y);
    expect(Math.abs(Math.min(...heights))).toBeLessThan(0.005);
    expect(Math.max(...heights)).toBeGreaterThan(2.3);
    expect(Math.max(...heights)).toBeLessThan(2.55);
    // The mask and the shield are ahead, the core is on its back; the shield is on its left.
    expect(placeOf('head')[2]).toBeGreaterThan(0.2);
    expect(placeOf('shield')[2]).toBeGreaterThan(0.3);
    expect(placeOf('core')[2]).toBeLessThan(0);
    expect(placeOf('shield')[0]).toBeGreaterThan(0);
    expect(placeOf('fist')[0]).toBeLessThan(0);
  });

  it('is made of stones: every corner follows exactly one bone', () => {
    for (const weights of cornersOf('WEIGHTS_0')) {
      expect(Math.max(...weights)).toBeCloseTo(1, 3);
      expect(weights.reduce((sum, weight) => sum + weight, 0)).toBeCloseTo(1, 3);
    }
  });

  it('says what glows: two eyes in front, the core behind, and seams that lead away from it', () => {
    const places = cornersOf('POSITION');
    const glow = cornersOf('_GLOW').map(([value = 0]) => value);
    const from = (low: number, high: number): number[][] =>
      places.filter((_, i) => (glow[i] ?? 0) > low && (glow[i] ?? 0) < high);
    const eyes = from(0.5, 1.5);
    const core = from(1.5, 2.5);
    expect(eyes.length).toBeGreaterThan(5);
    expect(eyes.length).toBeLessThan(40);
    for (const side of [-1, 1]) expect(eyes.some(([x = 0]) => x * side > 0.03)).toBe(true);
    for (const [x = 0, , z = 0] of eyes) {
      expect(Math.abs(x)).toBeLessThan(0.2);
      expect(z).toBeGreaterThan(0.4);
    }
    expect(core.length).toBeGreaterThan(20);
    for (const [x = 0, y = 0, z = 0] of core) {
      expect(Math.abs(x)).toBeLessThan(0.25);
      expect(y).toBeGreaterThan(1.4);
      expect(z).toBeLessThan(0.1);
    }
    expect(from(2.9, 10).length).toBeGreaterThan(places.length / 2);
  });
});
