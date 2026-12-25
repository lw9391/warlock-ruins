import { Color, Quaternion, Vector3 } from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { describe, expect, it } from 'vitest';
import { BREAKS, deathClock } from '../render/characters/sentinel/collapse.ts';
import { sentinelFrom } from '../render/characters/sentinel/load.ts';
import type { Light } from '../render/characters/sentinel/material.ts';
import type { SentinelState } from '../render/characters/sentinel/posture.ts';
import { BONE_NAMES } from '../render/characters/sentinel/rig.ts';
import { Sentinel } from '../render/characters/sentinel/sentinel.ts';
import { createSharedUniforms } from '../render/material.ts';
import { stonesOf } from '../tools/assets/sentinel/file.ts';
import { FIGHT, Play, SCENES, type Part, type Scene } from '../tools/sentinel-strips/scenes.ts';
import { heights, inWorld, placeOf, realSentinel, show, skinOf } from './real-sentinel.ts';

const body = await realSentinel();
const FRAME = 1 / 60;
const RATES = [30, 60, 144] as const;
const FEET = ['foot_l', 'foot_r'] as const;

/** Its light is handed to it, so a test can keep it. */
function newSentinel(): { readonly sentinel: Sentinel; readonly light: Light } {
  const light: Light = { eyes: new Color(0), core: new Color(0), reach: { value: 0 } };
  return { sentinel: new Sentinel(clone(body), light, [], () => newSentinel().sentinel), light };
}
const statue = (): Sentinel => sentinelFrom(body, createSharedUniforms());
const going = (speed: number, turn = 0, length = 5): Part => ({
  phase: 'approach',
  length,
  speed,
  change: 0.4,
  turn,
});
const WINDUP: Part = { phase: 'windup', length: 0.9 };
const STRIKE: Part = { phase: 'strike', length: 0.35 };
const RECOVER: Part = { phase: 'recover', length: 1.2 };
const STAGGER: Part = { phase: 'stagger', length: 1.2, turn: 6.5, turnFor: 0.45 };
const scene = (name: string, ...parts: Part[]): Scene => ({ name, parts, every: 1 });

/** Plays a scene, and calls `see` after each picture. */
function play(
  sentinel: Sentinel,
  { parts }: Scene,
  rate: number,
  see: (state: SentinelState, before: SentinelState, time: number) => void,
): void {
  const story = new Play({ parts });
  show(sentinel, 0, story.state);
  // Asked anew each time: the story ends while it advances.
  const goesOn = (): boolean => {
    story.advance(1 / rate);
    return !story.over;
  };
  let before = story.state;
  while (goesOn()) {
    show(sentinel, 1 / rate, story.state);
    see(story.state, before, story.time);
    before = story.state;
  }
}

/** Two points at the tips of the toes, which stay down when the heel is raised, at rest. */
const SOLE = [-0.06, 0.06].map((x) => new Vector3(x, 0, 0.372));
/** They are kept as seen from the bone, which is not turned at rest. */
function soles(): Vector3[][] {
  body.updateMatrixWorld(true);
  return FEET.map((name) => {
    const { y = 0 } = body.getObjectByName(name)?.getWorldPosition(new Vector3()) ?? {};
    return SOLE.map((point) => point.clone().setY(-y));
  });
}

describe('feet', () => {
  /** Metres that the same place of a sole may wander while it carries. */
  const STILL = 0.012;
  /** With few pictures in a curve the root goes along corners, and not along the curve. */
  const stillAt = (rate: number): number => (rate < 60 ? 0.016 : STILL);
  const ways: readonly Scene[] = [
    ...[0.3, 0.75, 1.1, 1.5, 2].map((speed) => scene(`${speed} m/s`, going(speed))),
    scene('a curve', going(1.5, 0.7)),
    scene('turning on the spot', { phase: 'approach', length: 5, turn: 1.2 }),
    scene('starting and stopping', going(1.5), { ...going(0), length: 2 }, going(1.5)),
    scene('a slam out of a walk', going(1.5, 0, 2.1), WINDUP, STRIKE, RECOVER, going(1.5), {
      ...STAGGER,
      turn: 0,
    }),
  ];

  it.each(ways)('do not slide while they carry: $name', (way) => {
    for (const rate of RATES) {
      const sentinel = statue();
      const rest = soles();
      const since: (Vector3[] | undefined)[] = [];
      let steps = 0;
      play(sentinel, way, rate, ({ phase, seconds }) => {
        sentinel.feet.forEach(({ carries }, i) => {
          const now = (rest[i] ?? []).map((point) => inWorld(sentinel, FEET[i] ?? '', point));
          const from = since[i];
          if (!carries) since[i] = undefined;
          else if (!from) {
            since[i] = now;
            steps++;
          } else {
            now.forEach((point, k) => {
              const at = from[k] ?? new Vector3(Infinity);
              const where = `${FEET[i] ?? ''} in ${phase} ${seconds.toFixed(2)}, ${rate} a second`;
              expect(Math.hypot(point.x - at.x, point.z - at.z), where).toBeLessThan(stillAt(rate));
              expect(Math.abs(point.y), where).toBeLessThan(stillAt(rate));
            });
          }
        });
      });
      expect(steps).toBeGreaterThan(5);
    }
  });

  it.each([Math.PI, -Math.PI, 2.2, -2.2])(
    'stay on their spot when Force swings it by %s rad, and only grind round on it',
    (angle) => {
      const parts: Part[] = [
        going(0, 0, 1),
        { ...STAGGER, turn: angle / 0.45, turnFor: 0.45 },
        going(0, 0, 0.5),
      ];
      for (const rate of RATES) {
        const sentinel = statue();
        const since: (readonly [spot: Vector3, toe: Vector3] | undefined)[] = [];
        play(sentinel, scene('', ...parts), rate, ({ phase, seconds }) => {
          sentinel.feet.forEach(({ carries, spot }, i) => {
            if (!carries) return void (since[i] = undefined);
            const now = [
              sentinel.root.localToWorld(spot.clone()),
              inWorld(sentinel, FEET[i] ?? '', new Vector3(0, 0, 0.372)),
            ] as const;
            const [at, toe] = (since[i] ??= now);
            const where = `${FEET[i] ?? ''} in ${phase} ${seconds.toFixed(2)}, ${rate} a second`;
            expect(now[0].distanceTo(at), where).toBeLessThan(STILL);
            expect(now[1].distanceTo(toe), where).toBeLessThan(0.27);
          });
        });
      }
    },
  );

  it('are never both in the air, and take turns', () => {
    const sentinel = statue();
    const lifted: number[] = [];
    play(sentinel, scene('', going(1.5, 0.3)), 120, () => {
      const up = sentinel.feet.findIndex(({ carries }) => !carries);
      expect(sentinel.feet.filter(({ carries }) => !carries).length).toBeLessThan(2);
      if (up >= 0 && lifted.at(-1) !== up) lifted.push(up);
    });
    expect(lifted.length).toBeGreaterThan(6);
  });

  it('are lifted only after the weight has gone over to the other one', () => {
    const sentinel = statue();
    let lifts = 0;
    let before = [true, true];
    play(sentinel, scene('', going(1.5, 0, 6)), 120, (_, __, time) => {
      const now = sentinel.feet.map(({ carries }) => carries);
      const up = now.findIndex((carries, i) => !carries && before[i]);
      before = now;
      if (up < 0 || time < 1.5) return;
      lifts++;
      // The left is +X.
      const over = placeOf(sentinel, 'pelvis').x * (up === 0 ? -1 : 1);
      expect(over).toBeGreaterThan(0.02);
    });
    expect(lifts).toBeGreaterThan(5);
  });

  it('do not move while it strikes and while its fist is stuck', () => {
    const sentinel = statue();
    play(sentinel, scene('', going(1.5, 0, 2), WINDUP, STRIKE, RECOVER), 60, (state) => {
      const { phase, seconds } = state;
      const stands =
        (phase === 'strike' && seconds > 0.2) || (phase === 'recover' && seconds < 0.55);
      if (stands)
        expect(
          sentinel.feet.every(({ carries }) => carries),
          phase,
        ).toBe(true);
    });
  });
});

describe('the walk', () => {
  interface Landing {
    readonly time: number;
    readonly foot: number;
  }
  /** At full speed, from when it has found its rhythm: what is seen in every picture. */
  function walk(see: (sentinel: Sentinel, time: number, landings: readonly Landing[]) => void) {
    const sentinel = statue();
    const landings: Landing[] = [];
    let before = [true, true];
    play(sentinel, scene('', going(1.5, 0, 12)), 120, (_, __, time) => {
      const now = sentinel.feet.map(({ carries }) => carries);
      now.forEach((carries, foot) => {
        if (time > 3 && carries && !before[foot]) landings.push({ time, foot });
      });
      before = now;
      if (time > 3) see(sentinel, time, landings);
    });
    return landings;
  }

  it('is slow and uneven: long steps, a rest on both feet, and one leg slower', () => {
    let [both, pictures] = [0, 0];
    const landings = walk((sentinel) => {
      pictures++;
      if (sentinel.feet.every(({ carries }) => carries)) both++;
    });
    const steps = landings.slice(1).map(({ time, foot }, i) => ({
      foot,
      seconds: time - (landings[i]?.time ?? 0),
    }));
    const mean = (foot: number): number => {
      const own = steps.filter((step) => step.foot === foot);
      return own.reduce((sum, { seconds }) => sum + seconds, 0) / own.length;
    };
    const [left, right] = [mean(0), mean(1)];
    // Metres that a step covers.
    expect(((left + right) / 2) * 1.5).toBeGreaterThan(0.9);
    expect(left / right).toBeGreaterThan(1.08);
    expect(left / right).toBeLessThan(1.2);
    expect(both / pictures).toBeGreaterThan(0.38);
  });

  it('carries the weight from one leg to the other', () => {
    const sides: number[] = [];
    walk((sentinel) => {
      sides.push(placeOf(sentinel, 'pelvis').x);
    });
    expect(Math.max(...sides)).toBeGreaterThan(0.08);
    expect(Math.min(...sides)).toBeLessThan(-0.08);
  });

  it('shakes the loose stones whenever a foot comes down', () => {
    const rest = body.getObjectByName('crest')?.position.clone() ?? new Vector3();
    /** For each landing how far the crest was pushed out of its place soon after it. */
    const pushed: number[] = [];
    walk((sentinel, time, landings) => {
      const last = landings.at(-1);
      if (!last || time - last.time > 0.12) return;
      const away = sentinel.root.getObjectByName('crest')?.position.distanceTo(rest) ?? 0;
      pushed[landings.length - 1] = Math.max(pushed[landings.length - 1] ?? 0, away);
    });
    expect(pushed.length).toBeGreaterThan(8);
    expect(Math.min(...pushed)).toBeGreaterThan(0.004);
  });
});

describe('no jumps', () => {
  /**
   * How much faster than before a stone may move from one picture to the next, in metres per second.
   * With 144 pictures a second a jump of 11 cm is over it. With few pictures an arm that is flung
   * needs only two or three of them, and one that slams, or stones that hit the ground, still fewer.
   */
  const JERK = { 30: 26, 60: 18, 144: 16 } as const;
  const SLAMS = { 30: 38, 60: 28, 144: 17 } as const;

  const phases: readonly Part[] = [
    { phase: 'idle', length: 0.7 },
    { phase: 'notice', length: 0.8 },
    { phase: 'approach', length: 0.83, speed: 1.5 },
    { phase: 'windup', length: 0.55 },
    { phase: 'strike', length: 0.2 },
    { phase: 'recover', length: 0.7 },
    { phase: 'stagger', length: 0.7, turn: 7, turnFor: 0.4 },
    { phase: 'approach', length: 1.07, turn: -1.2 },
  ];
  // After a strike comes a recover, whatever happens (`game/prowling.ts`), unless it is hit.
  const follows = (first: Part, second: Part): boolean =>
    first.phase !== 'strike' || second.phase === 'recover' || second.phase === 'stagger';
  const everyChange = scene(
    'every phase after every other',
    ...phases.flatMap((first) =>
      phases
        .filter((second) => second !== first && follows(first, second))
        .flatMap((second) =>
          second.phase === 'strike' ? [first, second, RECOVER] : [first, second],
        ),
    ),
  );
  const deaths = phases.map((part) =>
    scene(`death after ${part.phase} at ${part.speed ?? 0} m/s`, going(0.8, 0, 1), part, {
      phase: 'dead',
      length: 1.6,
    }),
  );

  /** The moments in which it is hit most: stuck, with its fist up, and swung round. */
  const killed = (
    [
      ...[0.05, 0.3, 0.45, 0.6].map((cut) => [WINDUP, STRIKE, { ...RECOVER, cut }]),
      ...[0.3, 0.8].map((cut) => [{ ...WINDUP, cut }]),
      ...[0.3, 0.6].flatMap((cut) =>
        [7, -7].map((turn) => [{ ...STAGGER, turn, turnFor: 0.4, cut }]),
      ),
    ] satisfies Part[][]
  ).map((parts) => {
    const last = parts.at(-1);
    return scene(
      `death ${last?.cut ?? 0} s into ${last?.phase ?? ''}, turned by ${last?.turn ?? 0}`,
      ...[going(0, 0, 0.8), ...parts, { phase: 'dead', length: 1.6 } as const],
    );
  });

  it.each(killed)('its arms do not whirl in a $name', (story) => {
    const sentinel = statue();
    const names = ['upperarm_l', 'forearm_l', 'upperarm_r', 'forearm_r'];
    const turnOf = (name: string): Quaternion =>
      sentinel.root.getObjectByName(name)?.getWorldQuaternion(new Quaternion()) ?? new Quaternion();
    let last = names.map(turnOf);
    play(sentinel, story, 60, ({ phase, seconds, length }) => {
      const now = names.map(turnOf);
      if (phase === 'dead' && deathClock(seconds, length) < BREAKS) {
        now.forEach((turned, i) => {
          const angle = turned.angleTo(last[i] ?? turned);
          expect(angle, `${names[i] ?? ''} at ${seconds.toFixed(2)}`).toBeLessThan(0.42);
        });
      }
      last = now;
    });
  });

  it.each([0.05, 0.3, 0.45])('dies out of its bow without standing up, %s s stuck', (cut) => {
    const sentinel = statue();
    let [bowed, highest] = [0, 0];
    const parts: Part[] = [WINDUP, STRIKE, { ...RECOVER, cut }, { phase: 'dead', length: 1.6 }];
    play(sentinel, scene('', going(0, 0, 0.8), ...parts), 60, ({ phase }) => {
      const { y } = placeOf(sentinel, 'head');
      if (phase === 'recover') bowed = y;
      if (phase === 'dead') highest = Math.max(highest, y);
    });
    expect(bowed).toBeGreaterThan(0.9);
    expect(highest - bowed).toBeLessThan(0.1);
  });

  it.each([1.5, 1, 0.5])('the shield floats ahead evenly at %s m/s', (speed) => {
    const sentinel = statue();
    let [before, pace, most]: (number | undefined)[] = [undefined, undefined, 0];
    play(sentinel, scene('', going(speed, 0, 8)), 60, (_, __, time) => {
      const { z } = placeOf(sentinel, 'shield');
      const now = before === undefined ? undefined : (z - before) * 60;
      // Metres per second that it gains from one picture to the next.
      if (now !== undefined && pace !== undefined && time > 3) {
        most = Math.max(most ?? 0, Math.abs(now - pace));
      }
      [before, pace] = [z, now];
    });
    expect(most).toBeGreaterThan(0);
    expect(most).toBeLessThan(0.25);
  });

  it.each([FIGHT, everyChange, ...deaths, ...killed])(
    '$name',
    (story) => {
      for (const rate of RATES) {
        const sentinel = statue();
        const last = BONE_NAMES.map((name) => placeOf(sentinel, name));
        const speeds = BONE_NAMES.map(() => new Vector3());
        let pictures = 0;
        let sinceSlam = Infinity;
        play(sentinel, story, rate, (state, before, time) => {
          sinceSlam = state.phase === 'strike' ? 0 : sinceSlam + 1 / rate;
          // The ground stops a slam also just after its end.
          const breaks =
            state.phase === 'dead' && deathClock(state.seconds, state.length) >= BREAKS;
          const falls = breaks || sinceSlam <= Math.max(1 / rate, 0.05) + 1e-6;
          BONE_NAMES.forEach((name, i) => {
            const place = placeOf(sentinel, name);
            const speed = place
              .clone()
              .sub(last[i] ?? place)
              .multiplyScalar(rate);
            const jerk = speed.distanceTo(speeds[i] ?? speed);
            if (pictures > 1) {
              const where = `${name}, ${before.phase} to ${state.phase} at ${time.toFixed(3)} s, ${rate}/s`;
              expect(jerk, where).toBeLessThan((falls ? SLAMS : JERK)[rate]);
            }
            last[i] = place;
            speeds[i] = speed;
          });
          pictures++;
        });
      }
    },
    60_000,
  );

  it('looks the same at any frame rate', () => {
    const story = scene(
      '',
      { phase: 'idle', length: 1 },
      going(1.5, 0, 2),
      WINDUP,
      STRIKE,
      RECOVER,
    );
    // In a windup, right after the hit, and when the fist is dragged out.
    const looks = [3.6, 4.5, 5];
    const [slow, quick] = [30, 120].map((rate) => {
      const sentinel = statue();
      const places: Vector3[] = [];
      play(sentinel, story, rate, (_, __, time) => {
        if (!looks.some((look) => Math.abs(time - look) < 1e-6)) return;
        places.push(...BONE_NAMES.map((name) => placeOf(sentinel, name)));
      });
      return places;
    });
    expect(slow).toHaveLength(looks.length * BONE_NAMES.length);
    slow?.forEach((place, i) => {
      const name = BONE_NAMES[i % BONE_NAMES.length];
      expect(place.distanceTo(quick?.[i] ?? new Vector3(Infinity)), name).toBeLessThan(0.05);
    });
  });

  it('survives a long pause and pictures without time', () => {
    const { sentinel } = newSentinel();
    const state: SentinelState = { phase: 'approach', seconds: 1, length: 1, speed: 1.5, yaw: 0 };
    for (const seconds of [0, 0, 3, 0, FRAME]) show(sentinel, seconds, state);
    for (const name of BONE_NAMES) {
      const { x, y, z } = placeOf(sentinel, name);
      expect(Math.hypot(x, y, z), name).toBeLessThan(2.8);
    }
  });

  it('is whole and wakes again after a death and after starting afresh', () => {
    const { sentinel } = newSentinel();
    const fresh = newSentinel().sentinel;
    const asleep: SentinelState = { phase: 'idle', seconds: 0, length: 1, speed: 0, yaw: 0 };
    show(fresh, 0, asleep);
    for (const again of [
      (): void => undefined,
      (): void => {
        sentinel.startAfresh();
      },
    ]) {
      play(
        sentinel,
        scene('', going(1.5, 0, 1), { phase: 'dead', length: 1.6 }),
        60,
        () => undefined,
      );
      again();
      show(sentinel, FRAME, asleep);
      for (const name of BONE_NAMES) {
        expect(placeOf(sentinel, name).distanceTo(placeOf(fresh, name)), name).toBeLessThan(0.02);
      }
    }
  });
});

describe('the ground', () => {
  it.each([FIGHT, ...SCENES])(
    'is never broken through: $name',
    ({ parts }) => {
      const sentinel = statue();
      let time = 0;
      play(
        sentinel,
        scene('', ...parts.map((part) => ({ ...part, length: Math.min(part.length, 4) }))),
        30,
        ({ phase, seconds }) => {
          time++;
          if (time % 2 === 0)
            expect(heights(sentinel, 7)[0], `${phase} ${seconds}`).toBeGreaterThan(-0.04);
        },
      );
    },
    60_000,
  );
});

describe('the windup', () => {
  /** Seconds after which it has to be clear, and the share of a very short windup. */
  const CLEAR = { seconds: 0.5, share: 0.55 };

  it.each([0.5, 0.9, 1.6])('is clear to the end when it takes %s s', (length) => {
    for (const speed of [0, 0.75, 1.5]) {
      const { sentinel, light } = newSentinel();
      let seen = 0;
      play(sentinel, scene('', going(speed, 0, 1.3), { ...WINDUP, length }), 60, (state) => {
        const { phase, seconds } = state;
        if (phase !== 'windup') {
          expect(light.eyes.r).toBe(0);
          return;
        }
        if (seconds > 0.12) expect(light.eyes.r).toBeGreaterThan(0.3);
        if (seconds < Math.max(CLEAR.seconds, length * CLEAR.share) && seconds < length * 0.8)
          return;
        seen++;
        // The fist high above everything, and the shield out of the way.
        expect(placeOf(sentinel, 'fist').y).toBeGreaterThan(2.3);
        expect(placeOf(sentinel, 'shield').x).toBeGreaterThan(0.4);
        expect(heights(sentinel, 9)[1]).toBeGreaterThan(2.9);
      });
      expect(seen).toBeGreaterThan(4);
    }
  });

  /** Seconds after which no red is left. Then nothing is about to hurt any more. */
  const OUT = 0.1;

  it('is the only thing that lights the eyes', () => {
    const { sentinel, light } = newSentinel();
    let sinceWindup = 1;
    play(sentinel, FIGHT, 60, ({ phase }) => {
      sinceWindup = phase === 'windup' ? 0 : sinceWindup + FRAME;
      if (sinceWindup > OUT) expect(light.eyes.r, phase).toBeLessThan(0.005);
    });
  });

  it.each([
    STRIKE,
    STAGGER,
    RECOVER,
    going(0),
    going(1.5),
    { phase: 'idle', length: 1 },
    { phase: 'notice', length: 0.8 },
    { phase: 'dead', length: 1.6 },
  ] satisfies Part[])('loses its red at once when $phase follows, also halfway', (next) => {
    for (const cut of [0.2, 0.5, 0.9]) {
      for (const rate of RATES) {
        const { sentinel, light } = newSentinel();
        let [lit, left] = [0, 0];
        play(sentinel, scene('', going(0, 0, 0.5), { ...WINDUP, cut }, next), rate, (state) => {
          if (state.phase === 'windup') lit = light.eyes.r;
          else if (state.phase === next.phase && state.seconds >= OUT - 1e-6 && lit > 0) {
            left = Math.max(left, light.eyes.r);
          }
        });
        expect(lit).toBeGreaterThan(0.3);
        expect(left, `${rate}/s, after ${cut} s`).toBe(0);
      }
    }
  });
});

describe('the slam', () => {
  it.each([0.2, 0.35, 0.7])('hits the ground ahead exactly at its end, in %s s', (length) => {
    const { sentinel } = newSentinel();
    const wrists: { readonly share: number; readonly place: Vector3 }[] = [];
    let hit = new Vector3();
    play(
      sentinel,
      scene('', going(0, 0, 0.5), WINDUP, { ...STRIKE, length }, RECOVER),
      120,
      (state) => {
        const place = placeOf(sentinel, 'fist');
        if (state.phase === 'strike') wrists.push({ share: state.seconds / length, place });
        if (state.phase === 'recover' && state.seconds === 0) hit = place;
        // Stuck: the body pulls at it in vain.
        if (state.phase === 'recover' && state.seconds > 0.05 && state.seconds < 0.5) {
          expect(place.y, `${state.seconds}`).toBeLessThan(0.36);
          expect(place.z).toBeGreaterThan(2.35);
        }
      },
    );
    // It starts high and is still high halfway: what falls so late falls fast.
    const at = (share: number): Vector3 =>
      wrists.find((wrist) => wrist.share >= share)?.place ?? new Vector3();
    expect(at(0).y).toBeGreaterThan(2.3);
    expect(at(0.45).y).toBeGreaterThan(2);
    expect(at(0.8).y).toBeGreaterThan(0.6);
    expect(hit.y).toBeLessThan(0.42);
  });

  it.each([0.2, 0.35, 0.7])('reaches 3 m with the tip of the fist, in %s s', (length) => {
    const fist = stonesOf(body)
      .filter(({ bone }) => bone === 'fist')
      .flatMap(({ corners }) => corners);
    for (const [speed, rate] of [
      [0, 60],
      [1.5, 60],
      [1.5, 144],
    ] as const) {
      const { sentinel } = newSentinel();
      let [tip, low] = [0, Infinity];
      const parts = [going(speed, 0, 1.3), WINDUP, { ...STRIKE, length }, RECOVER];
      play(sentinel, scene('', ...parts), rate, ({ phase, seconds }, before) => {
        if (phase !== 'recover' || seconds > 0.05) return;
        for (const corner of fist) {
          const { y, z } = sentinel.root.worldToLocal(inWorld(sentinel, 'fist', corner));
          // At the end of the strike it hurts, and a moment later it lies on the ground.
          if (before.phase === 'strike') tip = Math.max(tip, z);
          low = Math.min(low, y);
        }
      });
      const where = `${speed} m/s, ${rate} a second`;
      expect(tip, where).toBeGreaterThan(2.95);
      expect(tip, where).toBeLessThan(3.1);
      expect(low, where).toBeLessThan(0.09);
    }
  });

  it('is free again before it is over', () => {
    const { sentinel } = newSentinel();
    play(
      sentinel,
      scene('', going(0, 0, 0.5), WINDUP, STRIKE, RECOVER),
      60,
      ({ phase, seconds }) => {
        if (phase === 'recover' && seconds > 1.15) {
          expect(placeOf(sentinel, 'shield').z).toBeGreaterThan(0.5);
          expect(placeOf(sentinel, 'fist').z).toBeLessThan(0.7);
        }
      },
    );
  });
});

describe('its body', () => {
  it('stands dead still when it sleeps, but for a rare small settling', () => {
    const sentinel = statue();
    const last = BONE_NAMES.map(() => new Vector3());
    let [still, pictures, most] = [0, 0, 0];
    play(sentinel, scene('', { phase: 'idle', length: 60 }), 30, (_, __, time) => {
      const moved = BONE_NAMES.map((name, i) => {
        const place = inWorld(sentinel, name, new Vector3(0.1, 0.1, 0.1));
        const way = place.distanceTo(last[i] ?? place);
        last[i] = place;
        return way;
      });
      if (time < 1) return;
      const way = Math.max(...moved);
      pictures++;
      if (way < 1e-4) still++;
      most = Math.max(most, way);
    });
    expect(still / pictures).toBeGreaterThan(0.8);
    expect(still / pictures).toBeLessThan(1);
    expect(most).toBeLessThan(0.03);
  });

  it('is jolted once by each spell on the shield, also one that is drawn late, and calms down', () => {
    const [long, late, twice, calm] = [statue(), statue(), statue(), statue()];
    let second = 0;
    const away: number[] = [];
    const still: SentinelState = { phase: 'approach', seconds: 1, length: 1, speed: 0, yaw: 0 };
    for (let i = 0; i < 90; i++) {
      const since = (tick: number): object => (i >= tick ? { blocked: (i - tick) * FRAME } : {});
      show(long, FRAME, { ...still, ...since(30) });
      // The picture with the hit in it was never drawn.
      show(late, FRAME, { ...still, ...(i === 30 ? { blocked: FRAME / 2 } : since(30)) });
      show(twice, FRAME, { ...still, ...since(i >= 40 ? 40 : 30) });
      show(calm, FRAME, still);
      if (i >= 40) {
        const apart = placeOf(twice, 'shield').distanceTo(placeOf(long, 'shield'));
        second = Math.max(second, apart);
      }
      const shield = placeOf(long, 'shield');
      expect(shield.distanceTo(placeOf(late, 'shield'))).toBe(0);
      away.push(shield.distanceTo(placeOf(calm, 'shield')));
    }
    expect(Math.max(...away.slice(0, 30))).toBe(0);
    expect(Math.max(...away.slice(30, 45))).toBeGreaterThan(0.05);
    expect(Math.max(...away.slice(80))).toBeLessThan(0.02);
    expect(second).toBeGreaterThan(0.05);
  });

  it('keeps its shield out of the ground when one that sleeps is hit', () => {
    const sentinel = statue();
    const asleep: SentinelState = { phase: 'idle', seconds: 1, length: 1, speed: 0, yaw: 0 };
    for (let i = 0; i < 60; i++) {
      show(sentinel, FRAME, { ...asleep, blocked: ((i + 15) % 20) * FRAME });
      expect(heights(sentinel, 3)[0]).toBeGreaterThan(-0.015);
    }
  });

  it('shows its core brighter when it can be hurt', () => {
    const { sentinel, light } = newSentinel();
    const still: SentinelState = { phase: 'approach', seconds: 1, length: 1, speed: 0, yaw: 0 };
    for (let i = 0; i < 60; i++) show(sentinel, FRAME, still);
    const before = light.core.r;
    for (let i = 0; i < 60; i++) {
      show(sentinel, FRAME, { ...still, exposed: true });
      if (i > 30) expect(light.core.r).toBeGreaterThan(before * 1.5);
    }
    // Neither red nor jade: pale.
    const { r, g, b } = light.core;
    expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeLessThan(Math.max(r, g, b) * 0.5);
  });

  it.each([1, -1])('comes after a blow that turns it at once (%s)', (side) => {
    const sentinel = statue();
    const turns: number[] = [];
    const yaw = side * Math.PI * 0.9;
    const still = { length: 1.2, speed: 0 };
    for (let i = 0; i < 90; i++) {
      const hit = i >= 30;
      show(sentinel, FRAME, {
        ...still,
        phase: hit ? 'stagger' : 'approach',
        seconds: hit ? (i - 30) * FRAME : i * FRAME,
        yaw: hit ? yaw : 0,
      });
      turns.push(sentinel.root.rotation.y - Math.PI);
    }
    const steps = turns.slice(1).map((turn, i) => Math.abs(turn - (turns[i] ?? 0)));
    expect(Math.max(...steps)).toBeLessThan(0.5);
    expect(turns.at(-1)).toBeCloseTo(yaw, 1);
  });

  it('lies on the ground in separate stones when dead, and stays so', () => {
    const deaths = [0, 1.5].flatMap((speed) => [1, 1.6, 9].map((length) => ({ speed, length })));
    for (const { speed, length } of deaths) {
      const { sentinel } = newSentinel();
      let before: Vector3[] = [];
      play(sentinel, scene('', going(speed, 0, 1), { phase: 'dead', length }), 60, (state) => {
        if (state.phase !== 'dead') return;
        if (state.seconds > Math.min(2, length * 0.88) && before.length === 0) {
          before = BONE_NAMES.map((name) => placeOf(sentinel, name));
        }
      });
      const [low, high] = heights(sentinel);
      expect(low).toBeGreaterThan(-0.04);
      expect(high).toBeLessThan(0.95);
      BONE_NAMES.forEach((name, i) => {
        expect(placeOf(sentinel, name).distanceTo(before[i] ?? new Vector3()), name).toBeLessThan(
          0.02,
        );
      });
      // The head lies ahead of the chest, and what was above it behind.
      const apart = (one: string, other: string): number =>
        placeOf(sentinel, one).distanceTo(placeOf(sentinel, other));
      const whole = statue();
      show(whole, 0, { phase: 'idle', seconds: 0, length: 1, speed: 0, yaw: 0 });
      for (const [one, other] of [
        ['chest', 'head'],
        ['crest', 'head'],
      ] as const) {
        const together = placeOf(whole, one).distanceTo(placeOf(whole, other));
        expect(apart(one, other)).toBeGreaterThan(together + 0.15);
      }
    }
  });
});

describe('several sentinels', () => {
  it('share the download but not their bones or their light', () => {
    const first = statue();
    const second = first.another();
    const [one, other] = [skinOf(first), skinOf(second)];
    expect(other.geometry).toBe(one.geometry);
    expect(second.textures).toEqual(first.textures);
    expect(other.skeleton).not.toBe(one.skeleton);
    expect(other.skeleton.bones[0]).not.toBe(one.skeleton.bones[0]);
    const before = placeOf(second, 'fist');
    show(first, 0.1, { phase: 'windup', seconds: 0.8, length: 0.9, speed: 0, yaw: 0 });
    expect(placeOf(second, 'fist').distanceTo(before)).toBe(0);
  });
});
