import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { describe, expect, it } from 'vitest';

/** The limits of tools/assets/heroes/README.md. */
const FOLDER = 'public/assets/characters/heroes';
const LIMIT = { triangles: 12_000, texture: 1024, megabytes: 3 };

interface Bone {
  readonly name: string;
  readonly parent: string | null;
  readonly head: readonly [number, number, number];
}

const skeleton = JSON.parse(
  await readFile('tools/assets/heroes/skeleton.json', 'utf8'),
) as readonly Bone[];
const files = await readdir(FOLDER).catch(() => []);
const bodies = files.filter((file) => file.endsWith('.glb') && file !== 'motion.glb');

describe('the shared skeleton', () => {
  it('names every bone once, after its parent', () => {
    const seen = new Set<string>();
    for (const { name, parent } of skeleton) {
      expect(seen.has(name), name).toBe(false);
      if (parent !== null) expect(seen.has(parent), `${name} after ${parent}`).toBe(true);
      seen.add(name);
    }
  });
});

describe.each(bodies)('the body %s', (file) => {
  const read = async () => {
    const bytes = await readFile(path.join(FOLDER, file));
    return { bytes, root: (await new NodeIO().readBinary(bytes)).getRoot() };
  };

  it('has the shared skeleton in its resting pose', async () => {
    const { root } = await read();
    const [skin, ...others] = root.listSkins();
    if (!skin) throw new Error('No skin');
    expect(others).toEqual([]);
    const joints = new Map(skin.listJoints().map((joint) => [joint.getName(), joint]));
    expect([...joints.keys()].sort()).toEqual(skeleton.map(({ name }) => name).sort());
    for (const { name, head } of skeleton) {
      const [x, y, z] = joints.get(name)?.getWorldTranslation() ?? [];
      // Blender's up is Z, the file's is Y.
      expect(x, name).toBeCloseTo(head[0], 2);
      expect(y, name).toBeCloseTo(head[2], 2);
      expect(z, name).toBeCloseTo(-head[1], 2);
    }
  });

  it('is one mesh with one material, within the limits', async () => {
    const { bytes, root } = await read();
    const shapes = root.listMeshes().flatMap((mesh) => mesh.listPrimitives());
    expect(shapes).toHaveLength(1);
    expect(root.listMaterials()).toHaveLength(1);
    expect((shapes[0]?.getIndices()?.getCount() ?? Infinity) / 3).toBeLessThanOrEqual(
      LIMIT.triangles,
    );
    expect(root.listAnimations()).toEqual([]);
    expect(root.listTextures().length).toBeLessThanOrEqual(2);
    for (const texture of root.listTextures()) {
      expect(Math.max(...(texture.getSize() ?? [Infinity]))).toBeLessThanOrEqual(LIMIT.texture);
    }
    expect(bytes.length / 2 ** 20).toBeLessThanOrEqual(LIMIT.megabytes);
  });
});
