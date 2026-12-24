import { readFile } from 'node:fs/promises';
import { Bone, Group, Matrix4, Quaternion, Vector3 } from 'three';

interface SkeletonBone {
  readonly name: string;
  readonly parent: string | null;
  readonly head: readonly [number, number, number];
  readonly tail: readonly [number, number, number];
  readonly roll: number;
}

export const SKELETON = JSON.parse(
  await readFile('tools/assets/heroes/skeleton.json', 'utf8'),
) as readonly SkeletonBone[];

/** From Blender's directions, Z up, to those of the game, Y up. */
const TURN = new Matrix4().makeRotationX(-Math.PI / 2);

/** The shared skeleton in its resting pose, without any mesh: as much body as movement needs. */
export function tinyBody(): Group {
  const body = new Group();
  const places = new Map<string, Matrix4>();
  const bones = new Map<string, Bone>();
  for (const { name, parent, head, tail, roll } of SKELETON) {
    // Blender turns a bone from +Y the short way to its direction, and then rolls it around that.
    const along = new Vector3(...tail).sub(new Vector3(...head)).normalize();
    const turn = new Quaternion()
      .setFromAxisAngle(along, roll)
      .multiply(new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), along));
    const place = new Matrix4().compose(new Vector3(...head), turn, new Vector3(1, 1, 1));
    place.premultiply(TURN);
    const above = parent === null ? new Matrix4() : places.get(parent);
    if (!above) throw new Error(`${name} comes before ${String(parent)}`);
    const bone = new Bone();
    bone.name = name;
    above.clone().invert().multiply(place).decompose(bone.position, bone.quaternion, bone.scale);
    places.set(name, place);
    bones.set(name, bone);
    ((parent === null ? undefined : bones.get(parent)) ?? body).add(bone);
  }
  body.updateMatrixWorld(true);
  return body;
}
