import {
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  RedFormat,
  RepeatWrapping,
  RGBAFormat,
  type Texture,
} from 'three';
import { seededRandom } from './random.ts';

const smooth = (t: number): number => t * t * (3 - 2 * t);

/** Smooth noise that repeats without a seam. `cells` waves fit along one side. */
function tilingNoise(size: number, cells: number, seed: number): Float32Array {
  const random = seededRandom(seed);
  // Every row of random points is stretched to the full width once, then rows are mixed.
  const rows = Array.from({ length: cells }, () => {
    const points = Float32Array.from({ length: cells }, random);
    return Float32Array.from({ length: size }, (_, x) => {
      const u = (x / size) * cells;
      const left = Math.floor(u);
      const [a, b] = [points[left] ?? 0, points[(left + 1) % cells] ?? 0];
      return a + (b - a) * smooth(u - left);
    });
  });
  const out = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const v = (y / size) * cells;
    const upper = Math.floor(v);
    const [top, bottom] = [rows[upper], rows[(upper + 1) % cells]];
    if (!top || !bottom) throw new Error('Noise rows wrap around');
    const down = smooth(v - upper);
    for (let x = 0; x < size; x++) {
      const a = top[x] ?? 0;
      out[y * size + x] = a + ((bottom[x] ?? 0) - a) * down;
    }
  }
  return out;
}

/** Stone grain: large soft stains with fine pits. Greyscale around the middle value. */
export function grainTexture(size: number, seed: number): Texture {
  const stains = tilingNoise(size, 8, seed);
  const marks = tilingNoise(size, 64, seed + 1);
  const pits = tilingNoise(size, size / 4, seed + 2);
  // Four channels, as an image from a file would have, so that its cost is measured honestly.
  const pixels = new Uint32Array(size * size);
  for (let i = 0; i < pixels.length; i++) {
    const value = (stains[i] ?? 0) * 0.45 + (marks[i] ?? 0) * 0.3 + (pits[i] ?? 0) * 0.25;
    pixels[i] = Math.round(value * 255) * 0x01010101;
  }
  const data = new Uint8Array(pixels.buffer);
  return finish(new DataTexture(data, size, size, RGBAFormat), 4);
}

/** The same grain with one channel instead of four equal ones. */
export function singleChannel(grain: Texture): Texture {
  const { width, height, data } = grain.image as {
    width: number;
    height: number;
    data: Uint8Array;
  };
  const grey = Uint8Array.from({ length: width * height }, (_, i) => data[i * 4] ?? 0);
  return finish(new DataTexture(grey, width, height, RedFormat), grain.anisotropy);
}

/**
 * What the sun shines through: gaps between leaves, or the bright web that moving water throws.
 * The shader lays two copies over each other and moves them.
 */
export function lightPatternTexture(kind: 'leaves' | 'water'): Texture {
  const size = 256;
  const a = tilingNoise(size, kind === 'leaves' ? 12 : 22, 7);
  const b = tilingNoise(size, kind === 'leaves' ? 32 : 40, 8);
  const data = new Uint8Array(size * size);
  for (let i = 0; i < data.length; i++) {
    const value = (a[i] ?? 0) * 0.65 + (b[i] ?? 0) * 0.35;
    const light =
      kind === 'leaves'
        ? Math.min(1, Math.max(0, (value - 0.42) * 7))
        : Math.max(0, 1 - Math.abs(value - 0.5) * 9);
    data[i] = Math.round(light * 255);
  }
  return finish(new DataTexture(data, size, size, RedFormat), 1);
}

function finish(texture: DataTexture, anisotropy: number): Texture {
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = anisotropy;
  texture.needsUpdate = true;
  return texture;
}
