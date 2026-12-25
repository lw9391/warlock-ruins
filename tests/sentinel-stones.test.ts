import type { Matrix4 } from 'three';
import { Vector3 } from 'three';
import { ConvexHull } from 'three/addons/math/ConvexHull.js';
import { describe, expect, it } from 'vitest';
import { sentinelFrom } from '../render/characters/sentinel/load.ts';
import type { SentinelState } from '../render/characters/sentinel/posture.ts';
import { BONE_NAMES, type BoneName } from '../render/characters/sentinel/rig.ts';
import type { Sentinel } from '../render/characters/sentinel/sentinel.ts';
import { createSharedUniforms } from '../render/material.ts';
import { stonesOf, type Stone } from '../tools/assets/sentinel/file.ts';
import { Play, type Part } from '../tools/sentinel-strips/scenes.ts';
import { realSentinel, show } from './real-sentinel.ts';

const body = await realSentinel();
const STONES = stonesOf(body);
const BY_BONE = new Map(
  BONE_NAMES.map((name) => [name, STONES.filter(({ bone }) => bone === name)] as const),
);
const of = (bone: BoneName): readonly Stone[] => BY_BONE.get(bone) ?? [];

const go = (speed: number, length: number, turn = 0): Part => ({
  phase: 'approach',
  ...{ length, speed, turn, change: 0.4 },
});
const WINDUP: Part = { phase: 'windup', length: 0.9 };
const STRIKE: Part = { phase: 'strike', length: 0.35 };
const RECOVER: Part = { phase: 'recover', length: 1.2 };
const swung = (angle: number): Part => ({
  phase: 'stagger',
  length: 1.2,
  turn: angle / 0.45,
  turnFor: 0.45,
});

function play(parts: readonly Part[], rate: number, see: (s: Sentinel, at: string) => void) {
  const sentinel = sentinelFrom(body, createSharedUniforms());
  const story = new Play({ parts });
  show(sentinel, 0, story.state);
  const goesOn = (): boolean => {
    story.advance(1 / rate);
    return !story.over;
  };
  while (goesOn()) {
    show(sentinel, 1 / rate, story.state);
    const { phase, seconds }: SentinelState = story.state;
    see(sentinel, `${phase} ${seconds.toFixed(2)}`);
  }
  return sentinel;
}

const boneOf = (sentinel: Sentinel, name: BoneName): Matrix4 => {
  const bone = sentinel.root.getObjectByName(name);
  if (!bone) throw new Error(`No ${name}`);
  return bone.matrixWorld;
};
/** From one bone to the other. */
const between = (sentinel: Sentinel, from: BoneName, to: BoneName): Matrix4 =>
  boneOf(sentinel, to).clone().invert().multiply(boneOf(sentinel, from));

/** Metres that a point lies outside a stone, or less than 0 inside it. */
function outside({ planes }: Pick<Stone, 'planes'>, point: Vector3): number {
  let most = -Infinity;
  for (const { normal, far } of planes) most = Math.max(most, normal.dot(point) - far);
  return most;
}

/** The largest of many values, and what it was. To expect something of each of them is slow. */
class Worst {
  most = -Infinity;
  where = '';

  see(value: number, where: () => string): void {
    if (value <= this.most) return;
    this.most = value;
    this.where = where();
  }
}

const FIGHTS: readonly (readonly [string, readonly Part[]])[] = [
  ['a walk', [go(1.5, 4)]],
  ['a curve to the left', [go(1.5, 4, 1)]],
  ['a curve to the right', [go(1.5, 4, -1)]],
  ['a slam and what follows', [go(1.5, 1.4), WINDUP, STRIKE, RECOVER, go(1.5, 1)]],
  ['swung to the left', [go(0, 0.5), swung(Math.PI), go(0, 0.5)]],
  ['swung to the right', [go(0, 0.5), swung(-Math.PI), go(0, 0.5)]],
  [
    'waking',
    [
      { phase: 'idle', length: 1 },
      { phase: 'notice', length: 0.8 },
    ],
  ],
  // Broken off early, in the middle and late.
  ...[0.1, 0.3, 0.55, 0.8, 1.1].flatMap((after) =>
    ([1, -1] as const).map(
      (side) =>
        [
          `swung to the ${side > 0 ? 'left' : 'right'} ${after} s into a recover`,
          [go(0, 0.5), WINDUP, STRIKE, { ...RECOVER, cut: after }, swung(side * 2.8)],
        ] as const,
    ),
  ),
  ...[0.2, 0.5].map(
    (after) =>
      [
        `swung ${after} s into a windup`,
        [go(0, 0.5), { ...WINDUP, cut: after }, swung(Math.PI)],
      ] as const,
  ),
];

describe('the shield', () => {
  /** The largest of its stones is the carved plate in front. */
  const plate = of('shield').reduce((most, stone) => (size(stone) > size(most) ? stone : most));
  function size({ corners }: Stone): number {
    const wide = (axis: 'x' | 'y'): number => {
      const values = corners.map((corner) => corner[axis]);
      return Math.max(...values) - Math.min(...values);
    };
    return wide('x') + wide('y');
  }
  const front = Math.max(...plate.corners.map(({ z }) => z));
  const spread = (axis: 'x' | 'y'): readonly [least: number, most: number] => {
    const values = plate.corners.map((corner) => corner[axis]);
    return [Math.min(...values), Math.max(...values)];
  };
  const [across, up] = [spread('x'), spread('y')];
  const within = (value: number, [least, most]: readonly [number, number]): boolean =>
    value > least && value < most;

  it.each(FIGHTS)('covers what is behind it in %s', (_, parts) => {
    const worst = new Worst();
    let behind = 0;
    const point = new Vector3();
    play(parts, 40, (sentinel, at) => {
      for (const bone of BONE_NAMES) {
        if (bone === 'shield') continue;
        const way = between(sentinel, bone, 'shield');
        for (const { corners } of of(bone)) {
          for (const corner of corners) {
            const { x, y, z } = point.copy(corner).applyMatrix4(way);
            if (z < 0 || !within(x, across) || !within(y, up)) continue;
            behind++;
            worst.see(z - front, () => `${bone} in ${at}`);
          }
        }
      }
    });
    // It has looked at something.
    expect(behind).toBeGreaterThan(0);
    expect(worst.most, worst.where).toBeLessThan(0.005);
  });
});

describe('its stones', () => {
  /** Metres that they may reach into each other. All have a joint or a gap between them. */
  const CUTS = 0.1;
  /** Shins brush past each other when it is flung round with one leg already in the air. */
  const BRUSH = 0.05;
  /** It has no neck: the head sits in a hollow of the chest, and goes deeper when it bows. */
  const SITS = 0.09;
  const APART: readonly (readonly [BoneName, BoneName])[] = [
    ['fist', 'shin_r'],
    ['fist', 'thigh_r'],
    ['fist', 'foot_r'],
    ['fist', 'shield'],
    ['foot_l', 'foot_r'],
    ['shin_l', 'shin_r'],
    ['shield', 'chest'],
    ['shield', 'head'],
    ['shield', 'shin_l'],
    ['shield', 'foot_l'],
    ['head', 'chest'],
  ];

  it.each(FIGHTS)('do not cut through each other in %s', (_, parts) => {
    const worst = new Worst();
    const point = new Vector3();
    play(parts, 20, (sentinel, at) => {
      for (const [one, other] of APART.flatMap(([a, b]) => [[a, b] as const, [b, a] as const])) {
        const way = between(sentinel, one, other);
        const sits =
          one === 'head' || other === 'head' ? one === 'chest' || other === 'chest' : false;
        const brushes = one.startsWith('shin') && at.startsWith('stagger');
        const allowed = sits ? SITS : brushes ? BRUSH : 0;
        for (const { corners } of of(one)) {
          for (const corner of corners) {
            point.copy(corner).applyMatrix4(way);
            for (const stone of of(other)) {
              worst.see(-outside(stone, point) - allowed, () => `${one} in ${other}, ${at}`);
            }
          }
        }
      }
    });
    expect(worst.most, worst.where).toBeLessThan(CUTS);
  });

  it.each(FIGHTS)('stay in their joints in %s', (_, parts) => {
    const rest = sentinelFrom(body, createSharedUniforms());
    const offsets = BONE_NAMES.map((name) => rest.root.getObjectByName(name)?.position.clone());
    play(parts, 60, (sentinel, at) => {
      BONE_NAMES.forEach((name, i) => {
        // The hips carry all others, so they are the only ones that go anywhere.
        if (name === 'pelvis') return;
        const place = sentinel.root.getObjectByName(name)?.position ?? new Vector3(Infinity);
        const away = place.distanceTo(offsets[i] ?? new Vector3(Infinity));
        expect(away, `${name} in ${at}`).toBeLessThan(0.03);
      });
    });
  });
});

describe('the heap', () => {
  /** Metres within which two stones touch. */
  const TOUCHES = 0.015;
  const heap = ([0, 1.5] as const).map((speed) => {
    const parts: Part[] = [go(speed, 1), { phase: 'dead', length: 1.6 }];
    return play(parts, 60, () => undefined);
  });

  interface Lying {
    readonly bone: BoneName;
    readonly corners: readonly Vector3[];
    readonly planes: Stone['planes'];
    readonly volume: number;
    /** Its centre of mass times its volume. */
    readonly mass: Vector3;
  }
  const lying = (sentinel: Sentinel): readonly Lying[] =>
    STONES.map(({ bone, corners }) => {
      const matrix = boneOf(sentinel, bone);
      const places = corners.map((corner) => corner.clone().applyMatrix4(matrix));
      const { faces } = new ConvexHull().setFromPoints(places);
      const top = places[0] ?? new Vector3();
      let volume = 0;
      const mass = new Vector3();
      for (const face of faces) {
        const [a, b, c] = [face.getEdge(0), face.getEdge(1), face.getEdge(2)].map(
          (edge) => edge.head().point,
        ) as [Vector3, Vector3, Vector3];
        const [u, v, w] = [a, b, c].map((point) => point.clone().sub(top)) as [
          Vector3,
          Vector3,
          Vector3,
        ];
        const part = u.dot(v.cross(w)) / 6;
        volume += part;
        const middle = top.clone().add(a).add(b).add(c).divideScalar(4);
        mass.addScaledVector(middle, part);
      }
      const planes = faces.map(({ normal, constant }) => ({
        normal: normal.clone(),
        far: constant,
      }));
      return { bone, corners: places, planes, volume, mass };
    });

  /** Metres that a point lies outside the outline of others, seen from above; less than 0 inside. */
  function beyond(point: Vector3, others: readonly Vector3[]): number {
    let least = Infinity;
    // The way in which all of them lie furthest behind the point.
    for (let i = 0; i < 180; i++) {
      const angle = (i / 180) * 2 * Math.PI;
      const [x, z] = [Math.cos(angle), Math.sin(angle)];
      const far = Math.max(...others.map((other) => other.x * x + other.z * z));
      least = Math.min(least, far - (point.x * x + point.z * z));
    }
    return -least;
  }

  it('is at rest: every stone lies on the ground or on others, with its weight above them', () => {
    for (const sentinel of heap) {
      const all = lying(sentinel);
      for (const name of BONE_NAMES) {
        const mine = all.filter(({ bone }) => bone === name);
        const others = all.filter(({ bone }) => bone !== name);
        const volume = mine.reduce((sum, stone) => sum + stone.volume, 0);
        const centre = mine
          .reduce((sum, { mass }) => sum.add(mass), new Vector3())
          .divideScalar(volume);
        const carried = mine.flatMap(({ corners }) => corners).filter(({ y }) => y < TOUCHES);
        for (const other of others) {
          for (const stone of mine) {
            carried.push(...stone.corners.filter((corner) => outside(other, corner) < TOUCHES));
            carried.push(...other.corners.filter((corner) => outside(stone, corner) < TOUCHES));
          }
        }
        expect(carried.length, `${name} touches something`).toBeGreaterThan(0);
        expect(beyond(centre, carried), `the weight of ${name}`).toBeLessThan(0.01);
      }
    }
  });

  it('is one heap: no stone lies far from all others, and none is inside another one', () => {
    for (const sentinel of heap) {
      const all = lying(sentinel);
      for (const name of BONE_NAMES) {
        const others = all.filter(({ bone }) => bone !== name);
        let [near, deep] = [Infinity, 0];
        for (const { corners } of all.filter(({ bone }) => bone === name)) {
          for (const corner of corners) {
            for (const other of others) {
              const away = outside(other, corner);
              near = Math.min(near, away);
              deep = Math.max(deep, -away);
            }
          }
        }
        expect(near, `from ${name} to the next stone`).toBeLessThan(0.3);
        expect(deep, `${name} in another stone`).toBeLessThan(0.03);
      }
    }
  });
});
