import { readFile, stat } from 'node:fs/promises';
import { NodeIO } from '@gltf-transform/core';
import { describe, expect, it } from 'vitest';
import { BONE_NAMES, FLAMES, STONES } from '../render/characters/guardian/rig.ts';
import { GUARDIAN } from './real-guardian.ts';

const LIMITS = { triangles: 12_000, bytes: 3 * 1024 * 1024, picture: 1024, pictures: 2 };

const file = await new NodeIO().readBinary(await readFile(GUARDIAN));
const root = file.getRoot();
const parts = root.listMeshes().flatMap((mesh) => mesh.listPrimitives());
const [part] = parts;
const bones = root.listSkins().flatMap((skin) => skin.listJoints());

/** One corner of the mesh after the other. */
function cornersOf(name: string): number[][] {
  const values = part?.getAttribute(name);
  if (!values) throw new Error(`No ${name}`);
  return Array.from({ length: values.getCount() }, (_, i) => values.getElement(i, []));
}
const places = cornersOf('POSITION');
/** The name of the one bone that a corner follows. */
const owners = cornersOf('JOINTS_0').map(([bone = 0]) => bones[bone]?.getName() ?? '');
function range(axis: number, chosen: (name: string) => boolean): readonly [number, number] {
  const values = places.filter((_, i) => chosen(owners[i] ?? '')).map((place) => place[axis] ?? 0);
  return [Math.min(...values), Math.max(...values)];
}
const ofHand = (side: string) => (name: string) =>
  STONES.some((stone) => name === `${stone}_${side}`);

describe('guardian.glb', () => {
  it('is one mesh with one material within the limits', async () => {
    expect(parts).toHaveLength(1);
    expect(root.listMaterials()).toHaveLength(1);
    expect(root.listSkins()).toHaveLength(1);
    expect((part?.getIndices()?.getCount() ?? Infinity) / 3).toBeLessThanOrEqual(LIMITS.triangles);
    expect((await stat(GUARDIAN)).size).toBeLessThanOrEqual(LIMITS.bytes);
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

  it('is of stone: every corner follows one bone, and every bone carries something', () => {
    for (const weights of cornersOf('WEIGHTS_0')) expect(Math.max(...weights)).toBeCloseTo(1, 3);
    expect(new Set(owners)).toEqual(new Set(BONE_NAMES));
  });

  it('is as big as it should be, stands on the floor and faces +Z', () => {
    const head = (name: string): boolean => !ofHand('l')(name) && !ofHand('r')(name);
    expect(Math.abs(range(1, () => true)[0])).toBeLessThan(0.02);
    const skull = range(1, (name) => name === 'head' || name === 'jaw' || name.startsWith('crest'));
    // Two and a half times as tall as the warlock, or it is lost at the far end of its room.
    expect(skull[1] - skull[0]).toBeGreaterThan(4.4);
    expect(skull[1] - skull[0]).toBeLessThan(5.1);
    expect(range(1, head)[1]).toBeLessThan(6);
    // The mask is in front.
    expect(range(2, (name) => name.startsWith('mask'))[1]).toBeGreaterThan(1.6);
    for (const side of ['l', 'r']) {
      const [from, to] = range(2, ofHand(side));
      expect(to - from).toBeGreaterThan(2);
      expect(to - from).toBeLessThan(2.5);
      const [low, high] = range(0, ofHand(side));
      expect(Math.sign(low)).toBe(side === 'l' ? 1 : -1);
      expect(Math.sign(high)).toBe(side === 'l' ? 1 : -1);
      // Every stone of a hand is where its hand is.
      expect(high - low).toBeLessThan(2.1);
    }
  });

  it('glows only at the eyes and where fire burns', () => {
    const glow = cornersOf('_GLOW').map(([value = 0]) => value);
    for (const value of glow) expect(value === 0 || value === 1 || value >= 2).toBe(true);
    const eyes = places.filter((_, i) => glow[i] === 1);
    expect(eyes.length).toBeGreaterThan(5);
    expect(eyes.length).toBeLessThan(glow.length / 50);
    for (const side of [-1, 1]) expect(eyes.some(([x = 0]) => x * side > 0.2)).toBe(true);
    for (const [x = 0, y = 0, z = 0] of eyes) {
      expect(Math.abs(x)).toBeLessThan(1.3);
      expect(y).toBeGreaterThan(2.5);
      expect(y).toBeLessThan(3.7);
      // In the depth of its sockets, behind the mask.
      expect(z).toBeLessThan(1.25);
    }
    // Flames stand in the two bowls, in front of the plinth and lower than the chin.
    places.forEach(([x = 0, y = 0, z = 0], i) => {
      const flame = FLAMES.includes(owners[i] ?? '');
      if (flame) expect(glow[i]).toBeGreaterThan(2);
      if ((glow[i] ?? 0) < 2) return;
      expect(Math.abs(Math.abs(x) - 1.47)).toBeLessThan(0.6);
      expect(Math.abs(z - 1.4)).toBeLessThan(0.6);
      expect(y).toBeGreaterThan(0.5);
      expect(y).toBeLessThan(2.1);
    });
  });

  it('has eyes that can be seen from the front', () => {
    const glow = cornersOf('_GLOW').map(([value = 0]) => value);
    const normals = cornersOf('NORMAL').filter((_, i) => glow[i] === 1);
    for (const [, , z = 0] of normals) expect(z).toBeGreaterThan(0.3);
  });
});
