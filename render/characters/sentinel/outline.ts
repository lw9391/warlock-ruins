import {
  Vector3,
  type BufferAttribute,
  type InterleavedBufferAttribute,
  type Quaternion,
  type SkinnedMesh,
} from 'three';
import { BONE_NAMES, type BoneName, type Rig } from './rig.ts';

/** How finely the directions are spread in which the outermost corners are looked for. */
const RINGS = 7;

export type Outlines = Readonly<Record<BoneName, readonly Vector3[]>>;

/**
 * The outermost corners of the stones of each bone, seen from its joint. With them it is cheap to
 * tell how far a turned stone reaches down, so that nothing goes through the floor.
 */
export function outlinesOf(skin: SkinnedMesh, rig: Rig): Outlines {
  const { geometry, skeleton } = skin;
  const position = geometry.getAttribute('position');
  const index: BufferAttribute | InterleavedBufferAttribute = geometry.getAttribute('skinIndex');
  const places = new Map<string, Vector3[]>();
  for (let i = 0; i < position.count; i++) {
    const name = skeleton.bones[index.getX(i)]?.name ?? '';
    const { rest } = rig.joint(name as BoneName);
    const place = new Vector3().fromBufferAttribute(position, i).sub(rest);
    places.set(name, [...(places.get(name) ?? []), place]);
  }
  const ways: Vector3[] = [];
  for (let up = 0; up <= RINGS; up++) {
    const around = up === 0 || up === RINGS ? 1 : RINGS * 2;
    for (let i = 0; i < around; i++) {
      const [high, turn] = [(up / RINGS) * Math.PI, (i / around) * 2 * Math.PI];
      ways.push(new Vector3().setFromSphericalCoords(1, high, turn));
    }
  }
  const outermost = (name: BoneName): readonly Vector3[] => {
    const all = places.get(name) ?? [];
    const found = new Set<Vector3>();
    for (const way of ways) {
      let [best, most]: [Vector3 | undefined, number] = [undefined, -Infinity];
      for (const place of all) {
        const far = place.dot(way);
        if (far > most) [best, most] = [place, far];
      }
      if (best) found.add(best);
    }
    return [...found];
  };
  return Object.fromEntries(BONE_NAMES.map((name) => [name, outermost(name)])) as Record<
    BoneName,
    readonly Vector3[]
  >;
}

/** Metres that a stone with this turn reaches below its joint; less than 0 if all of it is above. */
export function depthOf(corners: readonly Vector3[], { x, y, z, w }: Quaternion): number {
  // The second row of the turn as a matrix: the height of a corner.
  const [across, up, ahead] = [2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x)];
  let low = Infinity;
  for (const corner of corners) {
    low = Math.min(low, corner.x * across + corner.y * up + corner.z * ahead);
  }
  return -low;
}
