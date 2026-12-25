import {
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Mesh,
  ShaderMaterial,
  type Object3D,
} from 'three';
import type { Point } from '../../game/shapes.ts';
import { PALETTE } from '../palette.ts';
import { SIGN_GLSL, SIGNS, type SignName } from '../effects/signs.ts';

/** Metres in front of the stone. */
const ABOVE = 0.008;
/** The colour of the lines, which has to stand out from the stone. */
const LINES = { light: '#1B1714', dark: PALETTE.bone } as const;

export interface Face {
  /** The middle of the carving, seen from the thing it is on. */
  readonly at: Point;
  /** The way the stone faces there: along one of the axes. */
  readonly normal: Point;
}

/** The outline of a spell's shape cut into one or several faces. One draw call. */
export function carving(
  parent: Object3D,
  sign: SignName,
  size: number,
  faces: readonly Face[],
  stone: 'light' | 'dark' = 'light',
): void {
  const [positions, uvs]: [number[], number[]] = [[], []];
  for (const { at, normal } of faces) {
    const flat = normal.y !== 0;
    const right = flat ? { x: 1, z: 0 } : { x: normal.z, z: -normal.x };
    const up = flat ? { x: 0, y: 0, z: -normal.y } : { x: 0, y: 1, z: 0 };
    for (const [u, v] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, -1],
      [1, 1],
      [-1, 1],
    ] as const) {
      const [a, b] = [(u * size) / 2, (v * size) / 2];
      positions.push(
        at.x + normal.x * ABOVE + right.x * a + up.x * b,
        at.y + normal.y * ABOVE + up.y * b,
        at.z + normal.z * ABOVE + right.z * a + up.z * b,
      );
      uvs.push(u, v);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  const material = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
    uniforms: { colour: { value: new Color(LINES[stone]) } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 colour;
      varying vec2 vUv;
      ${SIGN_GLSL}
      void main() {
        float kind = ${SIGNS[sign].toFixed(1)};
        // The ring is an outline already.
        float cut = kind > 0.5 && kind < 1.5 ? shapeAt(kind, vUv) : shapeAt(kind, vUv) - shapeAt(kind, vUv * 1.45);
        gl_FragColor = vec4(colour, 0.8 * cut);
      }`,
  });
  const mesh = new Mesh(geometry, material);
  mesh.name = 'carving';
  parent.add(mesh);
}

/** The four upright faces of a box around its middle, for something to be carved on. */
export function sides(width: number, depth: number, height: number): readonly Face[] {
  return [
    { at: { x: 0, y: height, z: depth / 2 }, normal: { x: 0, y: 0, z: 1 } },
    { at: { x: 0, y: height, z: -depth / 2 }, normal: { x: 0, y: 0, z: -1 } },
    { at: { x: width / 2, y: height, z: 0 }, normal: { x: 1, y: 0, z: 0 } },
    { at: { x: -width / 2, y: height, z: 0 }, normal: { x: -1, y: 0, z: 0 } },
  ];
}
