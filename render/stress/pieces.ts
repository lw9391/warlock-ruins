import { Matrix4, Vector3, type BufferGeometry } from 'three';
import { MeshBuilder } from '../mesh-builder.ts';
import { PALETTE } from '../palette.ts';
import { seededRandom, spread } from '../random.ts';

/**
 * Stand-ins for the kit, as heavy as ART_DIRECTION, section 8, allows: about 300 triangles per
 * piece, 500 per prop and 100 per plant cluster. Task 2.1 makes the real ones.
 */
export type PieceName =
  'floor' | 'wall' | 'column' | 'stairs' | 'cornice' | 'brazier' | 'rubble' | 'plant';

/** Walls lean in by 6 degrees. */
const LEAN = new Matrix4().makeRotationX(-0.1);

function floor(): BufferGeometry {
  const builder = new MeshBuilder(seededRandom(1));
  for (const x of [-1, 1]) {
    for (const z of [-1, 1]) {
      // Four slabs, one of them broken in two.
      const broken = x > 0 && z > 0;
      const width = broken ? 0.94 : 1.96;
      for (let i = 0; i < (broken ? 2 : 1); i++) {
        builder.block({
          size: [width, 0.3, 1.96],
          at: [x * 1 + (broken ? (i - 0.5) * 1.0 : 0), -0.15 - (broken ? i * 0.03 : 0), z],
          colour: i === 0 ? PALETTE.limestone : '#8F7E61',
          wear: 0.025,
        });
      }
    }
  }
  return builder.build({ darkBase: 0.5 });
}

function wall(): BufferGeometry {
  const builder = new MeshBuilder(seededRandom(2));
  for (const [row, widths] of [
    [2.2, 1.8],
    [1.2, 1.6, 1.2],
    [2, 2],
  ].entries()) {
    let x = -2;
    // One block is missing from the top row's corner, now and then replaced by the cornice.
    for (const width of widths) {
      builder.block({
        size: [width - 0.03, 0.97, 0.9 - row * 0.05],
        at: [x + width / 2, 0.5 + row, -row * 0.08],
        colour: row === 2 ? PALETTE.limestoneLight : PALETTE.limestone,
        turn: LEAN,
        wear: 0.03,
        chamfer: 0.07,
      });
      x += width;
    }
  }
  return builder.build();
}

function column(): BufferGeometry {
  const builder = new MeshBuilder(seededRandom(3));
  builder.block({ size: [1.3, 0.4, 1.3], at: [0, 0.2, 0], colour: PALETTE.limestoneDark });
  for (let i = 0; i < 4; i++) {
    builder.block({
      size: [0.95 - i * 0.05, 1, 0.95 - i * 0.05],
      at: [0, 0.9 + i, 0],
      colour: PALETTE.limestone,
      chamfer: 0.2,
      turn: new Matrix4().makeRotationY(i * 0.13),
      wear: 0.03,
    });
  }
  builder.block({ size: [1.4, 0.35, 1.4], at: [0, 4.55, 0], colour: PALETTE.limestoneLight });
  return builder.build();
}

function stairs(): BufferGeometry {
  const builder = new MeshBuilder(seededRandom(4));
  for (let i = 0; i < 5; i++) {
    const height = 0.3 * (i + 1);
    builder.block({
      size: [3.96, height, 0.4],
      at: [0, height / 2, 0.8 - i * 0.4],
      colour: i % 2 ? PALETTE.limestone : PALETTE.limestoneLight,
      wear: 0.02,
    });
  }
  return builder.build();
}

/** A stepped fret along the top of a wall. */
function cornice(): BufferGeometry {
  const builder = new MeshBuilder(seededRandom(5));
  builder.block({ size: [4, 0.3, 1.1], at: [0, 0.15, 0], colour: PALETTE.limestoneLight });
  for (let i = 0; i < 5; i++) {
    const height = [0.35, 0.7, 1.05, 0.7, 0.35][i] ?? 0;
    builder.block({
      size: [0.62, height, 0.6],
      at: [-1.4 + i * 0.7, 0.3 + height / 2, 0],
      colour: PALETTE.limestone,
      wear: 0.03,
    });
  }
  return builder.build({ darkBase: 0.35 });
}

/** A square bowl on a stepped foot, with coals that shine. */
function brazier(): BufferGeometry {
  const builder = new MeshBuilder(seededRandom(6));
  builder.block({ size: [0.9, 0.25, 0.9], at: [0, 0.12, 0], colour: PALETTE.limestoneDark });
  builder.block({ size: [0.5, 0.6, 0.5], at: [0, 0.5, 0], colour: PALETTE.limestone });
  builder.block({ size: [0.7, 0.3, 0.7], at: [0, 0.9, 0], colour: PALETTE.basalt, taper: 1.4 });
  const random = seededRandom(7);
  for (let i = 0; i < 8; i++) {
    builder.block({
      size: [0.16, 0.14 + random() * 0.2, 0.16],
      at: [spread(random, 0.3), 1.1, spread(random, 0.3)],
      colour: PALETTE.fire,
      glow: 1.2 + random() * 1.2,
      taper: 0.4,
      wear: 0.04,
    });
  }
  return builder.build();
}

function rubble(): BufferGeometry {
  const random = seededRandom(8);
  const builder = new MeshBuilder(random);
  for (let i = 0; i < 11; i++) {
    const size = 0.18 + random() * 0.4;
    builder.block({
      size: [size * 1.3, size * 0.8, size],
      at: [spread(random, 0.9), size * 0.35, spread(random, 0.9)],
      colour: random() < 0.5 ? PALETTE.limestone : PALETTE.limestoneDark,
      turn: new Matrix4()
        .makeRotationY(random() * 6)
        .multiply(new Matrix4().makeRotationX(spread(random, 0.5))),
      wear: 0.06,
    });
  }
  return builder.build();
}

function plant(): BufferGeometry {
  const random = seededRandom(9);
  const builder = new MeshBuilder(random);
  for (let i = 0; i < 48; i++) {
    const angle = random() * Math.PI * 2;
    const reach = 0.3 + random() * 0.6;
    const root = new Vector3(spread(random, 0.25), 0, spread(random, 0.25));
    const tip = root
      .clone()
      .add(new Vector3(Math.cos(angle) * reach, 0.25 + random() * 0.6, Math.sin(angle) * reach));
    builder.leaf(
      root,
      tip,
      0.05 + random() * 0.05,
      random() < 0.35 ? PALETTE.foliageLit : PALETTE.foliageDeep,
    );
  }
  return builder.build({ darkBase: 0.4 });
}

export function createPieces(): Readonly<Record<PieceName, BufferGeometry>> {
  return {
    floor: floor(),
    wall: wall(),
    column: column(),
    stairs: stairs(),
    cornice: cornice(),
    brazier: brazier(),
    rubble: rubble(),
    plant: plant(),
  };
}

/** The pyramid far away: a landmark drawn without fog (ART_DIRECTION, section 3). */
export function backdropPyramid(): BufferGeometry {
  const builder = new MeshBuilder(seededRandom(10));
  for (let i = 0; i < 9; i++) {
    const width = 62 - i * 6;
    builder.block({
      size: [width, 4.4, width],
      at: [0, 2 + i * 4.4, 0],
      colour: i % 2 ? '#B79C86' : '#AD917E',
      chamfer: 0.5,
      taper: 0.965,
      wear: 0.2,
    });
  }
  builder.block({ size: [9, 41, 34], at: [0, 19, 20], colour: '#C2A68C', taper: 0.55, wear: 0 });
  builder.block({ size: [11, 6, 9], at: [0, 44, 0], colour: '#A88D7C', taper: 0.9 });
  return builder.build({ darkBase: 0.2 });
}
