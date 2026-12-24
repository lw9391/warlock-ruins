import { readFile } from 'node:fs/promises';
import { NodeIO } from '@gltf-transform/core';
import { Ray, SkinnedMesh, Vector3, type Group, type Object3D } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

/** A body as the game loads it, but without its pictures, which Node cannot open. */
export async function realBody(name: string): Promise<Group> {
  const io = new NodeIO();
  const file = await io.readBinary(await readFile(`public/assets/characters/heroes/${name}.glb`));
  for (const item of [...file.getRoot().listTextures(), ...file.getRoot().listMaterials()]) {
    item.dispose();
  }
  const bytes = new Uint8Array(await io.writeBinary(file));
  return (await new GLTFLoader().parseAsync(bytes.buffer, '')).scene;
}

/** Metres that a leg has to come out before it counts: less than this is only the cloth's edge. */
const SEEN = 0.004;
const LEG = /^(calf|foot|ball)_/;
const ROBE = /^robe_/;

/** The real skirt and the real legs of a body, to see what comes through. */
export class RealCloth {
  readonly #mesh: SkinnedMesh;
  readonly #hips: Object3D;
  readonly #legs: readonly number[];
  readonly #cloth: readonly (readonly [number, number, number])[];

  constructor(body: Object3D) {
    let mesh: SkinnedMesh | undefined;
    body.traverse((item) => {
      if (item instanceof SkinnedMesh) mesh = item as SkinnedMesh;
    });
    const hips = body.getObjectByName('pelvis');
    if (!mesh || !hips) throw new Error('No body');
    this.#mesh = mesh;
    this.#hips = hips;
    const { geometry, skeleton } = mesh;
    const names = skeleton.bones.map((bone) => bone.name);
    const [skinIndex, skinWeight] = ['skinIndex', 'skinWeight'].map((name) =>
      geometry.getAttribute(name),
    );
    if (!skinIndex || !skinWeight) throw new Error('No skin');
    /** How much of a corner follows the bones with such names. */
    const share = (index: number, bones: RegExp): number =>
      [0, 1, 2, 3].reduce((sum, k) => {
        const follows = bones.test(names[skinIndex.getComponent(index, k)] ?? '');
        return sum + (follows ? skinWeight.getComponent(index, k) : 0);
      }, 0);
    const corners = Array.from({ length: geometry.getAttribute('position').count }, (_, i) => i);
    this.#legs = corners.filter((i) => share(i, LEG) > 0.9);
    const order = Array.from(geometry.index?.array ?? []);
    const cloth: (readonly [number, number, number])[] = [];
    for (let i = 0; i + 2 < order.length; i += 3) {
      const [a = 0, b = 0, c = 0] = order.slice(i, i + 3);
      if ([a, b, c].every((corner) => share(corner, ROBE) > 0.3)) cloth.push([a, b, c]);
    }
    this.#cloth = cloth;
  }

  /** The places on the legs that are outside of the skirt, though it reaches as low as they are. */
  outside(): Vector3[] {
    const { geometry, matrixWorld } = this.#mesh;
    const position = geometry.getAttribute('position');
    const places = new Map<number, Vector3>();
    const placeOf = (index: number): Vector3 => {
      let place = places.get(index);
      if (!place) {
        place = new Vector3().fromBufferAttribute(position, index);
        this.#mesh.applyBoneTransform(index, place);
        places.set(index, place.applyMatrix4(matrixWorld));
      }
      return place;
    };
    this.#mesh.skeleton.update();
    const hips = this.#hips.getWorldPosition(new Vector3());
    const cloth = this.#cloth.map((corners) => {
      const points = corners.map(placeOf);
      const heights = points.map(({ y }) => y);
      return { points, low: Math.min(...heights), high: Math.max(...heights) };
    });
    const found: Vector3[] = [];
    for (const index of this.#legs) {
      const point = placeOf(index);
      const middle = new Vector3(hips.x, point.y, hips.z);
      const away = point.distanceTo(middle);
      const ray = new Ray(middle, point.clone().sub(middle).normalize());
      const through = cloth.some(({ points: [a, b, c], low, high }) => {
        if (point.y < low || point.y > high || !a || !b || !c) return false;
        const at = ray.intersectTriangle(a, b, c, false, new Vector3());
        return at !== null && at.distanceTo(middle) < away - SEEN;
      });
      if (through) found.push(point);
    }
    return found;
  }
}
