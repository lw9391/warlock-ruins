import { readFile, stat } from 'node:fs/promises';
import { NodeIO } from '@gltf-transform/core';
import { describe, expect, it } from 'vitest';
import { BONE_NAMES } from '../render/characters/beast/rig.ts';
import { JAGUAR } from './real-beast.ts';

const LIMITS = { triangles: 8000, bytes: 3 * 1024 * 1024, picture: 1024, pictures: 2 };

const file = await new NodeIO().readBinary(await readFile(JAGUAR));
const root = file.getRoot();
const parts = root.listMeshes().flatMap((mesh) => mesh.listPrimitives());
const [part] = parts;

/** One corner of the mesh after the other. */
function cornersOf(name: string): number[][] {
  const values = part?.getAttribute(name);
  if (!values) throw new Error(`No ${name}`);
  return Array.from({ length: values.getCount() }, (_, i) => values.getElement(i, []));
}

describe('jaguar.glb', () => {
  it('is one mesh with one material, small enough for several animals on a slow laptop', async () => {
    expect(parts).toHaveLength(1);
    expect(root.listMaterials()).toHaveLength(1);
    expect(root.listSkins()).toHaveLength(1);
    expect((part?.getIndices()?.getCount() ?? Infinity) / 3).toBeLessThanOrEqual(LIMITS.triangles);
    expect((await stat(JAGUAR)).size).toBeLessThanOrEqual(LIMITS.bytes);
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
    const bones = root.listSkins().flatMap((skin) => skin.listJoints());
    expect(bones.map((bone) => bone.getName()).sort()).toEqual([...BONE_NAMES].sort());
    for (const bone of bones) {
      const [x, y, z] = bone.getRotation();
      expect(Math.hypot(x, y, z), bone.getName()).toBeLessThan(1e-4);
    }
    expect(root.listAnimations()).toHaveLength(0);
  });

  it('is as big as a jaguar, stands on the ground and faces +Z', () => {
    const places = cornersOf('POSITION');
    const range = (axis: number): readonly [number, number] => {
      const values = places.map((place) => place[axis] ?? 0);
      return [Math.min(...values), Math.max(...values)];
    };
    const [low] = range(1);
    expect(Math.abs(low)).toBeLessThan(0.005);
    const place = (name: string): readonly number[] =>
      root
        .listNodes()
        .find((node) => node.getName() === name)
        ?.getWorldTranslation() ?? [];
    const withers = places.filter(([x = 0, , z = 0]) => {
      return Math.abs(x) < 0.12 && Math.abs(z - (place('chest')[2] ?? 0)) < 0.15;
    });
    const height = Math.max(...withers.map(([, y = 0]) => y));
    expect(height).toBeGreaterThan(0.7);
    expect(height).toBeLessThan(0.82);
    const long = range(2)[1] - (place('tail_1')[2] ?? 0);
    expect(long).toBeGreaterThan(1.55);
    expect(long).toBeLessThan(1.85);
    expect(place('head')[2]).toBeGreaterThan(place('pelvis')[2] ?? Infinity);
    expect(place('thigh_l')[0]).toBeGreaterThan(0);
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
    for (const side of [-1, 1]) {
      expect(places.some(([x = 0]) => x * side > 0.02)).toBe(true);
    }
    for (const [x = 0, y = 0] of places) {
      expect(Math.abs(x)).toBeLessThan(0.12);
      expect(y).toBeGreaterThan(0.6);
    }
  });
});
