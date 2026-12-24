import type { BufferGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import { jaguarGeometry } from '../characters/jaguar.ts';
import { createPieces, type PieceName } from './pieces.ts';

const triangles = (geometry: BufferGeometry): number => geometry.getAttribute('position').count / 3;

/** ART_DIRECTION, section 8. */
const LIMITS: Readonly<Record<PieceName, number>> = {
  floor: 300,
  wall: 300,
  column: 300,
  stairs: 300,
  cornice: 300,
  brazier: 500,
  rubble: 500,
  plant: 100,
};

describe('triangle budgets', () => {
  it.each(Object.entries(createPieces()))('%s', (name, geometry) => {
    expect(triangles(geometry)).toBeLessThanOrEqual(LIMITS[name as PieceName]);
  });

  it('jaguar', () => {
    expect(triangles(jaguarGeometry())).toBeLessThanOrEqual(4000);
  });
});
