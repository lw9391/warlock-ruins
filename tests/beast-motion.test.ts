import { Color, Vector3 } from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { describe, expect, it } from 'vitest';
import { MONSTERS } from '../game/monsters.ts';
import { Beast } from '../render/characters/beast/beast.ts';
import { gaitAt, LEGS } from '../render/characters/beast/gait.ts';
import { TOES } from '../render/characters/beast/leg.ts';
import { beastFrom } from '../render/characters/beast/load.ts';
import type { BeastPhase, BeastState } from '../render/characters/beast/posture.ts';
import { BONE_NAMES } from '../render/characters/beast/rig.ts';
import { createSharedUniforms } from '../render/material.ts';
import { FIGHT, HOP, Play, SCENES, type Part, type Scene } from '../tools/beast-strips/scenes.ts';
import { placeOf, realJaguar, show, skinOf } from './real-beast.ts';

const body = await realJaguar();
const FRAME = 1 / 60;
const RATES = [30, 60, 144] as const;
const PAWS = ['fingers_l', 'fingers_r', 'toes_l', 'toes_r'] as const;

/** The colour of the eyes is handed to the animal, so a test can keep it. */
function newBeast(): { readonly beast: Beast; readonly eyes: Color } {
  const eyes = new Color();
  const beast = new Beast(clone(body), eyes, [], () => newBeast().beast);
  return { beast, eyes };
}
const animal = (): Beast => beastFrom(body, createSharedUniforms());
const going = (speed: number, turn = 0, length = 4): Part => ({
  phase: 'approach',
  length,
  speed,
  change: 0.4,
  turn,
});
const scene = (name: string, ...parts: Part[]): Scene => ({ name, parts, every: 1 });

/** Plays a scene, and calls `see` after each picture. */
function play(
  beast: Beast,
  { parts }: Scene,
  rate: number,
  see: (state: BeastState, before: BeastState, time: number) => void,
): void {
  const story = new Play({ name: '', parts, every: 1 });
  show(beast, 0, story.state);
  // Asked anew each time: the story ends while it advances.
  const goesOn = (): boolean => {
    story.advance(1 / rate);
    return !story.over;
  };
  let before = story.state;
  while (goesOn()) {
    show(beast, 1 / rate, story.state);
    see(story.state, before, story.time);
    before = story.state;
  }
}

/** The point of the toes in the world, from the bone that really carries it. */
function tipOf(beast: Beast, rest: readonly Vector3[], leg: number): Vector3 {
  const bone = beast.root.getObjectByName(PAWS[leg] ?? '');
  const tip = rest[leg];
  if (!bone || !tip) throw new Error('No paw');
  return bone.localToWorld(tip.clone());
}
/** Below the joints of the toes, and as far ahead of them as in the code of the legs. */
function restTips(): Vector3[] {
  body.updateMatrixWorld(true);
  return PAWS.map((name) => {
    const { y } = body.getObjectByName(name)?.getWorldPosition(new Vector3()) ?? new Vector3();
    return new Vector3(0, -y, TOES);
  });
}

describe('paws', () => {
  /** Metres that the same place of a paw may wander while it carries. */
  const STILL = 0.012;
  /** At 30 pictures a second a leg that is pulled away lifts its paw one long picture late. */
  const stillAt = (rate: number): number => (rate < 60 ? 0.022 : STILL);
  const ways: readonly Scene[] = [
    ...[0.6, 1, 1.6, 2.2, 2.9, 3.8, 5.5].map((speed) => scene(`${speed} m/s`, going(speed))),
    scene('a slow circle', going(2, 0.6)),
    scene('a tight curve', going(5.5, 1.6)),
    scene('speeding up and down', going(1), { ...going(5.5), change: 1.5 }, going(0.8)),
  ];

  it.each(ways)('do not slide while they carry: $name', (way) => {
    for (const rate of RATES) {
      const beast = animal();
      const rest = restTips();
      const since: (Vector3 | undefined)[] = [];
      let steps = 0;
      play(beast, way, rate, () => {
        beast.paws.forEach(({ carries }, leg) => {
          const tip = tipOf(beast, rest, leg);
          const from = since[leg];
          if (!carries) since[leg] = undefined;
          else if (!from) {
            since[leg] = tip;
            steps++;
          } else {
            const where = `${LEGS[leg] ?? ''} at ${rate} pictures a second`;
            expect(Math.hypot(tip.x - from.x, tip.z - from.z), where).toBeLessThan(stillAt(rate));
            expect(Math.abs(tip.y), where).toBeLessThan(stillAt(rate));
          }
        });
      });
      expect(steps).toBeGreaterThan(12);
    }
  });

  it('step instead of being dragged round when it turns on the spot', () => {
    const beast = animal();
    const rest = restTips();
    const from: (Vector3 | undefined)[] = [];
    const lifted = [0, 0, 0, 0];
    play(beast, scene('spin', { phase: 'idle', length: 4, turn: 1.8 }), 60, () => {
      beast.paws.forEach(({ carries }, leg) => {
        const tip = tipOf(beast, rest, leg);
        const before = from[leg];
        from[leg] = carries ? tip : undefined;
        if (!carries) lifted[leg] = (lifted[leg] ?? 0) + 1;
        else if (before) expect(tip.distanceTo(before)).toBeLessThan(STILL);
      });
    });
    expect(Math.min(...lifted)).toBeGreaterThan(5);
  });

  /** When each paw lands and how long it carries, over some cycles at one speed. */
  function footfalls(speed: number): {
    order: string[];
    /** The front paw that lands closest in time to the left hind one. */
    withHind: string;
    duty: number[];
    inTheAir: number;
  } {
    const beast = animal();
    const landings: { readonly name: string; readonly time: number }[] = [];
    const duty = [0, 0, 0, 0];
    let [pictures, inTheAir] = [0, 0];
    let before: boolean[] = [];
    const settled = 2;
    play(beast, scene('', { phase: 'approach', length: 8, speed }), 240, (_, __, time) => {
      const now = beast.paws.map(({ carries }) => carries);
      if (time > settled) {
        now.forEach((carries, leg) => {
          if (carries && !before[leg]) landings.push({ name: LEGS[leg] ?? '', time });
          if (carries) duty[leg] = (duty[leg] ?? 0) + 1;
        });
        pictures++;
        if (!now.includes(true)) inTheAir++;
      }
      before = now;
    });
    const first = landings.findIndex(({ name }, i) => i > 3 && name === 'hind_l');
    const hind = landings[first]?.time ?? 0;
    const near = landings
      .filter(({ name }) => name.startsWith('front'))
      .sort((a, b) => Math.abs(a.time - hind) - Math.abs(b.time - hind));
    return {
      order: landings.slice(first, first + 4).map(({ name }) => name),
      withHind: near[0]?.name ?? '',
      duty: duty.map((n) => n / pictures),
      inTheAir: inTheAir / pictures,
    };
  }

  it('walk like a cat: hind, then the front one of the same side, never fewer than two', () => {
    const { order, duty, inTheAir } = footfalls(1);
    expect(order).toEqual(['hind_l', 'front_l', 'hind_r', 'front_r']);
    for (const share of duty) expect(share).toBeGreaterThan(0.6);
    expect(inTheAir).toBe(0);
  });

  it('trot in diagonal pairs', () => {
    const { withHind, duty } = footfalls(2.9);
    expect(withHind).toBe('front_r');
    for (const share of duty) {
      expect(share).toBeGreaterThan(0.38);
      expect(share).toBeLessThan(0.52);
    }
  });

  it('gallop: both hind paws, both front paws, and moments with none on the ground', () => {
    const { order, duty, inTheAir } = footfalls(5.5);
    expect(order).toEqual(['hind_l', 'hind_r', 'front_r', 'front_l']);
    for (const share of duty) expect(share).toBeLessThan(0.33);
    expect(inTheAir).toBeGreaterThan(0.1);
  });

  it('take longer and quicker steps the faster it goes', () => {
    const gaits = [0.5, 1, 2, 3, 4, 5.5, 7].map(gaitAt);
    gaits.slice(1).forEach((gait, i) => {
      const before = gaits[i];
      expect(gait.stride).toBeGreaterThan(before?.stride ?? Infinity);
      expect(gait.pace).toBeGreaterThan(before?.pace ?? Infinity);
      expect(gait.walk + gait.trot + gait.gallop).toBeCloseTo(1);
    });
  });
});

describe('no jumps', () => {
  /**
   * How much faster than before a bone may move from one picture to the next, in metres per second,
   * besides what the root itself does. Front paws that are thrown into the leap come close to it,
   * and at 30 pictures a second they need only two. The leap and the hop take a third of a second or
   * less, so there the paws are thrown harder. A jump of 14 cm would be over it, in a leap 20 cm.
   */
  const JERK_MOST = 19;
  const THROWN: Partial<Record<BeastPhase, number>> = { strike: 30, dodge: 22 };
  const jerkAt = (rate: number, phase: BeastPhase): number =>
    (THROWN[phase] ?? JERK_MOST) + (rate < 60 ? 10 : 0);

  // The changes that a fight can ask for: every phase after every other, at any moment of the gait.
  const phases: readonly Part[] = [
    { phase: 'idle', length: 0.7 },
    { phase: 'notice', length: 0.6 },
    { phase: 'approach', length: 0.83, speed: 5.5 },
    { phase: 'windup', length: 25 / 60 },
    { phase: 'strike', length: 16 / 60, speed: 5 / (16 / 60) },
    { phase: 'dodge', length: 20 / 60 },
    { phase: 'dodge', length: 20 / 60, way: 0.3 },
    { phase: 'recover', length: 0.7 },
    { phase: 'stagger', length: 0.8 },
    { phase: 'approach', length: 1.07, speed: 1.8, turn: 1 },
  ];
  const everyChange = scene(
    'every phase after every other',
    ...phases.flatMap((first) => phases.flatMap((second) => [first, second])),
  );

  it.each([FIGHT, everyChange, ...SCENES.filter(({ name }) => name.startsWith('dead'))])(
    '$name',
    (story) => {
      for (const rate of RATES) {
        const beast = animal();
        const last = BONE_NAMES.map((name) => placeOf(beast, name));
        const speeds = BONE_NAMES.map(() => new Vector3());
        let started = false;
        play(beast, story, rate, (state, before, time) => {
          const root = Math.abs(state.speed - before.speed);
          BONE_NAMES.forEach((name, i) => {
            const place = placeOf(beast, name);
            const speed = place
              .clone()
              .sub(last[i] ?? place)
              .multiplyScalar(rate);
            const jerk = speed.distanceTo(speeds[i] ?? speed) - root;
            if (started) {
              const where = `${name}, ${before.phase} to ${state.phase} at ${time.toFixed(3)} s, ${rate}/s`;
              expect(jerk, where).toBeLessThan(jerkAt(rate, state.phase));
            }
            last[i] = place;
            speeds[i] = speed;
          });
          started = true;
        });
      }
    },
    60_000,
  );

  /** Seconds after which two animals are compared: in the middle of a windup. */
  const LOOK_AT = 1.4;

  it('looks the same at any frame rate', () => {
    const [slow, quick] = [30, 120].map((rate) => {
      const beast = animal();
      const places: Vector3[] = [];
      play(
        beast,
        scene('', { phase: 'idle', length: 1 }, { phase: 'windup', length: 0.5 }),
        rate,
        (_, __, time) => {
          if (Math.abs(time - LOOK_AT) > 1e-6) return;
          places.push(...BONE_NAMES.map((name) => placeOf(beast, name)));
        },
      );
      return places;
    });
    expect(slow).toHaveLength(BONE_NAMES.length);
    BONE_NAMES.forEach((name, i) => {
      const other = quick?.[i] ?? new Vector3(Infinity);
      expect(slow?.[i]?.distanceTo(other), name).toBeLessThan(0.03);
    });
  });

  it('survives a long pause and pictures without time', () => {
    const { beast } = newBeast();
    const state: BeastState = { phase: 'approach', seconds: 1, length: 1, speed: 5.5, yaw: 0 };
    for (const seconds of [0, 0, 3, 0, FRAME]) show(beast, seconds, state);
    for (const name of BONE_NAMES) {
      const { x, y, z } = placeOf(beast, name);
      expect(Math.hypot(x, y, z), name).toBeLessThan(2);
    }
  });
});

describe('the windup', () => {
  // DESIGN: the jaguar is danger only when it can be seen coming.
  /** Seconds after which it has to be clear, and the share of a very short windup. */
  const CLEAR = { seconds: 0.25, share: 0.5 };

  it.each([0.3, 0.5, 0.9])('is clear to the end when it takes %s s', (length) => {
    for (const speed of [0, 1.8, 5.5]) {
      const { beast, eyes } = newBeast();
      const standing = placeOf(beast, 'chest').y;
      let seen = 0;
      play(
        beast,
        scene('', going(speed, 0, 1.3), { phase: 'windup', length }),
        60,
        ({ phase, seconds }) => {
          if (phase !== 'windup') {
            expect(eyes.r).toBe(0);
            return;
          }
          if (seconds > 0.12) expect(eyes.r).toBeGreaterThan(0.3);
          if (seconds < Math.min(CLEAR.seconds, length * CLEAR.share)) return;
          seen++;
          // Low in front, flat between the shoulders, and the tail straight up behind it.
          expect(placeOf(beast, 'chest').y).toBeLessThan(standing - 0.09);
          expect(placeOf(beast, 'tail_5').y).toBeGreaterThan(placeOf(beast, 'tail_1').y + 0.15);
          expect(placeOf(beast, 'head').y).toBeLessThan(0.62);
        },
      );
      expect(seen).toBeGreaterThan(5);
    }
  });

  it('is the only thing that lights the eyes', () => {
    const { beast, eyes } = newBeast();
    let sinceWindup = 1;
    play(beast, FIGHT, 60, ({ phase }) => {
      sinceWindup = phase === 'windup' ? 0 : sinceWindup + FRAME;
      if (sinceWindup > 0.4) expect(eyes.r, phase).toBeLessThan(0.02);
    });
  });
});

describe('the leap and the fall', () => {
  const start = scene('', { phase: 'windup', length: 0.5 });

  it.each([0.35, 0.45, 0.8])('flies and lands on its front paws, in %s s', (length) => {
    const { beast } = newBeast();
    const rest = restTips();
    const heights: number[][] = [];
    const strike: Part = { phase: 'strike', length, speed: 5 / length };
    play(beast, scene('', ...start.parts, strike), 120, ({ phase }) => {
      if (phase !== 'strike') return;
      heights.push(PAWS.map((_, leg) => tipOf(beast, rest, leg).y));
    });
    const at = (share: number): readonly number[] =>
      heights[Math.floor(share * heights.length)] ?? [];
    expect(Math.min(...at(0.5))).toBeGreaterThan(0.15);
    const [left = 1, right = 1, ...hind] = at(0.98);
    expect(Math.max(left, right)).toBeLessThan(0.08);
    expect(Math.min(...hind)).toBeGreaterThan(0.08);
  });

  it('lies on its side when dead, on the ground and not in it, and stays so', () => {
    // However short the rules make it, it is not cut off. They gave it a second, and now 1.6 s.
    const deaths = [0, 5.5].flatMap((speed) => [1, 1.6, 9].map((length) => ({ speed, length })));
    for (const { speed, length } of deaths) {
      const { beast } = newBeast();
      const skin = skinOf(beast);
      const corner = new Vector3();
      const outline = (): readonly [number, number] => {
        skin.skeleton.update();
        const heights = Array.from(
          { length: Math.floor(skin.geometry.getAttribute('position').count / 7) },
          (_, i) => skin.getVertexPosition(i * 7, corner).applyMatrix4(skin.matrixWorld).y,
        );
        return [Math.min(...heights), Math.max(...heights)];
      };
      const places: Vector3[] = [];
      play(beast, scene('', going(speed, 0, 1), { phase: 'dead', length }), 60, (state) => {
        if (state.phase !== 'dead') return;
        if (state.seconds > Math.min(2, length * 0.85) && places.length === 0)
          places.push(placeOf(beast, 'head'));
      });
      const [low, high] = outline();
      expect(low).toBeGreaterThan(-0.035);
      expect(high).toBeLessThan(0.5);
      expect(placeOf(beast, 'head').distanceTo(places[0] ?? new Vector3())).toBeLessThan(0.02);
    }
  });

  it('is pushed to its other side the next time', () => {
    const { beast } = newBeast();
    const sides: number[] = [];
    const parts: Part[] = [1, 2].flatMap(() => [
      { phase: 'idle', length: 1 } as const,
      { phase: 'stagger', length: 0.8 } as const,
    ]);
    play(beast, scene('', ...parts), 60, ({ phase, seconds }) => {
      if (phase === 'stagger' && Math.abs(seconds - 0.25) < FRAME / 2) {
        sides.push(placeOf(beast, 'chest').x);
      }
    });
    const [first = 0, second = 0] = sides;
    expect(Math.abs(first)).toBeGreaterThan(0.1);
    expect(first * second).toBeLessThan(0);
  });
});

describe('the hop out of the way', () => {
  const hop = (way: number): Scene =>
    scene('', going(3, 0, 1), { phase: 'dodge', length: 20 / 60, way });

  it('goes as far and as fast as in the rules', () => {
    const { metres, first, last } = MONSTERS.jaguar.dodge;
    expect(HOP).toEqual({ metres, first, last });
  });

  it.each([1, -1] as const)('leaves the ground and lands on all paws, to side %s', (side) => {
    const { beast } = newBeast();
    const rest = restTips();
    const heights: number[][] = [];
    const leans: number[] = [];
    play(beast, hop((side * Math.PI) / 2), 120, ({ phase }) => {
      if (phase !== 'dodge') return;
      heights.push(PAWS.map((_, leg) => tipOf(beast, rest, leg).y));
      const paws = PAWS.map((_, leg) => beast.root.worldToLocal(tipOf(beast, rest, leg)).x);
      leans.push(placeOf(beast, 'chest').x - paws.reduce((sum, x) => sum + x, 0) / 4);
    });
    const at = (share: number) => heights[Math.floor(share * heights.length)] ?? [];
    expect(Math.min(...at(0.45))).toBeGreaterThan(0.06);
    expect(Math.max(...at(0.98))).toBeLessThan(0.05);
    // At first the body is ahead of its paws, towards where it goes. Left is +x of the root.
    expect((leans[Math.floor(0.15 * leans.length)] ?? 0) * side).toBeGreaterThan(0.05);
  });

  it('springs off the hind paws when it goes ahead, and does not lean over', () => {
    for (const way of [0, 0.3, -0.3]) {
      const { beast } = newBeast();
      const rest = restTips();
      const tips: Vector3[][] = [];
      play(beast, hop(way), 120, ({ phase }) => {
        if (phase !== 'dodge') return;
        tips.push(PAWS.map((_, leg) => beast.root.worldToLocal(tipOf(beast, rest, leg))));
        expect(Math.abs(placeOf(beast, 'chest').x)).toBeLessThan(0.08);
      });
      const early = tips[Math.floor(0.15 * tips.length)] ?? [];
      const height = (legs: readonly number[]) =>
        legs.reduce((sum, leg) => sum + (early[leg]?.y ?? 0), 0) / 2;
      expect(height([0, 1])).toBeGreaterThan(height([2, 3]) + 0.02);
      expect(Math.max(...(tips.at(-1) ?? []).map(({ y }) => y))).toBeLessThan(0.05);
    }
  });

  it('pushes off with paws that stay where they are', () => {
    const { beast } = newBeast();
    const rest = restTips();
    const places: Vector3[] = [];
    const stands: Part = { phase: 'notice', length: 1 };
    const push = scene('', stands, { phase: 'dodge', length: 20 / 60 });
    play(beast, push, 120, ({ phase, seconds }) => {
      // The right front paw, while it pushes the body to the left.
      if (phase === 'dodge' && seconds < 0.034) places.push(tipOf(beast, rest, 1));
    });
    const [first, last] = [places[0], places.at(-1)];
    if (!first || !last) throw new Error('No pictures');
    expect(first.distanceTo(last)).toBeLessThan(0.12);
  });
});

describe('several animals', () => {
  it('share the download but not their bones or their eyes', () => {
    const first = animal();
    const second = first.another();
    const [one, other] = [skinOf(first), skinOf(second)];
    expect(other.geometry).toBe(one.geometry);
    expect(second.textures).toEqual(first.textures);
    expect(other.skeleton).not.toBe(one.skeleton);
    expect(other.skeleton.bones[0]).not.toBe(one.skeleton.bones[0]);
    const before = placeOf(second, 'head');
    const phase: BeastPhase = 'windup';
    show(first, 0.1, { phase, seconds: 0.4, length: 0.5, speed: 0, yaw: 0 });
    expect(placeOf(second, 'head').distanceTo(before)).toBe(0);
  });
});
