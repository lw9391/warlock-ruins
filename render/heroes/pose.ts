import { Quaternion, Vector3, type AnimationClip, type Object3D } from 'three';

/** The turn of every bone that clips move, and the place of the hips. All as in the bones. */
export interface Pose {
  /** Four numbers for each bone. */
  readonly turns: Float32Array;
  readonly hips: Float32Array;
}

/** The bones that clips move. The skirts of the robe are left to `Robe`. */
export class Rig {
  readonly bones: readonly Object3D[];
  readonly names: readonly string[];
  /** Which bones lie above the waist, and which below. */
  readonly above: ReadonlySet<number>;
  readonly below: ReadonlySet<number>;
  readonly rest: Pose;
  /** Which way is up for the hips, whose place and turn are those in the bone above them. */
  readonly up = new Vector3(0, 1, 0);
  readonly #hips: Object3D;

  /** `names` lists the bones, parents before children. */
  constructor(body: Object3D, names: readonly string[]) {
    this.names = names;
    this.bones = names.map((name) => boneOf(body, name));
    const waist = boneOf(body, 'spine_01');
    const all = this.bones.map((_, i) => i);
    this.above = new Set(all.filter((i) => isInside(this.bones[i], waist)));
    this.below = new Set(all.filter((i) => !this.above.has(i)));
    this.#hips = boneOf(body, 'pelvis');
    const above = new Quaternion();
    for (let item = this.#hips.parent; item && item !== body; item = item.parent) {
      above.premultiply(item.quaternion);
    }
    this.up.applyQuaternion(above.invert());
    this.rest = this.empty();
    this.bones.forEach((bone, i) => bone.quaternion.toArray(this.rest.turns, i * 4));
    this.#hips.position.toArray(this.rest.hips);
  }

  empty(): Pose {
    return { turns: new Float32Array(this.names.length * 4), hips: new Float32Array(3) };
  }

  indexOf(name: string): number {
    const index = this.names.indexOf(name);
    if (index < 0) throw new Error(`No clip moves the bone "${name}"`);
    return index;
  }

  apply(pose: Pose): void {
    this.bones.forEach((bone, i) => bone.quaternion.fromArray(pose.turns, i * 4).normalize());
    this.#hips.position.fromArray(pose.hips);
  }
}

function isInside(bone: Object3D | undefined, top: Object3D): boolean {
  for (let item = bone ?? null; item; item = item.parent) if (item === top) return true;
  return false;
}

export function boneOf(body: Object3D, name: string): Object3D {
  const bone = body.getObjectByName(name);
  if (!bone) throw new Error(`The body has no bone "${name}"`);
  return bone;
}

interface Track {
  evaluate(seconds: number): ArrayLike<number>;
}

/** A clip that is read at any moment, in any order, so that several can be mixed freely. */
export class Movement {
  readonly name: string;
  readonly seconds: number;
  readonly #turns: readonly (Track | undefined)[];
  readonly #hips: Track | undefined;
  readonly #rest: Pose;

  constructor(clip: AnimationClip, rig: Rig) {
    this.name = clip.name;
    this.seconds = clip.duration;
    this.#rest = rig.rest;
    const tracks = new Map(clip.tracks.map((track) => [track.name, track]));
    const read = (name: string, size: number): Track | undefined => {
      const track = tracks.get(name);
      // Three puts this method on every track, but its types leave it out.
      const maker = track as unknown as
        { createInterpolant(result: Float32Array): Track } | undefined;
      return maker?.createInterpolant(new Float32Array(size));
    };
    this.#turns = rig.names.map((name) => read(`${name}.quaternion`, 4));
    this.#hips = read('pelvis.position', 3);
  }

  sample(seconds: number, into: Pose): void {
    this.#turns.forEach((track, i) => {
      if (track) into.turns.set(track.evaluate(seconds), i * 4);
      else into.turns.set(this.#rest.turns.subarray(i * 4, i * 4 + 4), i * 4);
    });
    into.hips.set(this.#hips?.evaluate(seconds) ?? this.#rest.hips);
  }
}

const [a, b] = [new Quaternion(), new Quaternion()];

/** Moves `into` towards `to` by `amount`, from 0 to 1: all bones, or those of `only`. */
export function mix(into: Pose, to: Pose, amount: number, only?: ReadonlySet<number>): void {
  if (amount <= 0) return;
  for (let i = 0; i < into.turns.length / 4; i++) {
    if (only && !only.has(i)) continue;
    a.fromArray(into.turns, i * 4).slerp(b.fromArray(to.turns, i * 4), amount);
    a.toArray(into.turns, i * 4);
  }
}

/** As `mix`, for the place of the hips. */
export function mixHips(into: Pose, to: Pose, amount: number): void {
  for (let i = 0; i < 3; i++) {
    const from = into.hips[i] ?? 0;
    into.hips[i] = from + ((to.hips[i] ?? 0) - from) * amount;
  }
}

/** The bones that the clips move, parents first, from the skeleton that came with them. */
export function movedBones(skeleton: Object3D): readonly string[] {
  const names: string[] = [];
  boneOf(skeleton, 'pelvis').traverse((bone) => {
    if (!bone.name.startsWith('robe_')) names.push(bone.name);
  });
  return names;
}

/** Where a bone is, seen from `space`. Its matrices must be up to date. */
export function placeIn(space: Object3D, bone: Object3D, target: Vector3): Vector3 {
  return space.worldToLocal(target.setFromMatrixPosition(bone.matrixWorld));
}
