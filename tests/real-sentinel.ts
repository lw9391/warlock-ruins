import { Vector3, type SkinnedMesh } from 'three';
import type { SentinelState } from '../render/characters/sentinel/posture.ts';
import type { Sentinel } from '../render/characters/sentinel/sentinel.ts';
import { skinIn } from '../tools/assets/sentinel/file.ts';

export { realSentinel, SENTINEL } from '../tools/assets/sentinel/file.ts';

export const skinOf = (sentinel: Sentinel): SkinnedMesh => skinIn(sentinel.root);

/** Shows a state, and moves the root over the ground as the game does. */
export function show(sentinel: Sentinel, seconds: number, state: SentinelState): void {
  sentinel.root.position.x -= Math.sin(state.yaw) * state.speed * seconds;
  sentinel.root.position.z -= Math.cos(state.yaw) * state.speed * seconds;
  sentinel.update(seconds, state);
  sentinel.root.updateMatrixWorld(true);
}

/** Where a bone is, seen from the root. */
export function placeOf(sentinel: Sentinel, name: string): Vector3 {
  return sentinel.root.worldToLocal(inWorld(sentinel, name));
}

/** A point of a stone in the world; without one, its joint. */
export function inWorld(sentinel: Sentinel, name: string, point = new Vector3()): Vector3 {
  const bone = sentinel.root.getObjectByName(name);
  if (!bone) throw new Error(`No ${name}`);
  return bone.localToWorld(point.clone());
}

/** The lowest and the highest corner of the whole body in the world, of every `each`th corner. */
export function heights(sentinel: Sentinel, each = 5): readonly [low: number, high: number] {
  const skin = skinOf(sentinel);
  skin.skeleton.update();
  const corner = new Vector3();
  let [low, high] = [Infinity, -Infinity];
  for (let i = 0; i < skin.geometry.getAttribute('position').count; i += each) {
    const { y } = skin.getVertexPosition(i, corner).applyMatrix4(skin.matrixWorld);
    low = Math.min(low, y);
    high = Math.max(high, y);
  }
  return [low, high];
}
