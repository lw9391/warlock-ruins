import { readFile } from 'node:fs/promises';
import {
  Color,
  Matrix4,
  MeshLambertMaterial,
  PerspectiveCamera,
  Quaternion,
  ShaderLib,
  Vector3,
  type WebGLProgramParametersWithUniforms,
} from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { describe, expect, it } from 'vitest';
import type { MonsterFigure } from '../render/room/monster-figure.ts';
import {
  COVERS,
  muzzle,
  shotAt,
  sweepAngle,
  sweepHalf,
  TARGETS,
  type HandAct,
  type HandState,
} from '../render/characters/guardian/blows.ts';
import { Guardian, newLights, type OwnLights } from '../render/characters/guardian/guardian.ts';
import { guardianFrom } from '../render/characters/guardian/load.ts';
import { BONE_NAMES, FINGERS, FLAMES, STONES } from '../render/characters/guardian/rig.ts';
import type { GuardianState } from '../render/characters/guardian/state.ts';
import { createSharedUniforms } from '../render/material.ts';
import { PALETTE } from '../render/palette.ts';
import { FIGHT, LENGTHS, Play, SCENES } from '../tools/guardian-strips/scenes.ts';
import { placeOf, realGuardian, skinOf, Stones } from './real-guardian.ts';

const body = await realGuardian();
const FRAME = 1 / 60;
const RATES = [30, 60, 144] as const;
const LEFT = STONES.map((name) => `${name}_l`);
const HANDS = [...LEFT, ...STONES.map((name) => `${name}_r`)];
/** At least half as red as its eyes are at their brightest (`EYES_BRIGHT` in guardian.ts). */
const LIT = 0.15;
/** Where the player stands: 7 m before the head, a little to the side. */
const TARGET = { x: -0.6, y: 0, z: -7 };
const FAR = Math.hypot(TARGET.x, TARGET.z);
const NECK = ['base', 'neck_1', 'neck_2'];

function newGuardian(): OwnLights & { readonly guardian: Guardian } {
  const lights = newLights();
  const guardian = new Guardian(clone(body), lights, [], () => newGuardian().guardian);
  return { guardian, ...lights };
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
  looksAt: TARGET,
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
function awake(): ReturnType<typeof newGuardian> {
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
  const INTO = 0.02;
  const DUG = 0.13;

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

  it('is not the only thing: the head never goes into the stones of its neck, alive or dead', () => {
    for (const scene of [FIGHT, ...SCENES]) {
      const { guardian } = newGuardian();
      const stones = new Stones(guardian);
      const story = new Play(scene);
      while (!story.over) {
        story.advance(FRAME * 3);
        show(guardian, FRAME * 3, story.state);
        const where = `${scene.name} at ${story.time.toFixed(2)} s`;
        expect(stones.depth(['head', 'jaw'], NECK), where).toBeLessThan(0.075);
      }
    }
  }, 60_000);
});

describe('a dead head', () => {
  it.each([-2.1, -1.5, -0.9, 0, 0.9, 1.5, 2.1, 3.1])(
    'lies on its neck, not in it, when it had turned by %s',
    (turned) => {
      const { guardian } = newGuardian();
      const stones = new Stones(guardian);
      const look = { x: 7 * Math.sin(turned), y: 0, z: -7 * Math.cos(turned) };
      for (let t = 0; t < 3; t += FRAME)
        show(guardian, FRAME, fight(HOVER, { looksAt: look, seconds: t }));
      for (let t = FRAME; t <= 4; t += FRAME) {
        show(
          guardian,
          FRAME,
          fight(HOVER, { phase: 'dead', length: 4, seconds: t, looksAt: look }),
        );
        if (t > 3) expect(stones.depth(['head', 'jaw'], NECK), t.toFixed(2)).toBeLessThan(0.05);
      }
    },
  );
});

describe('a slam', () => {
  const lengths = [0.5, 0.8, 1.2, 2.4];

  it.each(lengths)('lands in the moment in which its wind-up of %s s is over', (length) => {
    const { guardian } = awake();
    const heights: number[] = [];
    const stones = new Stones(guardian);
    run(guardian, hand('slam', { length }), () => heights.push(placeOf(guardian, 'palm_l').y));
    // It is the hand that lies on the floor, not only something near it.
    expect(lowest(stones, LEFT)).toBeLessThan(0.05);
    // Down on the floor in the last picture, and still well above it a moment before.
    expect(heights.at(-1)).toBeLessThan(0.3);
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
            expect(placeOf(guardian, 'palm_l').y).toBeGreaterThan(2.3);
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
      const target = { x, y: 0, z: -7 };
      const { guardian } = awake();
      const stones = new Stones(guardian);
      run(guardian, hand('slam', { length: 1.2, target }));
      run(guardian, hand('slam', { phase: 'strike', length: 0.3, target }));
      const away = LEFT.flatMap((name) => stones.of(name)).map((p) =>
        Math.hypot(p.x - target.x, p.z - target.z),
      );
      expect(Math.max(...away)).toBeLessThan(COVERS.slam.radius + 0.03);
      expect(Math.max(...away)).toBeGreaterThan(COVERS.slam.radius - 0.02);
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

  it('is felt in the neck, but does not make it jump', () => {
    const neck = (lands: boolean): number => {
      const { guardian } = awake();
      const state = hand('slam', { length: 1.2 });
      run(guardian, state, undefined, { to: lands ? 1.2 : 0.7 });
      let [low, high, last] = [Infinity, -Infinity, placeOf(guardian, 'neck_2').y];
      for (let i = 1; i <= 15; i++) {
        const next = { phase: 'strike', length: 0.3, seconds: i * FRAME } as const;
        show(guardian, FRAME, fight(lands ? { ...state, ...next } : { ...state, seconds: 0.7 }));
        const { y } = placeOf(guardian, 'neck_2');
        expect(Math.abs(y - last)).toBeLessThan(0.045);
        [low, high, last] = [Math.min(low, y), Math.max(high, y), y];
      }
      return high - low;
    };
    expect(neck(true)).toBeGreaterThan(0.012);
    expect(neck(false)).toBeLessThan(0.002);
  });

  it('gets stiff under Frost and loose again without a jump', () => {
    const tips = (guardian: Guardian): Vector3[] =>
      ['middle_3_l', 'index_3_l', 'little_3_l'].map((name) => placeOf(guardian, name));
    const moved = (a: readonly Vector3[], b: readonly Vector3[]): number =>
      Math.max(...a.map((place, i) => place.distanceTo(b[i] ?? new Vector3(Infinity))));
    for (const from of [0.4, 0.75, 1]) {
      for (const slowed of [true, false]) {
        const [guardian, other] = [awake().guardian, awake().guardian];
        const before = hand('slam', { length: 1.2, slowed: !slowed });
        for (const each of [guardian, other]) run(each, before, undefined, { to: from });
        const apart = (): Vector3[] => {
          const still = tips(other);
          return tips(guardian).map((tip, i) => tip.sub(still[i] ?? tip));
        };
        let last = apart();
        // The clock of the blow stands still: only the rime makes a difference.
        for (let i = 1; i <= 20; i++) {
          show(guardian, FRAME, fight({ ...before, seconds: from, slowed }));
          show(other, FRAME, fight({ ...before, seconds: from }));
          const now = apart();
          expect(moved(now, last), `${from}, ${slowed}`).toBeLessThan(0.12);
          last = now;
        }
        if (from < 0.9) expect(Math.max(...last.map((way) => way.length()))).toBeGreaterThan(0.2);
      }
    }
  });
});

describe('a sweep', () => {
  const angleOf = ({ x, z }: Vector3): number => Math.atan2(-x, -z);
  const middle = Math.atan2(-TARGET.x, -TARGET.z);

  it.each([0.5, 0.75, 1.4])('is where the rules think it is, in %s s', (length) => {
    const { guardian } = awake();
    const stones = new Stones(guardian);
    run(guardian, hand('sweep', { length: 1 }));
    run(guardian, hand('sweep', { phase: 'strike', length }), (seconds) => {
      const share = seconds / length;
      if (share < 0.15) return;
      const angle = angleOf(placeOf(guardian, 'palm_l'));
      expect(Math.abs(angle - middle - sweepHalf(FAR) * sweepAngle(share))).toBeLessThan(0.06);
      expect(lowest(stones, LEFT)).toBeLessThan(0.06);
      for (const { x, z } of LEFT.flatMap((name) => stones.of(name))) {
        expect(Math.abs(Math.hypot(x, z) - FAR)).toBeLessThan(COVERS.sweep.across + 0.1);
      }
    });
  });

  it('is laid on its edge at its own side before it runs', () => {
    const { guardian, eyes } = awake();
    const stones = new Stones(guardian);
    run(guardian, hand('sweep', { length: 1 }), (seconds) => {
      if (seconds > 0.12) expect(eyes.r).toBeGreaterThan(LIT);
      if (seconds < 0.8) return;
      expect(angleOf(placeOf(guardian, 'palm_l'))).toBeGreaterThan(middle + sweepHalf(FAR) - 0.05);
      expect(placeOf(guardian, 'thumb_3_l').y - placeOf(guardian, 'little_3_l').y).toBeGreaterThan(
        0.5,
      );
      if (seconds > 0.84) expect(lowest(stones, LEFT)).toBeLessThan(0.1);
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

  const targets = [TARGET, { x: 4, y: 0, z: -4 }, { x: -6, y: 0.4, z: 2 }];

  it('starts its shots where the rules start them, at the points of its fingers', () => {
    for (const side of [0, 1] as const) {
      for (const target of targets) {
        const { guardian } = newGuardian();
        const place = { x: 2, y: 1, z: -3, yaw: 0.6 };
        const aim = { x: target.x + 2, y: target.y + 1, z: target.z - 3 };
        guardian.root.position.set(2, 1, -3);
        const stones = new Stones(guardian);
        const seen = (state: HandState): GuardianState => ({
          ...fight(HOVER, { ...place, looksAt: aim }),
          hands: side === 0 ? [state, HOVER] : [HOVER, state],
        });
        for (let t = 0; t < 2; t += FRAME) show(guardian, FRAME, seen({ ...HOVER, seconds: t }));
        const volley = hand('volley', { target: aim });
        for (let t = 0; t <= 1; t += FRAME) show(guardian, FRAME, seen({ ...volley, seconds: t }));
        const length = 0.8;
        FINGERS.forEach((name, finger) => {
          for (let i = 1; i <= 8; i++) {
            const share = finger === 0 ? (shotAt(0) * i) / 8 : shotAt(finger - 1) + i / 40;
            const step = finger === 0 ? shotAt(0) / 8 : 1 / 40;
            const state = { ...volley, phase: 'strike', length, seconds: share * length } as const;
            show(guardian, step * length, seen(state));
          }
          const { x, y, z } = muzzle(side, finger, place, aim);
          const claw = stones.of(`${name}_3_${side === 0 ? 'l' : 'r'}`);
          const away = claw.map((corner) => corner.distanceTo(new Vector3(x, y, z)));
          expect(Math.min(...away), `${name} of ${side}`).toBeLessThan(0.05);
        });
      }
    }
  });

  it('hangs beside the way to whom it aims at, and shows him its palm', () => {
    for (const target of targets) {
      const { guardian } = awake();
      run(guardian, hand('volley', { length: 1, target }), undefined, {
        more: { looksAt: target },
      });
      const palm = placeOf(guardian, 'palm_l');
      const off = Math.atan2(-palm.x, -palm.z) - Math.atan2(-target.x, -target.z);
      expect(Math.abs(Math.atan2(Math.sin(off), Math.cos(off)) - 0.68)).toBeLessThan(0.05);
      const turn = guardian.root.getObjectByName('palm_l')?.getWorldQuaternion(new Quaternion());
      const palmward = new Vector3(0, -1, 0).applyQuaternion(turn ?? new Quaternion());
      const way = new Vector3(target.x, target.y + 1.1, target.z).sub(palm).normalize();
      expect(palmward.dot(way)).toBeGreaterThan(0.6);
    }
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
      expect(wander(tips.map((all) => all[i])), name).toBeLessThan(0.18);
      for (const all of tips) expect(Math.abs(all[i]?.y ?? Infinity), name).toBeLessThan(0.06);
    });
  });

  it('is thrown away by Force, not through the head, and comes back', () => {
    const { guardian } = awake();
    const hovers = placeOf(guardian, 'palm_l');
    run(guardian, hand('stuck', { length: 4 }), undefined, { to: 2 });
    let furthest = 0;
    const turns: Quaternion[] = [];
    run(guardian, hand('thrown', { length: 4 }), () => {
      const palm = placeOf(guardian, 'palm_l');
      furthest = Math.max(furthest, palm.distanceTo(new Vector3(TARGET.x, 0, TARGET.z)));
      expect(Math.hypot(palm.x, palm.z)).toBeLessThan(8);
      expect(Math.hypot(palm.x, palm.z)).toBeGreaterThan(3.4);
      const bone = guardian.root.getObjectByName('palm_l');
      turns.push(bone?.getWorldQuaternion(new Quaternion()) ?? new Quaternion());
    });
    expect(furthest).toBeGreaterThan(5);
    const tumbled = turns.reduce((sum, now, i) => sum + now.angleTo(turns[i - 1] ?? now), 0);
    expect(tumbled).toBeGreaterThan(2 * Math.PI);
    expect(placeOf(guardian, 'palm_l').distanceTo(hovers)).toBeLessThan(0.7);
  });

  const ways = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => (i * Math.PI) / 4);

  it.each(ways)('follows a push to %s radians at first, then goes round the head', (angle) => {
    const push = { x: Math.sin(angle), z: Math.cos(angle) };
    for (const side of [0, 1]) {
      for (const away of [5, 7, 9]) {
        const { guardian } = awake();
        const stones = new Stones(guardian);
        const target = { x: 0, y: 0, z: -away };
        const only = (state: HandState): GuardianState => ({
          ...fight(HOVER, { looksAt: target }),
          hands: side === 0 ? [state, HOVER] : [HOVER, state],
        });
        const names = side === 0 ? LEFT : HANDS.slice(LEFT.length);
        const palm = (): Vector3 => placeOf(guardian, names[0] ?? '').setY(0);
        const [slam, stuck] = [hand('slam', { target, length: 1.2 }), hand('stuck', { target })];
        for (let t = 0; t <= 1.2; t += FRAME) show(guardian, FRAME, only({ ...slam, seconds: t }));
        for (let t = 0; t <= 1; t += FRAME) show(guardian, FRAME, only({ ...stuck, seconds: t }));
        const from = palm();
        const toHead = from.clone().normalize().negate();
        for (let t = FRAME; t <= 4; t += FRAME) {
          show(guardian, FRAME, only(hand('thrown', { length: 4, seconds: t, push })));
          const gone = palm().sub(from);
          const along = gone.x * push.x + gone.z * push.z;
          const what = `hand ${side} at ${away} m after ${t.toFixed(2)} s`;
          // Up to a third of the flight. Only the head itself may turn it aside or stop it.
          if (t > 0.05 && t < 0.4) {
            const intoHead = toHead.x * push.x + toHead.z * push.z > 0.5 && away < 6;
            expect(along / gone.length(), what).toBeGreaterThan(intoHead ? 0.9 : 0.99);
            if (t > 0.2 && !intoHead) expect(along, what).toBeGreaterThan(1);
          }
          if (Math.round(t / FRAME) % 4 === 0) {
            const depth = stones.depth(names, [...NECK, 'head', 'jaw', 'ear_l', 'ear_r']);
            expect(depth, what).toBeLessThan(0.03);
          }
        }
      }
    }
  });

  it('is thrown the way in which Force pushes it', () => {
    const [left, right] = [-1, 1].map((x) => {
      const { guardian } = awake();
      run(guardian, hand('stuck', { length: 4 }), undefined, { to: 2 });
      const thrown = hand('thrown', { length: 4, push: { x: 3 * x, z: 0 } });
      run(guardian, thrown, undefined, { to: 0.4 });
      return placeOf(guardian, 'palm_l').x;
    });
    expect((right ?? 0) - (left ?? 0)).toBeGreaterThan(2);
  });

  it('draws its claws out of the floor little by little when it gets free by itself', () => {
    for (const share of [0.3, 0.6, 1]) {
      for (const next of [HOVER, hand('slam', { phase: 'recover', length: 1.3 })]) {
        const { guardian } = awake();
        const stones = new Stones(guardian);
        run(guardian, hand('slam', { length: 1.2 }));
        run(guardian, hand('stuck', { length: 4 }), undefined, { to: 4 * share });
        const before = LEFT.flatMap((name) => stones.outermost(name));
        show(guardian, FRAME, fight({ ...next, seconds: FRAME }));
        const after = LEFT.flatMap((name) => stones.outermost(name));
        const moved = after.map((corner, i) => corner.distanceTo(before[i] ?? corner));
        expect(Math.max(...moved), `${next.act} after ${share}`).toBeLessThan(0.12);
      }
    }
  });
});

describe('no jumps', () => {
  type At = (seconds: number) => GuardianState;
  const inFight =
    (state: HandState): At =>
    (seconds) =>
      fight({ ...state, seconds: state.act === 'hover' ? 5 + seconds : seconds });
  const ofHead =
    (phase: GuardianState['phase'], length: number): At =>
    (seconds) =>
      fight(HOVER, { phase, length, seconds });
  const acts: readonly (readonly [string, number, At])[] = [
    ['sleep', 2, ofHead('idle', 0)],
    ['waking', 3, ofHead('notice', 3)],
    ['hover', 2, inFight(HOVER)],
    ...(['slam', 'sweep', 'volley'] as const).flatMap((act) =>
      (['windup', 'strike', 'recover'] as const).map((phase) => {
        const length = LENGTHS[act][phase];
        return [`${act} ${phase}`, length, inFight(hand(act, { phase, length }))] as const;
      }),
    ),
    ['stuck', 4, inFight(hand('stuck', { length: 4 }))],
    ['thrown', 4, inFight(hand('thrown', { length: 4, push: { x: 1, z: 1 } }))],
    ['death', 4, ofHead('dead', 4)],
  ];
  /** So short a time that nothing gets far in it: whatever moves has jumped. */
  const MOMENT = 1e-4;
  const JUMP = 0.009;
  /** Force hits it: that is a blow. */
  const HIT = 0.02;
  const ALL = BONE_NAMES.filter((name) => !FLAMES.includes(name));
  const corners = (stones: Stones): Vector3[] => ALL.flatMap((name) => stones.outermost(name));

  it.each(acts.slice(0, -1))(
    'of any drawn corner, whatever comes after %s, at any moment of it',
    (_, length, first) => {
      for (const share of [0.15, 0.55, 0.97]) {
        for (const [name, , second] of acts) {
          const { guardian } = awake();
          const stones = new Stones(guardian);
          const pictures = Math.round((share * length) / FRAME);
          for (let i = 0; i <= pictures; i++) show(guardian, i ? FRAME : 0, first(i * FRAME));
          const before = corners(stones);
          show(guardian, MOMENT, second(MOMENT));
          corners(stones).forEach((corner, i) => {
            const moved = corner.distanceTo(before[i] ?? new Vector3(Infinity));
            const what = ALL[Math.floor(i / (before.length / ALL.length))];
            expect(moved, `${what} at ${share}, then ${name}`).toBeLessThan(
              name === 'thrown' ? HIT : JUMP,
            );
          });
        }
      }
    },
    60_000,
  );

  it('when the rules change the length or the target of a blow on its way', () => {
    for (const change of [{ length: 0.9 }, { target: { x: 0.8, y: 0, z: -6 } }]) {
      const { guardian } = awake();
      const stones = new Stones(guardian);
      const slam = hand('slam', { length: 1.2 });
      run(guardian, slam, undefined, { to: 0.5 });
      const before = corners(stones);
      const changed = { ...slam, ...change };
      show(guardian, MOMENT, fight({ ...changed, seconds: 0.5 }));
      corners(stones).forEach((corner, i) => {
        expect(corner.distanceTo(before[i] ?? new Vector3(Infinity))).toBeLessThan(JUMP);
      });
      // And it still lands in time, where it should.
      run(guardian, changed, undefined, { from: 0.5 });
      const palm = placeOf(guardian, 'palm_l');
      const { target } = changed;
      if (!target) throw new Error('the blow has no target');
      expect(palm.y).toBeLessThan(0.3);
      expect(Math.hypot(palm.x - target.x, palm.z - target.z)).toBeLessThan(0.5);
    }
  });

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
    const FASTEST = 45;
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
        expect(slow?.[i]?.distanceTo(other), `${state.act}, ${name}`).toBeLessThan(0.08);
      });
    }
  });

  it('survives a long pause and pictures without time', () => {
    const { guardian } = awake();
    for (const seconds of [0, 0, 3, 0, FRAME])
      show(guardian, seconds, fight(hand('slam', { seconds: 0.5 })));
    for (const name of BONE_NAMES) expect(placeOf(guardian, name).length(), name).toBeLessThan(11);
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
    run(guardian, HOVER, () => angles.push(ahead()), { from: 2, to: 8, more: { looksAt: look } });
    const there = Math.atan2(5, -4);
    expect(angles[6]).toBeLessThan(0.15);
    expect(Math.abs((angles.at(-1) ?? 0) - there)).toBeLessThan(0.05);
    // One at each side of the way to the player, neither before its face.
    for (const side of ['l', 'r']) {
      const { x, z } = placeOf(guardian, `palm_${side}`);
      const off = Math.atan2(x, -z) - there;
      expect(Math.abs(Math.atan2(Math.sin(off), Math.cos(off)))).toBeGreaterThan(0.7);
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
    expect(bare['cheek']?.distanceTo(whole['cheek'] ?? new Vector3())).toBeGreaterThan(0.4);
    const out = (all: Record<string, Vector3>): number =>
      (all['crack']?.z ?? 0) - (all['cheek']?.z ?? 0);
    expect(out(worn) - out(whole)).toBeGreaterThan(0.055);
  });

  it('sleeps with its lids shut and looks out of open eyes in the fight', () => {
    const open = (state: GuardianState): number => {
      const { guardian } = newGuardian();
      for (let t = 0; t < 2; t += FRAME) show(guardian, FRAME, { ...state, seconds: t });
      const lids = ['lid_l', 'lid_r'].map((name) => {
        const [now, rest] = [guardian.root, body].map((root) => {
          const [lid, skull] = [root.getObjectByName(name), root.getObjectByName('head')];
          return skull?.worldToLocal(lid?.getWorldPosition(new Vector3()) ?? new Vector3()).y ?? 0;
        });
        return (now ?? 0) - (rest ?? 0);
      });
      return Math.min(...lids);
    };
    body.updateMatrixWorld(true);
    expect(open({ ...fight(HOVER), phase: 'idle' })).toBeLessThan(0.01);
    // As far as its sockets are high.
    expect(open(fight(HOVER))).toBeGreaterThan(0.5);
    expect(open(fight(hand('volley', { phase: 'recover' })))).toBeGreaterThan(0.5);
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
          expect(high, name).toBeLessThan(0.6);
        }
        lies[0]?.forEach((place, i) => {
          expect(place.distanceTo(lies.at(-1)?.[i] ?? new Vector3(Infinity))).toBeLessThan(0.03);
        });
        // Its head has come down on its neck and leans, and a plate of the mask is on the floor.
        expect(stones.heights('mask_r')[1]).toBeLessThan(1.1);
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

describe('its hands on their way', () => {
  const HEAD = [...NECK, 'head', 'jaw', 'ear_l', 'ear_r'];
  const RIGHT = HANDS.slice(LEFT.length);

  /** All blows of both hands against a player who runs round the head. */
  function deepest(away: number, turns: number): { readonly head: number; readonly hands: number } {
    const { guardian } = newGuardian();
    const stones = new Stones(guardian);
    const step = 1 / 30;
    let [time, head, hands] = [0, 0, 0];
    const player = (): { x: number; y: number; z: number } => {
      const angle = turns * time;
      return { x: away * Math.sin(angle), y: 0, z: -away * Math.cos(angle) };
    };
    const see = (left: HandState, right: HandState): void => {
      show(guardian, step, { ...fight(left), hands: [left, right], looksAt: player() });
      time += step;
      head = Math.max(head, stones.depth([...LEFT, ...RIGHT], HEAD));
      hands = Math.max(hands, stones.depth(LEFT, RIGHT));
    };
    while (time < 2) see({ ...HOVER, seconds: time }, { ...HOVER, seconds: time });
    for (const act of ['slam', 'sweep', 'volley'] as const) {
      for (const side of [0, 1]) {
        const target = player();
        for (const phase of ['windup', 'strike', 'recover'] as const) {
          const length = LENGTHS[act][phase];
          for (let i = 1; i <= Math.round(length / step); i++) {
            const aim = act === 'volley' ? player() : target;
            const blow = hand(act, { phase, length, seconds: i * step, target: aim });
            const waits = { ...HOVER, seconds: time };
            see(side === 0 ? blow : waits, side === 0 ? waits : blow);
          }
        }
      }
    }
    return { head, hands };
  }

  it.each([
    [5, 0],
    [5, 0.9],
    [5, -0.9],
    [7, 0.7],
    [7, -0.7],
    [9, 0],
    [9, 0.5],
  ])(
    'go round the head and past each other, with a player at %s m who turns by %s',
    (away, turns) => {
      const { head, hands } = deepest(away, turns);
      expect(head).toBeLessThan(0.03);
      expect(hands).toBeLessThan(0.03);
    },
    60_000,
  );

  it('go round it as well when they are thrown and the head has turned meanwhile', () => {
    for (const turns of [-1, -0.5, 0, 0.5, 1]) {
      const { guardian } = awake();
      const stones = new Stones(guardian);
      const player = (time: number): { x: number; y: number; z: number } => ({
        ...{ x: 7 * Math.sin(turns * time), y: 0, z: -7 * Math.cos(turns * time) },
      });
      const target = player(0);
      let time = 0;
      for (const [act, length] of [
        ['slam', 1.2],
        ['stuck', 2.4],
        ['thrown', 4],
      ] as const) {
        for (let t = FRAME; t <= length; t += 2 * FRAME) {
          time += 2 * FRAME;
          const more = { looksAt: player(time), exposed: act === 'thrown' };
          show(guardian, 2 * FRAME, fight(hand(act, { length, seconds: t, target }), more));
          expect(stones.depth(LEFT, HEAD), `${act} at ${t.toFixed(2)}`).toBeLessThan(0.03);
        }
      }
    }
  }, 60_000);

  it('have room beside each other when they slam at once', () => {
    for (const away of [5, 9]) {
      const { guardian } = awake();
      const stones = new Stones(guardian);
      const both = (more: Partial<HandState>): GuardianState => ({
        ...fight(HOVER),
        // The left hand of somebody who looks at the player is at the player's right.
        hands: [-1, 1].map((x) =>
          hand('slam', { ...more, target: { x: (x * COVERS.slam.apart) / 2, y: 0, z: -away } }),
        ) as [HandState, HandState],
      });
      for (const phase of ['windup', 'strike', 'recover'] as const) {
        const length = LENGTHS.slam[phase];
        for (let t = FRAME; t <= length; t += FRAME) {
          show(guardian, FRAME, both({ phase, length, seconds: t }));
          const where = `${phase} at ${t.toFixed(2)} s`;
          expect(stones.depth(LEFT, RIGHT), where).toBeLessThan(0.02);
        }
      }
    }
  });

  const distances = [TARGETS.nearest, 6, 8, TARGETS.farthest];

  it.each(distances)('are never faster on the way to a blow at %s m than in it', (away) => {
    for (const act of ['slam', 'sweep'] as const) {
      const { guardian } = awake();
      const target = { x: 0, y: 0, z: -away };
      let last = placeOf(guardian, 'palm_l');
      const fastest = { way: 0, blow: 0 };
      for (const phase of ['windup', 'strike'] as const) {
        const length = LENGTHS[act][phase];
        run(guardian, hand(act, { phase, length, target }), (seconds) => {
          const now = placeOf(guardian, 'palm_l');
          const speed = now.distanceTo(last) / FRAME;
          last = now;
          // A slam strikes at the end of its wind-up.
          const strikes = act === 'slam' ? seconds > length - 0.24 : phase === 'strike';
          const which = strikes ? 'blow' : 'way';
          fastest[which] = Math.max(fastest[which], speed);
        });
      }
      expect(fastest.way, act).toBeLessThan(fastest.blow);
    }
  });

  /** The camera of the game: behind the player, over the right shoulder, straight ahead. */
  function cameraAt(away: number): PerspectiveCamera {
    const camera = new PerspectiveCamera(60, 16 / 9, 0.1, 100);
    camera.position.set(-0.6, 1.5, -away - 4.5);
    camera.rotation.set(0.03, Math.PI, 0, 'YXZ');
    camera.updateMatrixWorld(true);
    return camera;
  }

  describe.each([4.5, 5, 6, 7.5, 9])(
    'leave a player at %s m the sight of both red eyes',
    (away) => {
      const target = { x: 0, y: 0, z: -away };
      const beside = (x: number): HandState['target'] => ({ ...target, x: (x * APART) / 2 });
      const APART = COVERS.slam.apart;
      const blow = (act: HandAct): HandState => hand(act, { target });
      it.each([
        ['a left slam', blow('slam'), HOVER],
        ['a right slam', HOVER, blow('slam')],
        ['two slams', hand('slam', { target: beside(-1) }), hand('slam', { target: beside(1) })],
        ['a left sweep', blow('sweep'), HOVER],
        ['a right sweep', HOVER, blow('sweep')],
        ['a left volley', blow('volley'), HOVER],
        ['a right volley', HOVER, blow('volley')],
      ] as const)('while %s winds up', (_, left, right) => {
        const { guardian } = awake();
        const stones = new Stones(guardian);
        const { position } = cameraAt(away);
        const length =
          LENGTHS[left === HOVER ? (right.act as 'slam') : (left.act as 'slam')].windup;
        for (let t = FRAME; t < length + 1e-6; t += FRAME) {
          const at = (state: HandState): HandState => ({ ...state, length, seconds: t });
          const hands = [left, right].map((state) => (state === HOVER ? HOVER : at(state)));
          const state = fight(HOVER, { looksAt: target });
          show(guardian, FRAME, { ...state, hands: hands as [HandState, HandState] });
          const hidden = Math.max(...stones.hidden(position, HANDS));
          expect(hidden, `at ${t.toFixed(2)} s`).toBeLessThan(0.15);
          // Nor does its own fire wash the palm out, which would outshine them.
          for (const name of ['palm_l', 'palm_r']) {
            const [glow] = guardian.glows;
            const lit =
              (glow?.intensity ?? 0) / (glow?.at.distanceToSquared(placeOf(guardian, name)) ?? 1);
            expect(lit, `${name} at ${t.toFixed(2)} s`).toBeLessThan(15);
          }
        }
      });
    },
  );

  it.each([5, 7, 9])('are seen by a player at %s m while a blow winds up', (away) => {
    const camera = cameraAt(away);
    const sees = new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    const target = { x: 0, y: 0, z: -away };
    for (const act of ['slam', 'sweep', 'volley'] as const) {
      for (const side of [0, 1]) {
        const { guardian } = awake();
        const stones = new Stones(guardian);
        const length = LENGTHS[act].windup;
        for (let t = FRAME; t <= length; t += FRAME) {
          const blow = hand(act, { length, seconds: t, target });
          const state = fight(HOVER, { looksAt: target });
          show(guardian, FRAME, { ...state, hands: side === 0 ? [blow, HOVER] : [HOVER, blow] });
          const all = (side === 0 ? LEFT : RIGHT).flatMap((name) => stones.outermost(name));
          const outside = all.filter((corner) => {
            const { x, y } = corner.applyMatrix4(sees);
            return Math.abs(x) > 1 || Math.abs(y) > 1;
          });
          const share = outside.length / all.length;
          expect(share, `${act} at ${t.toFixed(2)} s, hand ${side}`).toBeLessThan(0.1);
        }
      }
    }
  });
});

describe('its fire', () => {
  const at = (more: Partial<GuardianState>): GuardianState => fight(HOVER, more);
  const light = (guardian: Guardian): number => guardian.glows[0]?.intensity ?? 0;

  it('is dead while it sleeps, catches when it wakes, and goes out when it dies', () => {
    const { guardian, fire, edge } = newGuardian();
    for (let t = 0; t < 1; t += FRAME) show(guardian, FRAME, at({ phase: 'idle', seconds: t }));
    expect(guardian.glows).toHaveLength(0);
    expect(fire.r).toBe(0);
    const plain = edge.r;
    const waking: number[] = [];
    for (let t = 0; t <= 3; t += FRAME) {
      show(guardian, FRAME, at({ phase: 'notice', seconds: t, length: 3 }));
      waking.push(light(guardian));
    }
    expect(Math.max(...waking.slice(0, 50))).toBeLessThan(2);
    expect(waking.at(-1)).toBeGreaterThan(30);
    expect(guardian.glows).toHaveLength(1);
    expect(guardian.glows[0]?.colour.getHexString().toUpperCase()).toBe(PALETTE.fire.slice(1));
    expect(fire.g).toBeGreaterThan(1);
    expect(edge.r).toBeGreaterThan(2 * plain);
    for (let t = 0; t <= 4; t += FRAME) {
      show(guardian, FRAME, at({ phase: 'dead', seconds: t, length: 4 }));
    }
    expect(guardian.glows).toHaveLength(0);
    expect(fire.r).toBeLessThan(0.01);
  });

  it('flares up when a blow lands, and burns brighter while the head is open', () => {
    const { guardian } = awake();
    const calm = light(guardian);
    run(guardian, hand('slam', { length: 1.2 }));
    show(guardian, FRAME, fight(hand('slam', { phase: 'strike', length: 0.3, seconds: FRAME })));
    expect(light(guardian)).toBeGreaterThan(1.6 * calm);
    run(guardian, HOVER, undefined, { to: 2 });
    expect(light(guardian)).toBeLessThan(1.2 * calm);
    run(guardian, HOVER, undefined, { to: 1, more: { exposed: true } });
    expect(light(guardian)).toBeGreaterThan(1.25 * calm);
  });

  it('lights the face from the front, wherever it stands and looks', () => {
    const { guardian } = newGuardian();
    guardian.root.position.set(4, 1, 2);
    const state = fight(HOVER, { x: 4, y: 1, z: 2, yaw: 0.8 });
    const look = { x: 4 - 7 * Math.sin(0.8), y: 1, z: 2 - 7 * Math.cos(0.8) };
    for (let t = 0; t < 3; t += FRAME) show(guardian, FRAME, { ...state, looksAt: look });
    const at = guardian.glows[0]?.at ?? new Vector3();
    const way = new Vector3(look.x - 4, 0, look.z - 2).normalize();
    expect(new Vector3(at.x - 4, 0, at.z - 2).dot(way)).toBeGreaterThan(2.9);
    expect(at.y).toBeGreaterThan(1.5);
  });

  it('is drawn by the material of this body only', () => {
    const material = skinOf(guardianFrom(body, createSharedUniforms())).material;
    if (!(material instanceof MeshLambertMaterial)) throw new Error('Another material');
    const { vertexShader, fragmentShader } = ShaderLib.lambert;
    const compile = (text: string): WebGLProgramParametersWithUniforms => {
      const shader = { uniforms: {}, vertexShader, fragmentShader: text };
      const made = shader as WebGLProgramParametersWithUniforms;
      // It does not look at the second one.
      material.onBeforeCompile(made, undefined as never);
      return made;
    };
    const { uniforms, fragmentShader: text } = compile(fragmentShader);
    for (const name of ['spellColour', 'fireColour', 'edgeColour', 'floorColour']) {
      expect(uniforms[name]?.value, name).toBeInstanceOf(Color);
      expect(text.split(name).length, name).toBeGreaterThan(2);
    }
    expect(material.customProgramCacheKey()).not.toBe('world');
    // If the material of the world changes, this says so instead of drawing something else.
    expect(() => compile('void main() {}')).toThrow('any more');
  });
});

it('keeps what the rules have to agree with in a file that needs nothing else', async () => {
  const text = await readFile('render/characters/guardian/blows.ts', 'utf8');
  expect(text).not.toMatch(/^import|\bimport\(/m);
  expect(text).not.toMatch(/Math\.random|Date|performance/);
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
