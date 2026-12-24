import { Scene } from 'three';
import { describe, expect, it } from 'vitest';
import { along, forwards, type Lane } from '../game/shapes.ts';
import { cornersOf, Lanes } from '../render/effects/lanes.ts';

const LANE: Lane = { x: 3, y: 0.7, z: -2, yaw: 0.8, length: 6, width: 1.6 };

/** The corners by the rules' own arithmetic. */
function rulesCorners({ x, y, z, yaw, length, width }: Lane) {
  const start = { x, y, z };
  const right = forwards(yaw - Math.PI / 2);
  return (
    [
      [-1, 0],
      [1, 0],
      [1, length],
      [-1, length],
    ] as const
  ).map(([side, far]) => along(along(start, right, (side * width) / 2), forwards(yaw), far));
}

describe('the red shape on the ground', () => {
  it.each([0, 0.8, Math.PI / 2, -2.5])('covers exactly the lane, turned by %s', (yaw) => {
    const lane = { ...LANE, yaw };
    cornersOf(lane).forEach((corner, i) => {
      const wanted = rulesCorners(lane)[i];
      expect(corner.x).toBeCloseTo(wanted?.x ?? NaN);
      expect(corner.y).toBeCloseTo(wanted?.y ?? NaN);
      expect(corner.z).toBeCloseTo(wanted?.z ?? NaN);
    });
  });

  it('is drawn with these corners, once for each attack, and filled as far as told', () => {
    const lanes = new Lanes(new Scene());
    lanes.begin();
    lanes.add(LANE, 0.4);
    lanes.add({ ...LANE, x: 9 }, 1);
    expect(lanes.shown).toHaveLength(2);
    const [mesh] = lanes.shown;
    const position = mesh?.geometry.getAttribute('position');
    rulesCorners(LANE).forEach(({ x, y, z }, i) => {
      expect(position?.getX(i)).toBeCloseTo(x, 4);
      // A little above the floor.
      expect((position?.getY(i) ?? NaN) - y).toBeCloseTo(0.03, 4);
      expect(position?.getZ(i)).toBeCloseTo(z, 4);
    });
    const filled = lanes.shown.map(({ material }) => Number(material.uniforms['filled']?.value));
    expect(filled).toEqual([0.4, 1]);
    lanes.begin();
    expect(lanes.shown).toHaveLength(0);
  });
});
