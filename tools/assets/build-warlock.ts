/**
 * Makes public/assets/characters/warlock.glb from the mage of KayKit's Adventurers pack (CC0).
 *
 *   node tools/assets/build-warlock.ts <path to Mage.glb>
 *
 * The pack's texture is dropped: every vertex gets a colour from ART_DIRECTION instead. Its head,
 * hat and props are replaced by a hood and a staff built here. The result is one mesh and one
 * draw call, with only the clips the game uses.
 */
import {
  NodeIO,
  type Document,
  type Accessor,
  type Node,
  type TypedArray,
} from '@gltf-transform/core';
import { dedup, prune, resample } from '@gltf-transform/functions';
import {
  BufferGeometry,
  Color,
  CylinderGeometry,
  Float32BufferAttribute,
  IcosahedronGeometry,
  Matrix3,
  Matrix4,
  SphereGeometry,
  Vector3,
} from 'three';

const OUTPUT = 'public/assets/characters/warlock.glb';

/** Clip names in the pack, and what the game calls them. */
const CLIPS: ReadonlyMap<string, string> = new Map([
  ['Idle', 'idle'],
  ['Running_A', 'run'],
  ['Dodge_Forward', 'roll'],
  ['Dodge_Backward', 'roll-back'],
  ['Spellcast_Shoot', 'cast'],
  ['Spellcast_Raise', 'sight'],
  ['Use_Item', 'heal'],
  ['Hit_A', 'hit'],
  ['Death_A', 'death'],
]);

const PARTS = ['Mage_Body', 'Mage_ArmLeft', 'Mage_ArmRight', 'Mage_LegLeft', 'Mage_LegRight'];

const ROBE = '#2B2F5A';
const ROBE_DARK = '#1F2244';
const TRIM = '#E8DCC0';
const LEATHER = '#4A3A33';

/** The pack's texture is a grid of 8 by 4 gradients. This gives each one it uses a new colour. */
const COLOUR_OF_CELL: ReadonlyMap<string, string> = new Map([
  ['0,1', ROBE],
  ['7,1', ROBE_DARK],
  ['2,1', ROBE_DARK], // the cape, crimson in the pack: red is only for danger
  ['3,0', TRIM],
  ['4,0', TRIM],
  ['0,2', TRIM],
  ['5,0', LEATHER],
  ['3,2', '#3B2F2E'],
  ['2,2', '#575070'], // the book, teal in the pack: too close to jade
  ['7,2', '#B08F74'],
]);

class Merged {
  readonly positions: number[] = [];
  readonly normals: number[] = [];
  readonly colours: number[] = [];
  readonly glows: number[] = [];
  readonly joints: number[] = [];
  readonly weights: number[] = [];
  readonly indices: number[] = [];

  get vertexCount(): number {
    return this.positions.length / 3;
  }

  /** Adds something that moves with a single bone. */
  addRigid(
    geometry: BufferGeometry,
    matrix: Matrix4,
    joint: number,
    colourAt: (y: number) => Color,
    glow = 0,
  ): void {
    const start = this.vertexCount;
    const position = geometry.getAttribute('position');
    const normal = geometry.getAttribute('normal');
    const normalMatrix = new Matrix3().getNormalMatrix(matrix);
    const v = new Vector3();
    for (let i = 0; i < position.count; i++) {
      v.fromBufferAttribute(position, i);
      const colour = colourAt(v.y);
      this.positions.push(...v.applyMatrix4(matrix).toArray());
      this.normals.push(
        ...v.fromBufferAttribute(normal, i).applyMatrix3(normalMatrix).normalize().toArray(),
      );
      this.colours.push(colour.r, colour.g, colour.b);
      this.glows.push(glow);
      this.joints.push(joint, 0, 0, 0);
      this.weights.push(1, 0, 0, 0);
    }
    const index = geometry.getIndex();
    for (let i = 0; i < (index?.count ?? position.count); i++) {
      this.indices.push(start + (index?.getX(i) ?? i));
    }
  }
}

function need<T>(value: T | null | undefined, what: string): T {
  if (value === null || value === undefined) throw new Error(`Not found in the pack: ${what}`);
  return value;
}

function element(accessor: Accessor, index: number): number[] {
  const values: number[] = [];
  return accessor.getElement(index, values);
}

/** The new colour of a vertex. The gradient's light and dark ends are kept, but softer. */
function recolour(u: number, v: number, name: string): Color {
  const cell = `${Math.floor(u * 8)},${Math.floor(v * 4)}`;
  const colour = new Color(need(COLOUR_OF_CELL.get(cell), `a colour for cell ${cell} of ${name}`));
  const down = (v * 4) % 1;
  return colour.multiplyScalar(1.25 - 0.6 * down);
}

/** A tall hood, open in front, whose tip leans back. Y is up, Z is forward, 0 is the neck. */
function hoodGeometry(): BufferGeometry {
  const ROWS = 9;
  const COLUMNS = 12;
  const positions: number[] = [];
  const indices: number[] = [];
  for (let row = 0; row <= ROWS; row++) {
    const up = row / ROWS;
    // Flares over the shoulders, closes round the head, then runs out into the point.
    const radius = up < 0.2 ? 0.42 - up * 0.5 : 0.32 * Math.pow(1 - (up - 0.2) / 0.8, 0.8);
    const y = -0.1 + up * 0.98;
    const back = -0.3 * up ** 3 - 0.02;
    // Half the angle of the opening for the face.
    const open = up < 0.62 ? 0.75 * Math.sin((Math.PI * (up + 0.12)) / 0.74) ** 0.5 : 0;
    for (let column = 0; column <= COLUMNS; column++) {
      const angle = open + (column / COLUMNS) * 2 * (Math.PI - open);
      positions.push(Math.sin(angle) * radius, y, Math.cos(angle) * radius * 1.12 + back);
    }
  }
  for (let row = 0; row < ROWS; row++) {
    for (let column = 0; column < COLUMNS; column++) {
      const a = row * (COLUMNS + 1) + column;
      const b = a + COLUMNS + 1;
      indices.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

const [, , input] = process.argv;
if (!input) throw new Error('Usage: node tools/assets/build-warlock.ts <path to Mage.glb>');

const io = new NodeIO();
const document: Document = await io.read(input);
const root = document.getRoot();
const node = (name: string): Node =>
  need(
    root.listNodes().find((item) => item.getName() === name),
    name,
  );

// Control bones only drive the pack's own editor set-up. Keep the bones that move something.
const packSkin = need(node('Mage_Body').getSkin(), 'the skin');
const packJoints = packSkin.listJoints();
const isControl = (bone: Node): boolean => /IK|control/.test(bone.getName());
const joints = packJoints.filter((bone) => !isControl(bone));
const jointIndex = (bone: Node): number => {
  const index = joints.indexOf(bone);
  if (index < 0) throw new Error(`Bone ${bone.getName()} was dropped but is used`);
  return index;
};
const worldOf = (item: Node): Matrix4 => new Matrix4().fromArray(item.getWorldMatrix());

const merged = new Merged();

for (const name of PARTS) {
  for (const primitive of need(node(name).getMesh(), name).listPrimitives()) {
    const attribute = (semantic: string): Accessor =>
      need(primitive.getAttribute(semantic), `${semantic} of ${name}`);
    const [position, normal, uv, joint, weight] = [
      attribute('POSITION'),
      attribute('NORMAL'),
      attribute('TEXCOORD_0'),
      attribute('JOINTS_0'),
      attribute('WEIGHTS_0'),
    ];
    const start = merged.vertexCount;
    for (let i = 0; i < position.getCount(); i++) {
      const [u = 0, v = 0] = element(uv, i);
      const colour = recolour(u, v, name);
      const weights = element(weight, i);
      merged.positions.push(...element(position, i));
      merged.normals.push(...element(normal, i));
      merged.colours.push(colour.r, colour.g, colour.b);
      merged.glows.push(0);
      merged.weights.push(...weights);
      merged.joints.push(
        ...element(joint, i).map((old, slot) =>
          weights[slot] ? jointIndex(need(packJoints[old], `joint ${old}`)) : 0,
        ),
      );
    }
    const index = need(primitive.getIndices(), `indices of ${name}`);
    for (let i = 0; i < index.getCount(); i++) merged.indices.push(start + index.getScalar(i));
  }
}

// The cape is a loose mesh hanging from the chest.
{
  const cape = node('Mage_Cape');
  const source = need(need(cape.getMesh(), 'the cape').listPrimitives()[0], 'the cape');
  const values = (accessor: Accessor | null): number[] => {
    const found = need(accessor, 'data of the cape');
    return Array.from({ length: found.getCount() }, (_, i) => element(found, i)).flat();
  };
  const geometry = new BufferGeometry();
  for (const [name, semantic] of [
    ['position', 'POSITION'],
    ['normal', 'NORMAL'],
  ] as const) {
    geometry.setAttribute(
      name,
      new Float32BufferAttribute(values(source.getAttribute(semantic)), 3),
    );
  }
  geometry.setIndex(values(source.getIndices()));
  const colour = new Color(ROBE_DARK);
  merged.addRigid(geometry, worldOf(cape), jointIndex(node('chest')), (y) =>
    colour.clone().multiplyScalar(1.1 + 0.35 * y),
  );
}

const head = node('head');
const hood = new Color(ROBE);
merged.addRigid(hoodGeometry(), worldOf(head), jointIndex(head), (y) =>
  hood.clone().multiplyScalar(0.8 + 0.5 * y),
);
// No face, only darkness under the hood.
merged.addRigid(
  new SphereGeometry(0.25, 10, 8).scale(0.95, 1, 0.75).translate(0, 0.22, -0.06),
  worldOf(head),
  jointIndex(head),
  () => new Color('#0B0A14'),
);

const hand = node('handslot.r');
const staff = (geometry: BufferGeometry, colour: string, glow = 0): void => {
  merged.addRigid(geometry, worldOf(hand), jointIndex(hand), () => new Color(colour), glow);
};
staff(new CylinderGeometry(0.035, 0.028, 1.9, 6).translate(0, 0.1, 0), LEATHER);
staff(new CylinderGeometry(0.075, 0.04, 0.12, 6).translate(0, 1.08, 0), TRIM);
staff(new CylinderGeometry(0.05, 0.02, 0.1, 6).translate(0, -0.85, 0), TRIM);
// The orb floats just above the staff.
staff(new IcosahedronGeometry(0.12, 1).translate(0, 1.36, 0), '#FFFFFF', 1);

// Put the merged mesh in the place of everything the pack draws.
for (const item of root.listNodes()) {
  if (item.getMesh()) item.dispose();
}
for (const list of [root.listMeshes(), root.listMaterials(), root.listTextures()]) {
  for (const item of list) item.dispose();
}

const buffer = need(root.listBuffers()[0], 'a buffer');
const accessor = (array: TypedArray, type: 'SCALAR' | 'VEC3' | 'VEC4' | 'MAT4'): Accessor =>
  document.createAccessor().setArray(array).setType(type).setBuffer(buffer);
const primitive = document
  .createPrimitive()
  .setAttribute('POSITION', accessor(new Float32Array(merged.positions), 'VEC3'))
  .setAttribute('NORMAL', accessor(new Float32Array(merged.normals), 'VEC3'))
  .setAttribute('COLOR_0', accessor(new Float32Array(merged.colours), 'VEC3'))
  .setAttribute('_GLOW', accessor(new Float32Array(merged.glows), 'SCALAR'))
  .setAttribute('JOINTS_0', accessor(new Uint8Array(merged.joints), 'VEC4'))
  .setAttribute('WEIGHTS_0', accessor(new Float32Array(merged.weights), 'VEC4'))
  .setIndices(accessor(new Uint16Array(merged.indices), 'SCALAR'))
  .setMaterial(document.createMaterial('warlock'));

const packInverses = need(packSkin.getInverseBindMatrices(), 'inverse bind matrices');
const skin = document
  .createSkin('warlock')
  .setInverseBindMatrices(
    accessor(
      new Float32Array(joints.flatMap((bone) => element(packInverses, packJoints.indexOf(bone)))),
      'MAT4',
    ),
  );
for (const bone of joints) skin.addJoint(bone);
packSkin.dispose();
for (const bone of packJoints) if (isControl(bone)) bone.dispose();

need(root.listScenes()[0], 'a scene').addChild(
  document
    .createNode('warlock')
    .setMesh(document.createMesh('warlock').addPrimitive(primitive))
    .setSkin(skin),
);

const found = new Set<string>();
for (const clip of root.listAnimations()) {
  const name = CLIPS.get(clip.getName());
  if (name === undefined) {
    // Samplers left behind would keep their data in the file.
    for (const part of [...clip.listChannels(), ...clip.listSamplers()]) part.dispose();
    clip.dispose();
    continue;
  }
  found.add(clip.getName());
  clip.setName(name);
  for (const channel of clip.listChannels()) {
    if (channel.getTargetNode()) continue;
    channel.getSampler()?.dispose();
    channel.dispose();
  }
}
for (const clip of CLIPS.keys()) if (!found.has(clip)) throw new Error(`No clip ${clip}`);

await document.transform(resample(), dedup(), prune({ keepAttributes: true, keepLeaves: true }));
await io.write(OUTPUT, document);

console.log(
  `${OUTPUT}: ${merged.indices.length / 3} triangles, ${joints.length} bones, ${root.listAnimations().length} clips`,
);
