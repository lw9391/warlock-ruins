import { Color, Quaternion, Vector3 } from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { describe, expect, it } from 'vitest';
import type { MonsterFigure } from '../render/room/monster-figure.ts';
import { Guardian } from '../render/characters/guardian/guardian.ts';
import { guardianFrom } from '../render/characters/guardian/load.ts';
import { BONE_NAMES, FINGERS, STONES } from '../render/characters/guardian/rig.ts';
import {
  COVERS,
  shotAt,
  sweepAngle,
  sweepHalf,
  type GuardianState,
  type HandAct,
  type HandState,
} from '../render/characters/guardian/state.ts';
import { createSharedUniforms } from '../render/material.ts';
import { FIGHT, LENGTHS, Play, SCENES } from '../tools/guardian-strips/scenes.ts';
import { placeOf, realGuardian, skinOf, Stones } from './real-guardian.ts';

const body = await realGuardian();
const FRAME = 1 / 60;
const RATES = [30, 60, 144] as const;
const LEFT = STONES.map((name) => `${name}_l`);
const HANDS = [...LEFT, ...STONES.map((name) => `${name}_r`)];
/** At least half as red as its eyes are at their brightest (`EYES_BRIGHT` in guardian.ts). */
const LIT = 0.15;
/** Where the player stands: 6 m before the head, a little to the side. */
const TARGET = { x: -0.6, y: 0, z: -6 };

function newGuardian(): { readonly guardian: Guardian; readonly eyes: Color } {
  const eyes = new Color();
  const guardian = new Guardian(clone(body), eyes, [], () => newGuardian().guardian);
  return { guardian, eyes };
}

const HOVER: HandState = {
  ...{ act: 'hover', phase: 'windup', seconds: 5, length: 0, target: null, slowed: false },
};
const hand = (act: HandAct, more: Partial<HandState> = {}): HandState => ({
  ...HOVER,
  ...{ act, seconds: 0, length: 1, target: TARGET },
  ...more,
});
const fight = (left: HandState, more: Partial<GuardianState> = {}): GuardianState => ({
  ...{ x: 0, y: 0, z: 0, yaw: 0, speed: 0, phase: 'approach', seconds: 1, length: 0 },
  hands: [left, HOVER],
  look: TARGET,
  ...more,
});
function show(guardian: Guardian, seconds: number, state: GuardianState): void {
  guardian.update(seconds, state);
  guardian.root.updateMatrixWorld(true);
}
/** Plays one act of the left hand from `from` to `to`, and calls `see` after each picture. */
function run(
  guardian: Guardian,
  state: HandState,
  see: (seconds: number) => void = () => undefined,
  { from = 0, to = state.length, step = FRAME, more = {} } = {},
): void {
  const pictures = Math.round((to - from) / step);
  for (let i = 0; i <= pictures; i++) {
    const seconds = from + ((to - from) * i) / pictures;
    show(guardian, i === 0 ? 0 : (to - from) / pictures, fight({ ...state, seconds }, more));
    see(seconds);
  }
}
/** One that has hovered for a while. */
function awake(): { readonly guardian: Guardian; readonly eyes: Color } {
  const made = newGuardian();
  run(made.guardian, HOVER, undefined, { to: 1.5 });
  return made;
}
const lowest = (stones: Stones, names: readonly string[]): number =>
  Math.min(...names.map((name) => stones.heights(name)[0]));

it('can be used by the room as the body of a monster', () => {
  const figure: MonsterFigure = guardianFrom(body, createSharedUniforms());
  figure.update(0.1, {
    ...{ x: 1, y: 0, z: 2, yaw: 1, speed: 0 },
    phase: 'idle',
    seconds: 0.1,
    length: 0,
  });
  expect(figure.root.children).toHaveLength(1);
});

describe('the floor', () => {
  /** Metres that a corner may be in the floor: nothing, but the claws of a hand that is stuck. */
  const INTO = 0.015;
  const DUG = 0.09;

  it.each([FIGHT, ...SCENES])(
    'holds every stone: $name',
    (scene) => {
      const { guardian } = newGuardian();
      const stones = new Stones(guardian);
      const story = new Play(scene);
      show(guardian, 0, story.state);
      for (let i = 0; !story.over; i++) {
        story.advance(FRAME);
        show(guardian, FRAME, story.state);
        if (i % 2) continue;
        for (const [side, names] of [LEFT, HANDS.slice(LEFT.length)].entries()) {
          const act = story.state.hands?.[side as 0 | 1].act ?? 'hover';
          const where = `${act} at ${story.time.toFixed(2)} s`;
          // The claws are only just out when it is thrown.
          const most = act === 'stuck' || act === 'thrown' ? DUG : INTO;
          expect(lowest(stones, names), where).toBeGreaterThan(-most);
        }
        expect(stones.heights('mask_r')[0]).toBeGreaterThan(-INTO);
      }
    },
    60_000,
  );

  it('is not the only thing: the jaw never goes into the stones of the neck', () => {
    for (const scene of [FIGHT, ...SCENES.filter(({ name }) => !name.startsWith('dead'))]) {
      const { guardian } = newGuardian();
      const stones = new Stones(guardian);
      const story = new Play(scene);
      const box = ['base', 'neck_1', 'neck_2'].map((name) => {
        show(guardian, 0, story.state);
        const corners = stones.of(name);
        const [xs, ys, zs] = [0, 1, 2].map((axis) => corners.map((p) => p.getComponent(axis)));
        // A little smaller: their corners are broken.
        const inner = (values: number[] = []): readonly [number, number] => [
          Math.min(...values) + 0.09,
          Math.max(...values) - 0.09,
        ];
        return { x: inner(xs), top: Math.max(...(ys ?? [])) - 0.05, z: inner(zs) };
      });
      while (!story.over && story.state.phase !== 'dead') {
        story.advance(FRAME * 2);
        show(guardian, FRAME * 2, story.state);
        const inside = stones
          .of('jaw')
          .some(({ x, y, z }) =>
            box.some((b) => y < b.top && x > b.x[0] && x < b.x[1] && z > b.z[0] && z < b.z[1]),
          );
        expect(inside, `${scene.name} at ${story.time.toFixed(2)} s`).toBe(false);
      }
    }
  }, 60_000);
});

describe('a slam', () => {
  const lengths = [0.5, 0.8, 1.2, 2.4];

  it.each(lengths)('lands in the moment in which its wind-up of %s s is over', (length) => {
    const { guardian } = awake();
    const heights: number[] = [];
    run(guardian, hand('slam', { length }), () => heights.push(placeOf(guardian, 'palm_l').y));
    // Down on the floor in the last picture, and still well above it a moment before.
    expect(heights.at(-1)).toBeLessThan(0.24);
    expect(heights.at(-3)).toBeGreaterThan(0.7);
  });

  it('can be seen coming for all of its wind-up', () => {
    for (const length of lengths) {
      for (const worn of [false, true]) {
        const { guardian, eyes } = awake();
        const palmward = new Vector3();
        run(
          guardian,
          hand('slam', { length }),
          (seconds) => {
            const share = seconds / length;
            if (seconds > 0.12) expect(eyes.r).toBeGreaterThan(LIT);
            if (share < 0.45 || share > 0.72) return;
            // High over everything, and the palm turned to the player.
            const palm = guardian.root.getObjectByName('palm_l');
            expect(placeOf(guardian, 'palm_l').y).toBeGreaterThan(2.5);
            palmward
              .set(0, -1, 0)
              .applyQuaternion(palm?.getWorldQuaternion(new Quaternion()) ?? new Quaternion());
            expect(palmward.z).toBeLessThan(-0.4);
          },
          { more: { worn } },
        );
      }
    }
  });

  it('covers the circle that the rules are told, and not more', () => {
    for (const x of [-3, -0.6, 2]) {
      const target = { x, y: 0, z: -6 };
      const { guardian } = awake();
      const stones = new Stones(guardian);
      run(guardian, hand('slam', { length: 1.2, target }));
      run(guardian, hand('slam', { phase: 'strike', length: 0.3, target }));
      const away = LEFT.flatMap((name) => stones.of(name)).map((p) =>
        Math.hypot(p.x - target.x, p.z - target.z),
      );
      expect(Math.max(...away)).toBeLessThan(COVERS.slam.radius + 0.03);
      expect(Math.max(...away)).toBeGreaterThan(COVERS.slam.radius - 0.35);
    }
  });

  it('rattles the stones of the hand, and shows the weight of it', () => {
    const { guardian } = awake();
    run(guardian, hand('slam', { length: 1.2 }));
    const gaps: number[] = [];
    run(guardian, hand('slam', { phase: 'strike', length: 0.3 }), () => {
      gaps.push(placeOf(guardian, 'edge_l').y - placeOf(guardian, 'palm_l').y);
    });
    expect(Math.max(...gaps) - Math.min(...gaps)).toBeGreaterThan(0.004);
  });
});

describe('a sweep', () => {
  const angleOf = ({ x, z }: Vector3): number => Math.atan2(-x, -z);
  const middle = Math.atan2(-TARGET.x, -TARGET.z);

  it.each([0.5, 0.75, 1.4])('is where the rules think it is, in %s s', (length) => {
    const { guardian } = awake();
    const stones = new Stones(guardian);
    run(guardian, hand('sweep', { length: 1 }));
    const radius = Math.hypot(TARGET.x, TARGET.z);
    run(guardian, hand('sweep', { phase: 'strike', length }), (seconds) => {
      const share = seconds / length;
      if (share < 0.15) return;
      const angle = angleOf(placeOf(guardian, 'palm_l'));
      expect(Math.abs(angle - middle - sweepHalf(6.03) * sweepAngle(share))).toBeLessThan(0.06);
      expect(lowest(stones, LEFT)).toBeLessThan(0.06);
      for (const { x, z } of LEFT.flatMap((name) => stones.of(name))) {
        expect(Math.abs(Math.hypot(x, z) - radius)).toBeLessThan(COVERS.sweep.across + 0.1);
      }
    });
  });

  it('is laid on its edge at its own side before it runs', () => {
    const { guardian, eyes } = awake();
    const stones = new Stones(guardian);
    run(guardian, hand('sweep', { length: 1 }), (seconds) => {
      if (seconds > 0.12) expect(eyes.r).toBeGreaterThan(LIT);
      if (seconds < 0.5) return;
      expect(angleOf(placeOf(guardian, 'palm_l'))).toBeGreaterThan(middle + sweepHalf(6.03) - 0.05);
      expect(placeOf(guardian, 'thumb_3_l').y - placeOf(guardian, 'little_3_l').y).toBeGreaterThan(
        0.5,
      );
      if (seconds > 0.78) expect(lowest(stones, LEFT)).toBeLessThan(0.08);
    });
  });
});

describe('a volley', () => {
  it('flicks one finger straight at each moment in which a shot leaves', () => {
    const { guardian, eyes } = awake();
    run(guardian, hand('volley', { length: 1 }));
    expect(eyes.r).toBeGreaterThan(LIT);
    const length = LENGTHS.volley.strike;
    const pictures: { readonly t: number; readonly bends: readonly number[] }[] = [];
    run(
      guardian,
      hand('volley', { phase: 'strike', length }),
      (seconds) => {
        const bends = FINGERS.map((name) => {
          const bone = guardian.root.getObjectByName(`${name}_2_l`);
          return bone?.quaternion.angleTo(new Quaternion()) ?? Infinity;
        });
        pictures.push({ t: seconds / length, bends });
      },
      { step: 1 / 240 },
    );
    FINGERS.forEach((name, i) => {
      const at = (t: number): number =>
        pictures.find((picture) => picture.t >= t)?.bends[i] ?? Infinity;
      expect(at(shotAt(i) - 0.07), name).toBeGreaterThan(0.75);
      expect(at(shotAt(i)), name).toBeLessThan(0.4);
      expect(at(shotAt(i) + 0.06), name).toBeLessThan(0.5);
    });
  });

  it('says where its shots start', () => {
    const { guardian } = awake();
    const stones = new Stones(guardian);
    run(guardian, hand('volley', { length: 1 }));
    guardian.fingertips(0).forEach((tip, i) => {
      const seen = guardian.root.localToWorld(tip.clone());
      const claw = stones.of(`${FINGERS[i] ?? ''}_3_l`);
      expect(Math.min(...claw.map((corner) => corner.distanceTo(seen)))).toBeLessThan(0.12);
      expect(seen.y).toBeGreaterThan(1.5);
    });
  });
});

describe('a hand that is stuck', () => {
  it('stands still at first, then strains, but its claws hold on', () => {
    const { guardian } = awake();
    run(guardian, hand('slam', { length: 1.2, slowed: true }));
    const palms: Vector3[] = [];
    const tips: Vector3[][] = [];
    const stuck = hand('stuck', { length: 4 });
    run(guardian, stuck, (seconds) => {
      if (seconds < 0.2) return;
      palms.push(placeOf(guardian, 'palm_l'));
      tips.push(guardian.fingertips(0).map((tip) => tip.clone()));
    });
    const still = Math.round(0.2 / FRAME);
    const wander = (places: readonly (Vector3 | undefined)[]): number =>
      Math.max(...places.map((place) => place?.distanceTo(places[0] ?? place) ?? Infinity));
    expect(wander(palms.slice(0, still))).toBeLessThan(0.02);
    expect(wander(palms)).toBeGreaterThan(0.2);
    FINGERS.forEach((name, i) => {
      // It scratches a little, one finger after the other, and never lets go of the floor.
      expect(wander(tips.map((all) => all[i])), name).toBeLessThan(0.13);
      for (const all of tips) expect(Math.abs(all[i]?.y ?? Infinity), name).toBeLessThan(0.06);
    });
  });

  it('is thrown away by Force, not through the head, and comes back', () => {
    const { guardian } = awake();
    run(guardian, hand('stuck', { length: 4 }), undefined, { to: 2 });
    const hovers = new Vector3(-2.95, 1.95, -1.6);
    let furthest = 0;
    const turns: Quaternion[] = [];
    run(guardian, hand('thrown', { length: 4 }), () => {
      const palm = placeOf(guardian, 'palm_l');
      furthest = Math.max(furthest, palm.distanceTo(new Vector3(TARGET.x, 0, TARGET.z)));
      expect(Math.hypot(palm.x, palm.z)).toBeLessThan(6.6);
      expect(Math.hypot(palm.x, palm.z)).toBeGreaterThan(1.9);
      const bone = guardian.root.getObjectByName('palm_l');
      turns.push(bone?.getWorldQuaternion(new Quaternion()) ?? new Quaternion());
    });
    expect(furthest).toBeGreaterThan(4);
    const tumbled = turns.reduce((sum, now, i) => sum + now.angleTo(turns[i - 1] ?? now), 0);
    expect(tumbled).toBeGreaterThan(2 * Math.PI);
    expect(placeOf(guardian, 'palm_l').distanceTo(hovers)).toBeLessThan(0.5);
  });
});

describe('no jumps', () => {
  const acts: readonly HandState[] = [
    hand('wake', { length: 3 }),
    HOVER,
    ...(['slam', 'sweep', 'volley'] as const).flatMap((act) =>
      (['windup', 'strike', 'recover'] as const).map((phase) =>
        hand(act, { phase, length: LENGTHS[act][phase] }),
      ),
    ),
    hand('stuck', { length: 4 }),
    hand('thrown', { length: 4 }),
    hand('dead', { length: 4 }),
  ];
  const label = ({ act, phase }: HandState): string => `${act} ${phase}`;
  /** Metres that a stone may be away from where it was a thousandth of a second before. */
  const AT_ONCE = 0.045;
  /** The same for a hand that is hit by Force: that is a blow. */
  const HIT = 0.065;

  it.each(acts.slice(0, -1).map((first) => [label(first), first] as const))(
    'whatever comes after %s, at any moment of it',
    (_, first) => {
      for (const share of [0.15, 0.55, 0.97]) {
        for (const second of acts) {
          const { guardian } = awake();
          run(guardian, first, undefined, { to: share * (first.length || 2) });
          const before = HANDS.map((name) => placeOf(guardian, name));
          const seconds = second.act === 'hover' ? 5 : 0.001;
          show(guardian, 0.001, fight({ ...second, seconds }));
          HANDS.forEach((name, i) => {
            const moved = placeOf(guardian, name).distanceTo(before[i] ?? new Vector3(Infinity));
            expect(moved, `${name} at ${share}, then ${label(second)}`).toBeLessThan(
              second.act === 'thrown' ? HIT : AT_ONCE,
            );
          });
        }
      }
    },
    60_000,
  );

  const phases = [
    'idle',
    'notice',
    'approach',
    'windup',
    'strike',
    'recover',
    'stagger',
    'dead',
  ] as const;
  const HEAD = BONE_NAMES.filter((name) => !HANDS.includes(name));

  it.each(phases.slice(0, -1))('of the head, whatever comes after %s', (first) => {
    for (const exposed of [false, true]) {
      for (const second of phases) {
        const { guardian } = newGuardian();
        const state = { ...fight(HOVER), length: 1, exposed };
        for (let t = 0; t < 0.7; t += FRAME)
          show(guardian, FRAME, { ...state, phase: first, seconds: t });
        const before = HEAD.map((name) => placeOf(guardian, name));
        const next = {
          ...state,
          phase: second,
          seconds: 0.001,
          worn: true,
          hurt: 0,
          exposed: !exposed,
        };
        show(guardian, 0.001, next);
        HEAD.forEach((name, i) => {
          const moved = placeOf(guardian, name).distanceTo(before[i] ?? new Vector3(Infinity));
          expect(moved, `${name}, then ${second}`).toBeLessThan(0.02);
        });
      }
    }
  });

  it('in a whole fight at any frame rate: nothing is faster than a flicked finger', () => {
    /** Metres in a second. */
    const FASTEST = 40;
    for (const rate of RATES) {
      let last: Vector3[] | undefined;
      const { guardian } = newGuardian();
      const story = new Play(FIGHT);
      show(guardian, 0, story.state);
      for (;;) {
        story.advance(1 / rate);
        if (story.over) break;
        show(guardian, 1 / rate, story.state);
        const now = BONE_NAMES.map((name) => placeOf(guardian, name));
        now.forEach((place, i) => {
          const speed = place.distanceTo(last?.[i] ?? place) * rate;
          expect(speed, `${BONE_NAMES[i] ?? ''} at ${story.time.toFixed(2)} s`).toBeLessThan(
            FASTEST,
          );
        });
        last = now;
      }
    }
  }, 60_000);

  it('looks the same at any frame rate', () => {
    const looks = [
      { state: hand('slam', { length: 1.2 }), to: 0.8 },
      { state: hand('sweep', { length: 1 }), to: 1 },
      { state: hand('volley', { length: 1 }), to: 0.8 },
    ];
    for (const { state, to } of looks) {
      const [slow, quick] = [30, 120].map((rate) => {
        const { guardian } = newGuardian();
        run(guardian, HOVER, undefined, { to: 1.5, step: 1 / rate });
        run(guardian, state, undefined, { to, step: 1 / rate });
        return BONE_NAMES.map((name) => placeOf(guardian, name));
      });
      BONE_NAMES.forEach((name, i) => {
        const other = quick?.[i] ?? new Vector3(Infinity);
        expect(slow?.[i]?.distanceTo(other), `${state.act}, ${name}`).toBeLessThan(0.06);
      });
    }
  });

  it('survives a long pause and pictures without time', () => {
    const { guardian } = awake();
    for (const seconds of [0, 0, 3, 0, FRAME])
      show(guardian, seconds, fight(hand('slam', { seconds: 0.5 })));
    for (const name of BONE_NAMES) expect(placeOf(guardian, name).length(), name).toBeLessThan(9);
  });
});

describe('the head', () => {
  it('has red eyes only while a blow winds up', () => {
    const { guardian, eyes } = newGuardian();
    let since = 1;
    const story = new Play(FIGHT);
    const warns = (): boolean =>
      story.state.hands?.some(
        ({ act, phase }) => phase === 'windup' && ['slam', 'sweep', 'volley'].includes(act),
      ) ?? false;
    while (!story.over) {
      show(guardian, FRAME, story.state);
      since = warns() ? 0 : since + FRAME;
      if (since > 0.4) expect(eyes.r, story.state.phase).toBeLessThan(0.02);
      story.advance(FRAME);
    }
  });

  it('follows the player late, even round to its back, and its hands go with it', () => {
    const { guardian } = awake();
    const ahead = (): number => {
      const turn = guardian.root.getObjectByName('head')?.getWorldQuaternion(new Quaternion());
      const way = new Vector3(0, 0, 1).applyQuaternion(turn ?? new Quaternion());
      return Math.atan2(way.x, -way.z);
    };
    const look = { x: 5, y: 0, z: 4 };
    const angles: number[] = [];
    run(guardian, HOVER, () => angles.push(ahead()), { from: 2, to: 8, more: { look } });
    const there = Math.atan2(5, -4);
    expect(angles[6]).toBeLessThan(0.15);
    expect(Math.abs((angles.at(-1) ?? 0) - there)).toBeLessThan(0.05);
    // One at each side of the way to the player, neither before its face.
    for (const side of ['l', 'r']) {
      const { x, z } = placeOf(guardian, `palm_${side}`);
      const off = Math.atan2(x, -z) - there;
      expect(Math.abs(Math.atan2(Math.sin(off), Math.cos(off)))).toBeGreaterThan(0.8);
    }
    // Heavy as it is, it swings a little too far.
    expect(Math.max(...angles)).toBeGreaterThan((angles.at(-1) ?? 0) + 0.01);
  });

  it('opens its mask when it is exposed, and shows cracks below half health', () => {
    const open = (more: Partial<GuardianState>): Record<string, Vector3> => {
      const { guardian } = awake();
      const stones = new Stones(guardian);
      run(guardian, HOVER, undefined, { to: 1.5, more });
      const from = (name: string): Vector3 => {
        const sum = new Vector3();
        const corners = stones.of(name);
        for (const corner of corners) sum.add(corner);
        const head = guardian.root.getObjectByName('head');
        return head?.worldToLocal(sum.divideScalar(corners.length)) ?? sum;
      };
      return { cheek: from('mask_l'), crack: from('crack_l') };
    };
    const [whole, bare, worn] = [open({}), open({ exposed: true }), open({ worn: true })];
    expect(bare['cheek']?.distanceTo(whole['cheek'] ?? new Vector3())).toBeGreaterThan(0.25);
    const out = (all: Record<string, Vector3>): number =>
      (all['crack']?.z ?? 0) - (all['cheek']?.z ?? 0);
    expect(out(worn) - out(whole)).toBeGreaterThan(0.035);
  });

  it('jerks back when it is hurt', () => {
    const { guardian } = awake();
    const before = placeOf(guardian, 'head').z;
    let back = 0;
    run(guardian, HOVER, () => (back = Math.max(back, placeOf(guardian, 'head').z - before)), {
      to: 0.5,
      more: { hurt: 0 },
    });
    expect(back).toBeGreaterThan(0.1);
  });
});

describe('death', () => {
  const befores: readonly (readonly [string, HandState, number])[] = [
    ['hovering', HOVER, 1],
    ['a raised hand', hand('slam', { length: 1.2 }), 0.8],
    ['a sweep', hand('sweep', { phase: 'strike', length: 0.75 }), 0.4],
    ['a stuck hand', hand('stuck', { length: 4 }), 2],
  ];

  it.each(befores)(
    'after %s: all stones lie on the floor in time, and stay',
    (_, before, until) => {
      for (const length of [1.6, 4, 9]) {
        const { guardian } = awake();
        const stones = new Stones(guardian);
        run(guardian, before, undefined, { to: until });
        const lies: Vector3[][] = [];
        for (let t = FRAME; t <= length; t += FRAME) {
          show(guardian, FRAME, fight(HOVER, { phase: 'dead', seconds: t, length }));
          if (t > 0.9 * Math.min(4, length)) {
            lies.push([...HANDS, 'head', 'mask_r'].map((name) => placeOf(guardian, name)));
          }
        }
        for (const name of HANDS) {
          const [low, high] = stones.heights(name);
          expect(Math.abs(low), name).toBeLessThan(0.02);
          expect(high, name).toBeLessThan(0.45);
        }
        lies[0]?.forEach((place, i) => {
          expect(place.distanceTo(lies.at(-1)?.[i] ?? new Vector3(Infinity))).toBeLessThan(0.03);
        });
        // Its head has come down on its neck and leans, and a plate of the mask is on the floor.
        expect(stones.heights('mask_r')[1]).toBeLessThan(0.7);
        const head = guardian.root.getObjectByName('head')?.getWorldQuaternion(new Quaternion());
        expect(new Vector3(0, 1, 0).applyQuaternion(head ?? new Quaternion()).y).toBeLessThan(0.98);
        // And it can wake up again.
        show(guardian, FRAME, { ...fight(HOVER), phase: 'approach' });
        expect(placeOf(guardian, 'palm_l').y).toBeGreaterThan(1.5);
      }
    },
  );
});

describe('two hands', () => {
  it('are mirror images of each other, whatever they do', () => {
    const { guardian } = newGuardian();
    for (const act of ['slam', 'sweep'] as const) {
      const both = (more: Partial<HandState>): GuardianState => ({
        ...fight(HOVER),
        hands: [
          hand(act, { ...more, target: { x: -2, y: 0, z: -5 } }),
          hand(act, { ...more, target: { x: 2, y: 0, z: -5 } }),
        ],
      });
      show(guardian, FRAME, both({}));
      for (let t = 0; t <= 1; t += FRAME) show(guardian, FRAME, both({ seconds: t }));
      for (const name of STONES) {
        const [left, right] = [placeOf(guardian, `${name}_l`), placeOf(guardian, `${name}_r`)];
        expect(left.setX(-left.x).distanceTo(right), `${act}, ${name}`).toBeLessThan(0.03);
      }
    }
  });
});

describe('several guardians', () => {
  it('share the download but not their bones or their eyes', () => {
    const first = guardianFrom(body, createSharedUniforms());
    const second = first.another();
    const [one, other] = [skinOf(first), skinOf(second)];
    expect(other.geometry).toBe(one.geometry);
    expect(second.textures).toEqual(first.textures);
    expect(other.skeleton).not.toBe(one.skeleton);
    const before = placeOf(second, 'head');
    show(first, 0.1, fight(hand('slam', { seconds: 0.4 })));
    expect(placeOf(second, 'head').distanceTo(before)).toBe(0);
  });

  it('show every phase even when nothing is said about the hands', () => {
    const { guardian } = awake();
    const bare: GuardianState = {
      ...{ x: 3, y: 0, z: 1, yaw: 0.7, speed: 0 },
      ...{ phase: 'windup', seconds: 0, length: 1.2 },
    };
    for (let t = 0; t <= 1.2 + 1e-6; t += FRAME) show(guardian, FRAME, { ...bare, seconds: t });
    guardian.root.position.set(3, 0, 1);
    guardian.root.updateMatrixWorld(true);
    // Four metres before it, wherever it stands and looks.
    const palm = placeOf(guardian, 'palm_r');
    expect(palm.y).toBeLessThan(0.3);
    const [x, z] = [palm.x - 3, palm.z - 1];
    expect(-Math.sin(0.7) * x - Math.cos(0.7) * z).toBeGreaterThan(3);
  });
});
