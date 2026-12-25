import { Color, Vector3, type SkinnedMesh } from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { describe, expect, it } from 'vitest';
import { wraithFrom } from '../render/characters/wraith/load.ts';
import { newVeil, type Veil } from '../render/characters/wraith/look.ts';
import { BONE_NAMES, clothBone, COLUMNS, ROWS } from '../render/characters/wraith/rig.ts';
import type { WraithState } from '../render/characters/wraith/state.ts';
import { BOLT_FROM, Wraith } from '../render/characters/wraith/wraith.ts';
import { createSharedUniforms } from '../render/material.ts';
import { FIGHT, SCENES, type WraithScene } from '../tools/wraith-strips/scenes.ts';
import { meshesOf, placeOf, play, realWraith } from './real-wraith.ts';

type Story = Omit<WraithScene, 'name' | 'every'>;
type Part = WraithScene['parts'][number];

const body = await realWraith();
const FRAME = 1 / 60;
const RATES = [30, 60, 144] as const;
/** From the shoulders down to the last row before the cloth is torn into rags. */
const TUBE = [2, 3, 4, 5, 6] as const;

const wraith = (): Wraith => wraithFrom(body, createSharedUniforms());

/** The colour of the eyes and what hides the body are handed to the wraith, so a test can keep them. */
function openWraith(): { readonly wraith: Wraith; readonly eyes: Color; readonly veil: Veil } {
  const [eyes, veil, own] = [new Color(), newVeil(), clone(body)];
  const { haze } = meshesOf(wraith());
  return { wraith: new Wraith(own, haze, { eyes, veil }, [], wraith), eyes, veil };
}

// The changes that a fight can ask for: every phase after every other.
const phases: readonly Part[] = [
  { phase: 'idle', length: 0.7 },
  { phase: 'notice', length: 0.6 },
  { phase: 'approach', length: 0.83, speed: 3 },
  { phase: 'windup', length: 0.7 },
  { phase: 'strike', length: 0.25 },
  { phase: 'recover', length: 0.6 },
  { phase: 'stagger', length: 0.8 },
  { phase: 'approach', length: 1.07, speed: 1.8, turn: 1 },
];
const everyChange: Story = {
  parts: phases.flatMap((first) => phases.flatMap((second) => [first, second])),
};
/** Death in the middle of each phase. */
const deaths: readonly Story[] = phases.map((part) => ({
  parts: [
    { phase: 'approach', length: 1, speed: 2 },
    { ...part, length: part.length * 0.6 },
    { phase: 'dead', length: 1.6 },
  ],
}));
const stories: readonly (readonly [string, Story])[] = [
  ['the fight of the film', FIGHT],
  ['every phase after every other', everyChange],
  ['death in every phase', { parts: deaths.flatMap(({ parts }) => parts) }],
  ...SCENES.filter(({ name }) => ['curve', 'spin', 'circle'].includes(name)).map(
    (scene) => [scene.name, scene] as const,
  ),
];

/** The lowest corner of the mesh, among those that follow the bones that `chosen` names. */
function lowest(skin: SkinnedMesh, every: number, chosen: (bone: string) => boolean): number {
  const { skeleton, geometry } = skin;
  const bones = geometry.getAttribute('skinIndex');
  const corner = new Vector3();
  let low = Infinity;
  skeleton.update();
  for (let i = 0; i < bones.count; i += every) {
    if (!chosen(skeleton.bones[bones.getX(i)]?.name ?? '')) continue;
    low = Math.min(low, skin.getVertexPosition(i, corner).applyMatrix4(skin.matrixWorld).y);
  }
  return low;
}

describe('no jumps', () => {
  /**
   * How much faster than before a bone may move from one picture to the next, in metres per second.
   * The torn end of the cloth cracks like a whip, most when one strike follows another, which the
   * rules never ask for. All else has to be calmer.
   */
  const JERK_MOST = { hem: 24, rest: 14 };
  const isHem = (name: string): boolean => /^(cloth_\d_[678]|flap)/.test(name);

  it.each(stories)(
    '%s',
    (_, story) => {
      for (const rate of RATES) {
        const it = wraith();
        const last: Vector3[] = [];
        const speeds: Vector3[] = [];
        play(it, story, rate, (state, before, time) => {
          // Back from the dead it is another wraith.
          const starts = before.phase === 'dead' && state.phase !== 'dead';
          if (starts) [last.length, speeds.length] = [0, 0];
          BONE_NAMES.forEach((name, i) => {
            const place = placeOf(it, name);
            const speed = place
              .clone()
              .sub(last[i] ?? place)
              .multiplyScalar(rate);
            const known = speeds[i];
            if (known) {
              const most = isHem(name) ? JERK_MOST.hem : JERK_MOST.rest;
              const jerk = speed.distanceTo(known);
              const where = `${name}, ${before.phase} to ${state.phase} at ${time} s, ${rate}/s`;
              if (jerk >= most) expect(jerk, where).toBeLessThan(most);
            }
            if (last[i]) speeds[i] = speed;
            last[i] = place;
          });
        });
      }
    },
    60_000,
  );

  it('looks the same at any frame rate', () => {
    const parts: readonly Part[] = [
      { phase: 'idle', length: 1 },
      { phase: 'windup', length: 0.7 },
      { phase: 'strike', length: 0.25 },
    ];
    const at = (rate: number): readonly Vector3[] => {
      const it = wraith();
      let places: readonly Vector3[] = [];
      play(it, { parts }, rate, (_, __, time) => {
        if (Math.abs(time - 1.8) < 1e-6) places = BONE_NAMES.map((name) => placeOf(it, name));
      });
      return places;
    };
    const slow = at(30);
    expect(slow).toHaveLength(BONE_NAMES.length);
    const quick = at(120);
    BONE_NAMES.forEach((name, i) => {
      expect(slow[i]?.distanceTo(quick[i] ?? new Vector3(Infinity)), name).toBeLessThan(0.005);
    });
  });

  it('survives a long pause, pictures without time and a jump to another place', () => {
    const it = wraith();
    const state: WraithState = { phase: 'approach', seconds: 1, length: 1, speed: 3, yaw: 0 };
    for (const seconds of [0, 0, 3, 0, FRAME]) it.update(seconds, state);
    it.root.updateMatrixWorld(true);
    const before = BONE_NAMES.map((name) => placeOf(it, name));
    it.root.position.set(40, 2, -7);
    it.update(FRAME, state);
    it.root.updateMatrixWorld(true);
    BONE_NAMES.forEach((name, i) => {
      expect(placeOf(it, name).distanceTo(before[i] ?? new Vector3(Infinity)), name).toBeLessThan(
        0.1,
      );
    });
  });
});

describe('the cloth', () => {
  /** The points of a row, and their middle. */
  const rowOf = (it: Wraith, row: number): readonly [readonly Vector3[], Vector3] => {
    const points = Array.from({ length: COLUMNS }, (_, column) =>
      placeOf(it, clothBone(column, row)),
    );
    const middle = new Vector3();
    for (const point of points) middle.addScaledVector(point, 1 / COLUMNS);
    return [points, middle];
  };
  /** A row that lies flat in its sheet still counts as hanging a little. */
  const HANGS = new Vector3(0, 0.07, 0);
  /**
   * Square metres that a row surrounds, seen along the cloth from above. Below 0 it goes round the
   * other way: then the cloth has turned inside out.
   */
  const surrounded = (it: Wraith, row: number): number => {
    const [points, middle] = rowOf(it, row);
    const along = rowOf(it, row - 1)[1]
      .sub(middle)
      .add(HANGS)
      .normalize();
    const arms = points.map((point) => point.sub(middle));
    return arms.reduce(
      (sum, arm, i) =>
        sum +
        arm
          .clone()
          .cross(arms[(i + 1) % COLUMNS] ?? arm)
          .dot(along) /
          2,
      0,
    );
  };

  it.each(stories.slice(0, 2))('never turns inside out: %s', (_, story) => {
    const it = wraith();
    play(it, story, 60, ({ phase, seconds }) => {
      if (phase === 'dead') return;
      for (const row of TUBE.slice(1)) {
        const where = `row ${row} in ${phase} after ${seconds.toFixed(2)} s`;
        expect(surrounded(it, row), where).toBeGreaterThan(-0.001);
      }
    });
  });

  it('does not stretch', () => {
    const it = wraith();
    it.update(0, { phase: 'idle', seconds: 0, length: 1, speed: 0, yaw: 0 });
    it.root.updateMatrixWorld(true);
    const threads = (): readonly number[] =>
      Array.from({ length: COLUMNS }, (_, column) => {
        const points = Array.from({ length: ROWS }, (__, row) =>
          placeOf(it, clothBone(column, row)),
        );
        return points
          .slice(3)
          .reduce((sum, point, i) => sum + point.distanceTo(points[i + 2] ?? point), 0);
      });
    const rest = threads();
    play(it, everyChange, 60, ({ phase, seconds }) => {
      threads().forEach((length, i) => {
        const where = `column ${i} in ${phase} after ${seconds.toFixed(2)} s`;
        expect(length / (rest[i] ?? 0), where).toBeLessThan(1.15);
      });
    });
  });

  it.each(stories.slice(0, 2))('hangs above the floor: %s', (_, story) => {
    const it = wraith();
    const { skin } = meshesOf(it);
    let pictures = 0;
    play(it, story, 60, ({ phase, seconds }) => {
      if (phase === 'dead' || pictures++ % 3 > 0) return;
      const where = `${phase} after ${seconds.toFixed(2)} s`;
      expect(
        lowest(skin, 5, () => true),
        where,
      ).toBeGreaterThan(0);
    });
  });
});

describe('the mask leads', () => {
  const facing = (it: Wraith, name: string): number => {
    const bone = it.root.getObjectByName(name);
    if (!bone) throw new Error(`No ${name}`);
    const ahead = bone.getWorldDirection(new Vector3());
    return Math.atan2(-ahead.x, -ahead.z);
  };

  it('to where the player is, and the cloth is dragged round after it', () => {
    const it = wraith();
    const [turn, length] = [1.2, 0.2];
    const parts: readonly Part[] = [
      { phase: 'idle', length: 2 },
      { phase: 'notice', length, turn: turn / length },
      { phase: 'notice', length: 0.6 },
    ];
    const [maskAt, clothAt]: [number[], number[]] = [[], []];
    play(it, { parts }, 60, ({ yaw }, __, time) => {
      const off = (name: string): boolean => Math.abs(facing(it, name) - yaw) > 0.06;
      if (off('mask')) maskAt.push(time);
      if (off(clothBone(4, 6))) clothAt.push(time);
    });
    expect(maskAt.at(-1)).toBeLessThan(2 + length + 0.12);
    expect(clothAt.at(-1)).toBeGreaterThan((maskAt.at(-1) ?? Infinity) + 0.1);
  });

  it('when it glides off, and sleeves and rags come after', () => {
    const it = wraith();
    const parts: readonly Part[] = [
      { phase: 'approach', length: 1, speed: 0 },
      { phase: 'approach', length: 2, speed: 3, change: 0.2 },
    ];
    let behind = 0;
    play(it, { parts }, 60, () => {
      // It faces -Z: whatever is behind has the greater z.
      const middle = (row: number): number =>
        Array.from({ length: COLUMNS }, (_, c) => placeOf(it, clothBone(c, row)).z).reduce(
          (sum, z) => sum + z / COLUMNS,
          0,
        );
      behind = middle(6) - placeOf(it, 'mask').z;
    });
    expect(behind).toBeGreaterThan(0.45);
  });
});

describe('the windup', () => {
  /** Metres between the hands, and that the mask rises, when it is as clear as it gets. */
  const CLEAR = { apart: 1.1, rise: 0.2 };
  /** Seconds after which it has risen, and the share of a longer windup. */
  const RISEN = { seconds: 0.25, share: 0.4 };

  it.each([0.4, 0.7, 1.4])('is clear to the end when it takes %s s', (length) => {
    for (const speed of [0, 3]) {
      const { wraith: it, eyes, veil } = openWraith();
      let [widest, high, calm] = [0, 0, 0];
      const parts: readonly Part[] = [
        { phase: 'approach', length: 1.3, speed },
        { phase: 'windup', length },
      ];
      play(it, { parts }, 60, ({ phase, seconds }) => {
        const mask = placeOf(it, 'mask').y;
        if (phase !== 'windup') {
          calm = mask;
          expect(eyes.r).toBe(0);
          expect(veil.charge.value).toBe(0);
          return;
        }
        // Whoever has no Spirit Sight sees the eyes and the shimmer, almost at once and to the end.
        if (seconds > 0.12) {
          expect(eyes.r).toBeGreaterThan(0.25);
          expect(veil.charge.value).toBeGreaterThan(0.75);
        }
        if (seconds > Math.max(RISEN.seconds, length * RISEN.share))
          expect(mask - calm).toBeGreaterThan(CLEAR.rise);
        widest = Math.max(widest, placeOf(it, 'hand_l').distanceTo(placeOf(it, 'hand_r')));
        high = Math.max(high, placeOf(it, 'hand_l').y - mask);
      });
      expect(widest).toBeGreaterThan(CLEAR.apart);
      expect(high).toBeGreaterThan(-0.15);
    }
  });

  it('is the only thing that lights the eyes', () => {
    const { wraith: it, eyes } = openWraith();
    let sinceWindup = 1;
    play(it, FIGHT, 60, ({ phase }) => {
      sinceWindup = phase === 'windup' ? 0 : sinceWindup + FRAME;
      if (sinceWindup > 0.3) expect(eyes.r, phase).toBeLessThan(0.02);
    });
  });
});

describe('the strike', () => {
  it.each([0.5, 0.7, 1.2])('throws from between its hands after a windup of %s s', (length) => {
    const it = wraith();
    const at: Vector3[] = [];
    const parts: readonly Part[] = [
      { phase: 'approach', length: 1, turn: 0.7 },
      { phase: 'windup', length },
      { phase: 'strike', length: 0.25 },
    ];
    play(it, { parts }, 60, ({ phase, yaw }) => {
      if (phase !== 'strike' || at.length > 0) return;
      const ahead = new Vector3(-Math.sin(yaw), 0, -Math.cos(yaw)).multiplyScalar(BOLT_FROM.ahead);
      at.push(it.gathers(new Vector3()), ahead.add(it.root.position).setY(BOLT_FROM.up));
    });
    const [hands, bolt = new Vector3()] = at;
    expect(hands?.distanceTo(bolt)).toBeLessThan(0.15);
  });

  it.each([0.2, 0.25, 0.5])('snaps ahead at once, in %s s', (length) => {
    const it = wraith();
    const ahead: number[] = [];
    const parts: readonly Part[] = [
      { phase: 'idle', length: 1 },
      { phase: 'windup', length: 0.7 },
      { phase: 'strike', length },
    ];
    play(it, { parts }, 120, ({ phase }) => {
      if (phase === 'strike') ahead.push(-placeOf(it, 'mask').z);
    });
    const [from = 0, half = 0] = [ahead[0], ahead[Math.floor(ahead.length / 2)]];
    expect(half - from).toBeGreaterThan(0.3);
  });
});

describe('the end', () => {
  // However short the rules make it, it is not cut off. The last of it is dust.
  it.each([1, 1.6, 9])('is a heap with the mask on its back on top, in %s s', (length) => {
    for (const speed of [0, 3]) {
      const it = wraith();
      const { skin } = meshesOf(it);
      const isMask = (name: string): boolean => name === 'mask';
      const places: Vector3[] = [];
      const landed: Record<string, number> = {};
      const parts: readonly Part[] = [
        { phase: 'approach', length: 1, speed },
        { phase: 'dead', length },
      ];
      play(it, { parts }, 60, ({ phase, seconds }) => {
        if (phase !== 'dead') return;
        // Bone is hard. The material presses the cloth flat, so its bones may go a little lower.
        expect(lowest(skin, 1, isMask)).toBeGreaterThan(-0.005);
        expect(lowest(skin, 5, (name) => !isMask(name))).toBeGreaterThan(-0.15);
        if (placeOf(it, clothBone(4, 2)).y < 0.2) landed['cloth'] ??= seconds;
        if (lowest(skin, 1, isMask) < 0.02) landed['mask'] ??= seconds;
        if (seconds > length * 0.85 && places.length === 0) places.push(placeOf(it, 'mask'));
      });
      expect(landed['mask']).toBeGreaterThan(landed['cloth'] ?? Infinity);
      const mask = it.root.getObjectByName('mask');
      const up = mask?.getWorldDirection(new Vector3()).y ?? 0;
      expect(up).toBeGreaterThan(0.75);
      expect(placeOf(it, 'mask').y).toBeLessThan(0.35);
      for (const name of BONE_NAMES) expect(placeOf(it, name).y, name).toBeLessThan(0.45);
      // A death of one second is all dust before the mask has stopped rocking.
      if (length > 1.2)
        expect(placeOf(it, 'mask').distanceTo(places[0] ?? new Vector3())).toBeLessThan(0.06);
    }
  });

  it('is forgotten when it comes back', () => {
    const [it, fresh] = [wraith(), wraith()];
    const parts: readonly Part[] = [{ phase: 'dead', length: 1.6 }];
    play(it, { parts }, 60, () => undefined);
    const state: WraithState = { phase: 'idle', seconds: 0, length: 1, speed: 0, yaw: 0 };
    for (const one of [it, fresh]) {
      one.root.position.set(0, 0, 0);
      one.update(FRAME, state);
      one.root.updateMatrixWorld(true);
    }
    // Its breeze is another one, but it hangs in the air again.
    for (const name of BONE_NAMES) {
      expect(placeOf(it, name).distanceTo(placeOf(fresh, name)), name).toBeLessThan(0.2);
    }
  });

  it('is thrown to its other side the next time it is hit', () => {
    const it = wraith();
    const sides: number[] = [];
    const parts: readonly Part[] = [1, 2].flatMap(() => [
      { phase: 'approach', length: 1 } as const,
      { phase: 'stagger', length: 0.8 } as const,
    ]);
    play(it, { parts }, 60, ({ phase, seconds }) => {
      if (phase === 'stagger' && Math.abs(seconds - 0.2) < FRAME / 2)
        sides.push(placeOf(it, 'mask').x);
    });
    const [first = 0, second = 0] = sides;
    expect(Math.abs(first)).toBeGreaterThan(0.08);
    expect(first * second).toBeLessThan(0);
  });
});

describe('Spirit Sight', () => {
  const state: WraithState = { phase: 'idle', seconds: 1, length: 2, speed: 0, yaw: 0 };

  it('decides how much of it can be seen, and the haze is only drawn before', () => {
    const { wraith: it, veil } = openWraith();
    // A caller that knows nothing of it sees the whole wraith.
    it.update(0, state);
    expect(veil.revealed.value).toBe(1);
    for (const revealed of [0, 0.4, 1]) {
      it.update(FRAME, { ...state, revealed });
      expect(veil.revealed.value).toBe(revealed);
    }
    const real = wraith();
    const { skin, haze } = meshesOf(real);
    real.update(0, { ...state, revealed: 0.5 });
    expect(haze.visible).toBe(true);
    real.update(FRAME, { ...state, revealed: 1 });
    expect(haze.visible).toBe(false);
    // The shadow has a material of its own, which knows the same.
    expect(skin.customDepthMaterial).toBeTruthy();
    expect(haze.castShadow).toBe(false);
  });
});

describe('several wraiths', () => {
  it('share the download but not their bones, their eyes or what hides them', () => {
    const first = wraith();
    const second = first.another();
    const [one, other] = [meshesOf(first).skin, meshesOf(second).skin];
    expect(other.geometry).toBe(one.geometry);
    expect(second.textures).toEqual(first.textures);
    expect(other.skeleton).not.toBe(one.skeleton);
    expect(other.material).not.toBe(one.material);
    const before = placeOf(second, 'mask');
    first.update(0.1, { phase: 'windup', seconds: 0.4, length: 0.7, speed: 0, yaw: 0 });
    second.root.updateMatrixWorld(true);
    expect(placeOf(second, 'mask').distanceTo(before)).toBe(0);
  });
});
