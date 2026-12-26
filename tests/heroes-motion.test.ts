import { readFile } from 'node:fs/promises';
import {
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  MeshStandardMaterial,
  Quaternion,
  Ray,
  Texture,
  Vector3,
  type AnimationClip,
  type Object3D,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { describe, expect, it, vi } from 'vitest';
import { readOptions } from '../app/options.ts';
import { RUN_SPEED, SPRINT_SPEED } from '../game/tuning.ts';
import { ACTS } from '../render/heroes/acts.ts';
import { GAIT_SPEED, GAITS, Steps } from '../render/heroes/gait.ts';
import { Hero } from '../render/heroes/hero.ts';
import { bodyMaterial } from '../render/heroes/material.ts';
import { Robe } from '../render/heroes/robe.ts';
import { ORB } from '../render/heroes/staff.ts';
import { createSharedUniforms } from '../render/material.ts';
import { RealCloth, realBody } from './real-body.ts';
import { SKELETON, tinyBody } from './tiny-body.ts';

const file = await readFile('public/assets/characters/heroes/motion.glb');
const motion = await new GLTFLoader().parseAsync(new Uint8Array(file).buffer, '');

const FRAME = 1 / 60;
const LEGS = ['thigh_l', 'calf_l', 'foot_l', 'thigh_r', 'calf_r', 'foot_r'];
const MOVING = ['walk', 'brisk', 'run', 'sprint'] as const;

const find = (top: Object3D, name: string): Object3D => {
  const item = top.getObjectByName(name);
  if (!item) throw new Error(`No ${name}`);
  return item;
};
const placeOf = (hero: Hero, name: string): Vector3 =>
  find(hero.root, name).getWorldPosition(new Vector3());
const turnOf = (hero: Hero, name: string): Quaternion => find(hero.root, name).quaternion.clone();
const newHero = (): Hero =>
  new Hero(tinyBody(), motion.scene, motion.animations, new MeshBasicMaterial());

/** Moves the hero as the game does: the root over the ground, facing -Z. */
function advance(hero: Hero, seconds: number, speed: number, yaw = 0): void {
  hero.root.position.x -= Math.sin(yaw) * speed * seconds;
  hero.root.position.z -= Math.cos(yaw) * speed * seconds;
  hero.root.rotation.y = yaw + Math.PI;
  hero.update(seconds, speed);
  hero.root.updateMatrixWorld(true);
}

/** A hero who has been going at this speed for a while. */
function going(speed: number, seconds = 1.5): Hero {
  const hero = newHero();
  for (let time = 0; time < seconds; time += FRAME) advance(hero, FRAME, speed);
  return hero;
}

const clipOf = (name: string): AnimationClip => {
  const clip = motion.animations.find((other) => other.name === name);
  if (!clip) throw new Error(`No clip ${name}`);
  return clip;
};

/** The three points of a sole that carry: heel, ball and toes, in the world. */
function solesOf(hero: Hero): (side: string) => Vector3[] {
  const rest = tinyBody();
  const points = ['l', 'r'].map((side) => {
    const [foot, ball] = [`foot_${side}`, `ball_${side}`];
    const ankle = find(rest, foot).getWorldPosition(new Vector3());
    const joint = find(rest, ball).getWorldPosition(new Vector3());
    const along = joint.clone().sub(ankle);
    return [
      [foot, ankle.clone().addScaledVector(along, -0.35)] as const,
      [foot, joint] as const,
      [ball, joint.clone().addScaledVector(along, 0.4)] as const,
    ].map(([bone, point]) => [bone, find(rest, bone).worldToLocal(point.setY(0))] as const);
  });
  return (side) =>
    (points[side === 'l' ? 0 : 1] ?? []).map(([bone, point]) =>
      find(hero.root, bone).localToWorld(point.clone()),
    );
}

describe('motion.glb', () => {
  it('holds the shared skeleton in its resting pose, and no mesh', () => {
    const body = tinyBody();
    for (const { name } of SKELETON) {
      const [mine, wanted] = [find(motion.scene, name), find(body, name)];
      expect(mine.position.distanceTo(wanted.position), name).toBeLessThan(1e-3);
      expect(mine.quaternion.angleTo(wanted.quaternion), name).toBeLessThan(0.01);
    }
    motion.scene.traverse((item) => {
      expect(item).not.toBeInstanceOf(Mesh);
    });
  });

  it('holds every movement', () => {
    const names = motion.animations.map(({ name }) => name).sort();
    expect(names).toEqual([...GAITS, ...Object.keys(ACTS)].sort());
  });

  it.each(MOVING)('%s begins when the left foot lands, and ends as it begins', (gait) => {
    const hero = newHero();
    const soles = solesOf(hero);
    const lowest = (side: string, share: number): number => {
      // The hero is held at a share of the cycle by going that long at the clip's own speed.
      hero.freeze(gait, share * cycle(gait));
      hero.root.updateMatrixWorld(true);
      return Math.min(...soles(side).map(({ y }) => y));
    };
    expect(lowest('l', 0.03)).toBeLessThan(0.015);
    expect(lowest('l', 0.9)).toBeGreaterThan(0.015);
    expect(lowest('r', 0.53)).toBeLessThan(0.015);
    expect(lowest('r', 0.4)).toBeGreaterThan(0.015);
    for (const track of clipOf(gait).tracks) {
      const size = track.getValueSize();
      const [first, last] = [track.values.slice(0, size), track.values.slice(-size)];
      first.forEach((value, i) => {
        expect(Math.abs(value - (last[i] ?? 0)), track.name).toBeLessThan(0.01);
      });
    }
  });
});

describe('how the body stands and goes', () => {
  /** Metres from the right to the left bone of a pair, all through a clip. */
  const apart = (name: string, bone: string): number[] => {
    const hero = newHero();
    return Array.from({ length: 30 }, (_, i) => {
      hero.freeze(name, i / 30);
      hero.root.updateMatrixWorld(true);
      return placeOf(hero, `${bone}_l`).x - placeOf(hero, `${bone}_r`).x;
    });
  };

  // People stand about as wide as their hips, and the faster they go, the nearer to one line.
  it.each([
    ['idle', 0.25, 0.3],
    ['walk', 0.12, 0.18],
    ['run', 0.05, 0.12],
    ['sprint', 0.05, 0.12],
  ] as const)(
    '%s has the ankles %s to %s m apart, and the knees do not cross',
    (name, from, to) => {
      const ankles = apart(name, 'foot');
      expect(ankles.reduce((sum, x) => sum + x) / ankles.length).toBeGreaterThan(from);
      expect(ankles.reduce((sum, x) => sum + x) / ankles.length).toBeLessThan(to);
      expect(Math.min(...ankles)).toBeGreaterThan(0);
      expect(Math.min(...apart(name, 'calf'))).toBeGreaterThan(0.1);
    },
  );

  it.each(['roll', 'roll-back'])(
    '%s goes over the shoulder, and the staff not into the ground',
    (name) => {
      const hero = newHero();
      let over = 0;
      for (let tick = 0; tick <= 36; tick++) {
        hero.freeze(name, tick / 60);
        hero.root.updateMatrixWorld(true);
        if (placeOf(hero, 'head').y < placeOf(hero, 'pelvis').y) over++;
        const orb = hero.orb(new Vector3());
        const hand = find(hero.root, 'staff').getWorldPosition(new Vector3());
        // The other end is a little farther from the hand than the orb.
        const end = hand.clone().addScaledVector(orb.sub(hand), -1.05 / ORB);
        expect(end.y, `tick ${tick}`).toBeGreaterThan(-0.12);
        expect(placeOf(hero, 'head').y, `tick ${tick}`).toBeGreaterThan(0.05);
      }
      // DESIGN, section 2: the roll cannot be hurt for 18 of its 36 ticks. So long it looks like one.
      expect(over).toBeGreaterThan(12);
      expect(over).toBeLessThan(22);
    },
  );
});

/** Seconds that one cycle of a gait takes at its own speed, seen from the left foot's landings. */
function cycle(gait: (typeof MOVING)[number]): number {
  const hero = going(GAIT_SPEED[gait]);
  const landings: number[] = [];
  let before = 0;
  for (let time = 0; landings.length < 2 && time < 5; time += FRAME / 4) {
    advance(hero, FRAME / 4, GAIT_SPEED[gait]);
    const ahead = placeOf(hero, 'foot_l').z - placeOf(hero, 'pelvis').z;
    if (before < 0 && ahead >= 0) landings.push(time);
    before = ahead;
  }
  const [first = 0, second = 0] = landings;
  return second - first;
}

describe('walking and running', () => {
  it('shows run and sprint alone at the speeds of the rules', () => {
    expect(GAIT_SPEED.run).toBe(RUN_SPEED);
    expect(GAIT_SPEED.sprint).toBe(SPRINT_SPEED);
  });

  it.each(MOVING)('keeps the carrying foot on its place at %s', (gait) => {
    const speed = GAIT_SPEED[gait];
    const hero = going(speed);
    const soles = solesOf(hero);
    const slides: number[] = [];
    let landings = 0;
    let before = new Map<string, Vector3[]>();
    for (let time = 0; time < 2; time += FRAME) {
      advance(hero, FRAME, speed);
      const now = new Map(['l', 'r'].map((side) => [side, soles(side)] as const));
      for (const [side, points] of now) {
        const old = before.get(side);
        if (!old) continue;
        // The part of the sole that stays lowest is the one that carries.
        const height = (k: number): number => Math.max(points[k]?.y ?? 1, old[k]?.y ?? 1);
        const lowest = [0, 1, 2].reduce((best, k) => (height(k) < height(best) ? k : best));
        const [from, to] = [old[lowest], points[lowest]];
        const low = (list: readonly Vector3[]): number => Math.min(...list.map(({ y }) => y));
        expect(low(points)).toBeGreaterThan(-0.02);
        if (low(points) < 0.01 && low(old) >= 0.01) landings++;
        if (from && to && height(lowest) < 0.01) slides.push(from.distanceTo(to));
      }
      before = now;
    }
    slides.sort((a, b) => a - b);
    expect(slides.length).toBeGreaterThan(20);
    const middle = slides[Math.floor(slides.length / 2)] ?? Infinity;
    expect(middle / FRAME / speed).toBeLessThan(0.02);
    // Landing and leaving included, in which a foot rolls from heel to toes.
    const each = slides.reduce((sum, slide) => sum + slide, 0) / landings;
    expect(each, 'metres that a foot slides in one step').toBeLessThan(0.04);
  });

  it('keeps the steps of two clips together between their speeds', () => {
    /** How far the feet swing apart. Clips out of step would cancel each other. */
    const reach = (speed: number): number => {
      const hero = going(speed);
      let most = 0;
      for (let time = 0; time < 1.2; time += FRAME) {
        advance(hero, FRAME, speed);
        most = Math.max(most, Math.abs(placeOf(hero, 'foot_l').z - placeOf(hero, 'foot_r').z));
      }
      return most;
    };
    const [walk, run, sprint] = MOVING.map((gait) => reach(GAIT_SPEED[gait]));
    if (!walk || !run || !sprint) throw new Error('Feet that do not move');
    for (const speed of [2.5, 3.3, 4.2]) {
      expect(reach(speed), `${speed} m/s`).toBeGreaterThan(Math.min(walk, run) * 0.9);
    }
    expect(reach(6)).toBeGreaterThan(Math.min(run, sprint) * 0.9);
  });

  it('starts, stops and turns within a moment, and ends where the rules have the player', () => {
    const hero = going(0);
    advance(hero, FRAME, RUN_SPEED);
    const shown = (): Vector3 => placeOf(hero, 'Root');
    const behind = (): number => shown().distanceTo(hero.root.position);
    for (let i = 0; i < 60; i++) {
      advance(hero, FRAME, RUN_SPEED);
      expect(behind()).toBeLessThan(0.3);
    }
    const facing = (): number => {
      const ahead = new Vector3(0, 0, 1);
      ahead.applyQuaternion(
        find(hero.root, 'Root').parent?.getWorldQuaternion(new Quaternion()) ?? new Quaternion(),
      );
      return Math.atan2(-ahead.x, -ahead.z);
    };
    advance(hero, FRAME, RUN_SPEED, 1);
    expect(facing()).toBeGreaterThan(0.05);
    expect(facing()).toBeLessThan(0.6);
    // It leans to the left, into the turn.
    for (let i = 0; i < 4; i++) advance(hero, FRAME, RUN_SPEED, 1);
    expect(find(hero.root, 'Root').parent?.rotation.z).toBeLessThan(-0.01);
    for (let i = 0; i < 60; i++) advance(hero, FRAME, 0, 1);
    expect(facing()).toBeCloseTo(1, 2);
    expect(behind()).toBeLessThan(0.01);
    expect(hero.playing).toBe('idle');
  });

  it('leans ahead to start, and back to stop', () => {
    const hero = going(0);
    const lean = (): number => find(hero.root, 'Root').parent?.rotation.x ?? 0;
    for (let i = 0; i < 4; i++) advance(hero, FRAME, RUN_SPEED);
    expect(lean()).toBeGreaterThan(0.01);
    for (let i = 0; i < 60; i++) advance(hero, FRAME, RUN_SPEED);
    for (let i = 0; i < 4; i++) advance(hero, FRAME, 0);
    expect(lean()).toBeLessThan(-0.01);
  });

  it('turns the short way where the angle starts again', () => {
    const hero = newHero();
    for (let i = 0; i < 30; i++) advance(hero, FRAME, RUN_SPEED, 3);
    for (let i = 0; i < 30; i++) {
      advance(hero, FRAME, RUN_SPEED, -3);
      const ahead = new Vector3(0, 0, 1);
      ahead.applyQuaternion(
        find(hero.root, 'Root').parent?.getWorldQuaternion(new Quaternion()) ?? new Quaternion(),
      );
      // Both ways are nearly those of +Z.
      expect(ahead.z).toBeGreaterThan(0.95);
    }
  });

  it('steps as fast as the body is seen to go', () => {
    const steps = vi.spyOn(Steps.prototype, 'advance');
    try {
      const hero = going(0);
      const frame = 1 / 480;
      for (const speed of [RUN_SPEED, 0]) {
        for (let i = 0; i < 48; i++) {
          const before = placeOf(hero, 'Root');
          advance(hero, frame, speed);
          const seen = placeOf(hero, 'Root').distanceTo(before) / frame;
          expect(steps.mock.lastCall?.[1]).toBeGreaterThan(seen - 0.15);
          expect(steps.mock.lastCall?.[1]).toBeLessThan(seen + 0.15);
        }
      }
    } finally {
      steps.mockRestore();
    }
  });

  it('gives the same picture at 30 and at 144 frames per second', () => {
    const played = [30, 144].map((rate) => {
      const hero = newHero();
      const play = (seconds: number, speed: number, yaw: number): void => {
        const frames = Math.round(seconds * rate);
        for (let i = 0; i < frames; i++) advance(hero, 1 / rate, speed, yaw);
      };
      play(1, 0, 0);
      play(1, RUN_SPEED, 0);
      hero.act('ember', RUN_SPEED);
      play(1 / 6, RUN_SPEED, 0.5);
      play(1 / 6, SPRINT_SPEED, 0.5);
      return hero;
    });
    const [slow, fast] = played;
    if (!slow || !fast) throw new Error('Nothing played');
    for (const bone of [...LEGS, 'pelvis', 'spine_03', 'upperarm_r', 'lowerarm_l', 'head']) {
      expect(turnOf(slow, bone).angleTo(turnOf(fast, bone)), bone).toBeLessThan(0.15);
    }
    const [one, other] = [slow, fast].map((hero) => {
      const body = find(hero.root, 'Root').parent;
      if (!body) throw new Error('No body');
      return { place: body.getWorldPosition(new Vector3()), rotation: body.rotation };
    });
    if (!one || !other) throw new Error('Nothing played');
    expect(one.place.distanceTo(other.place)).toBeLessThan(0.05);
    // The way it faces, and how far it leans.
    expect(Math.abs(one.rotation.y - other.rotation.y)).toBeLessThan(0.02);
    expect(Math.abs(one.rotation.x - other.rotation.x)).toBeLessThan(0.01);
    expect(Math.abs(one.rotation.z - other.rotation.z)).toBeLessThan(0.01);
    expect(Math.abs(one.rotation.z)).toBeGreaterThan(0.01);
  });

  it('lies dead until it is told to start afresh, however far it is moved', () => {
    const hero = going(0);
    hero.play('death');
    for (let i = 0; i < 120; i++) advance(hero, FRAME, 0);
    // Between two ticks the view shows several places on the way.
    for (let i = 0; i < 4; i++) {
      hero.root.position.x += 5;
      advance(hero, FRAME / 4, 0);
      expect(placeOf(hero, 'Root').distanceTo(hero.root.position)).toBeLessThan(0.01);
    }
    expect(hero.playing).toBe('death');
    hero.startAfresh();
    expect(hero.playing).toBe('idle');
    advance(hero, FRAME, 0);
    const standing = newHero();
    advance(standing, FRAME, 0);
    // The cloth of a new hero has already been pushed once by the legs.
    for (const [bone, most] of [
      ['pelvis', 1e-6],
      ['robe_front_l_1', 0.01],
      ['robe_back_r_2', 0.01],
    ] as const) {
      expect(turnOf(hero, bone).angleTo(turnOf(standing, bone)), bone).toBeLessThan(most);
    }
  });
});

describe('spells and rolls', () => {
  it.each(['ember', 'force', 'frost', 'sight', 'heal'] as const)(
    '%s leaves the running legs alone',
    (act) => {
      const [casting, plain] = [going(RUN_SPEED), going(RUN_SPEED)];
      casting.play(act);
      let arm = 0;
      for (let time = 0; time < 0.6; time += FRAME) {
        advance(casting, FRAME, RUN_SPEED);
        advance(plain, FRAME, RUN_SPEED);
        expect(casting.playing).toBe(act);
        for (const bone of LEGS) {
          expect(turnOf(casting, bone).angleTo(turnOf(plain, bone)), bone).toBeLessThan(1e-3);
        }
        arm = Math.max(arm, turnOf(casting, 'upperarm_l').angleTo(turnOf(plain, 'upperarm_l')));
      }
      expect(arm).toBeGreaterThan(0.2);
    },
  );

  it.each([0, RUN_SPEED])('shows a roll whole, in 0.6 s, also over a cast (%s m/s)', (speed) => {
    const hero = going(speed);
    hero.act('ember', speed);
    for (let time = 0; time < 0.3; time += FRAME) advance(hero, FRAME, speed);
    hero.act('roll', speed);
    const name = speed > 0 ? 'roll' : 'roll-back';
    const clip = clipOf(name);
    let shown = 0;
    while (hero.playing === name && shown < 5) {
      // DESIGN, section 2: nothing is cast during a roll, and a press does not show either.
      if (Math.round(shown / FRAME) === 15) hero.act('ember', speed);
      advance(hero, FRAME, speed);
      shown += FRAME;
      if (shown < 0.1 || shown > 0.59) continue;
      // The clip backwards goes on after the roll, until the body stands.
      const past = ACTS[name].goesOn ? shown : (shown / 0.6) * clip.duration;
      for (const bone of [...LEGS, 'pelvis', 'spine_02', 'upperarm_r', 'head']) {
        const track = clip.tracks.find((other) => other.name === `${bone}.quaternion`);
        const read = track as unknown as { createInterpolant(): { evaluate(t: number): number[] } };
        const wanted = read.createInterpolant().evaluate(past);
        const angle = turnOf(hero, bone).angleTo(new Quaternion().fromArray(wanted));
        expect(angle, `${bone} at ${shown}`).toBeLessThan(0.02);
      }
    }
    expect(shown).toBeCloseTo(0.6, 1);
    // The cast that it broke off does not come back.
    for (let time = 0; time < 1; time += FRAME) {
      expect(hero.playing).not.toBe('ember');
      advance(hero, FRAME, speed);
    }
  });

  it.each([0, RUN_SPEED])('does not jump when Space is pressed again (%s m/s)', (speed) => {
    const FEET = ['foot_l', 'foot_r'];
    for (const again of [8, 14, 20, 24, 30, 36, 44]) {
      const hero = going(speed);
      hero.act('roll', speed);
      let fastest = 0;
      for (let tick = 1; tick < again + 40; tick++) {
        if (tick === again) hero.act('roll', speed);
        const before = FEET.map((bone) => placeOf(hero, bone));
        advance(hero, FRAME, speed);
        const moved = new Vector3(0, 0, -speed * FRAME);
        FEET.forEach((bone, k) => {
          const from = (before[k] ?? new Vector3()).add(moved);
          fastest = Math.max(fastest, placeOf(hero, bone).distanceTo(from));
        });
      }
      // In one picture. One roll by itself moves a foot by up to 0.61 m.
      expect(fastest, `pressed again at tick ${again}`).toBeLessThan(0.75);
    }
  });

  it('shows the next roll also when the picture is a little behind the rules', () => {
    const hero = going(RUN_SPEED);
    hero.act('roll', RUN_SPEED);
    for (let time = 0; time < 0.55; time += FRAME) advance(hero, FRAME, RUN_SPEED);
    hero.act('roll', RUN_SPEED);
    for (let time = 0; time < 0.3; time += FRAME) advance(hero, FRAME, RUN_SPEED);
    expect(hero.playing).toBe('roll');
  });

  it.each(['ember', 'force', 'frost', 'sight', 'heal'] as const)(
    'shows %s after a roll also when the picture is a little behind the rules',
    (act) => {
      for (const roll of ['roll', 'roll-back'] as const) {
        const hero = going(RUN_SPEED);
        hero.play(roll);
        for (let time = 0; time < 0.3; time += FRAME) advance(hero, FRAME, RUN_SPEED);
        hero.play(act);
        expect(hero.playing, 'halfway').toBe(roll);
        for (let time = 0; time < 0.25; time += FRAME) advance(hero, FRAME, RUN_SPEED);
        hero.play(act);
        for (let time = 0; time < 0.3; time += FRAME) advance(hero, FRAME, RUN_SPEED);
        expect(hero.playing).toBe(act);
      }
    },
  );

  it.each(['roll', 'hit', 'death', 'ember'] as const)('stays dead at a %s', (act) => {
    for (const later of [0, 60]) {
      const [hero, plain] = [going(0), going(0)];
      hero.play('death');
      plain.play('death');
      for (let i = 0; i < later; i++) for (const one of [hero, plain]) advance(one, FRAME, 0);
      hero.play(act);
      for (let i = 0; i < 120; i++) for (const one of [hero, plain]) advance(one, FRAME, 0);
      expect(hero.playing).toBe('death');
      expect(placeOf(hero, 'head').distanceTo(placeOf(plain, 'head'))).toBeLessThan(1e-6);
    }
  });

  it('holds the chest steadier in a cast on the run than the hips below it', () => {
    /** Radians by which a bone turns to and fro around the upright. */
    const swing = (bone: string): number => {
      const hero = going(RUN_SPEED);
      hero.play('sight');
      const angles: number[] = [];
      for (let time = 0; time < 1.2; time += FRAME) {
        advance(hero, FRAME, RUN_SPEED);
        if (time < 0.4) continue;
        const across = new Vector3(1, 0, 0).applyQuaternion(
          find(hero.root, bone).getWorldQuaternion(new Quaternion()),
        );
        angles.push(Math.atan2(across.x, across.z));
      }
      return Math.max(...angles) - Math.min(...angles);
    };
    expect(swing('spine_01')).toBeLessThan(swing('pelvis') * 0.5);
  });

  it('rolls ahead when the same tick starts to move', () => {
    const hero = going(0);
    hero.act('roll', RUN_SPEED);
    expect(hero.playing).toBe('roll');
  });

  it('does not come back to a spell that another one replaced', () => {
    const hero = going(0);
    hero.act('sight', 0);
    for (let time = 0; time < 0.2; time += FRAME) advance(hero, FRAME, 0);
    hero.act('ember', 0);
    const seen = new Set<string>();
    for (let time = 0; time < 2; time += FRAME) {
      advance(hero, FRAME, 0);
      seen.add(hero.playing);
    }
    expect([...seen]).toEqual(['ember', 'idle']);
  });

  it('holds the staff in the right hand, with the orb over the head', () => {
    const hero = going(0);
    const orb = hero.orb(new Vector3());
    expect(orb.y).toBeGreaterThan(placeOf(hero, 'head').y);
    // Closed fingers go round the staff: their joints lie close to it, on different sides.
    const staff = find(hero.root, 'staff');
    for (const finger of ['index', 'middle', 'ring', 'pinky']) {
      const joints = [1, 2, 3].map((k) =>
        staff.worldToLocal(placeOf(hero, `${finger}_0${k}_r`)).setY(0),
      );
      for (const joint of joints) {
        expect(joint.length(), finger).toBeGreaterThan(0.015);
        expect(joint.length(), finger).toBeLessThan(0.045);
      }
      expect(joints[0]?.angleTo(joints[2] ?? new Vector3()), finger).toBeGreaterThan(1.5);
    }
  });

  it('holds any moment still, alone or over a gait', () => {
    const hero = newHero();
    const all = [...LEGS, 'upperarm_r', 'robe_front_l_1', 'robe_side_r_2', 'robe_back_l_2'];
    hero.freeze('run+ember', 0.4);
    const first = all.map((bone) => turnOf(hero, bone));
    // Whatever was shown before.
    hero.freeze('sprint', 0.31);
    hero.freeze('run+ember', 0.4);
    all.forEach((bone, i) => {
      expect(turnOf(hero, bone).angleTo(first[i] ?? new Quaternion()), bone).toBeLessThan(1e-4);
    });
    const before = turnOf(hero, 'thigh_l');
    hero.update(1, 0);
    expect(turnOf(hero, 'thigh_l').equals(before)).toBe(true);
    expect(() => {
      hero.freeze('dance', 0);
    }).toThrow(/dance/);
  });
});

/** The cloth between the strips of the robe, as a skin bound to them would lie. */
class Cloth {
  static readonly #STRIPS = ['front_l', 'side_l', 'back_l', 'back_r', 'side_r', 'front_r'];
  static readonly #COLUMNS = 5;
  readonly #hero: Hero;
  readonly #rest: Vector3[][];

  constructor(hero: Hero) {
    this.#hero = hero;
    const body = tinyBody();
    this.#rest = this.#points(body);
  }

  /** Where each strip begins, bends and ends, seen from upright hips. */
  #points(top: Object3D): Vector3[][] {
    const hips = find(top, 'pelvis');
    const still = find(tinyBody(), 'pelvis').getWorldQuaternion(new Quaternion());
    return Cloth.#STRIPS.map((strip) => {
      const lower = find(top, `robe_${strip}_2`);
      const { head, tail } = SKELETON.find(({ name }) => name === lower.name) ?? {};
      if (!head || !tail) throw new Error('No robe');
      const long = new Vector3(...head).distanceTo(new Vector3(...tail));
      return [
        find(top, `robe_${strip}_1`).getWorldPosition(new Vector3()),
        lower.getWorldPosition(new Vector3()),
        lower.localToWorld(new Vector3(0, long, 0)),
      ].map((point) => hips.worldToLocal(point).applyQuaternion(still));
    });
  }

  /** The names of the points of the legs that lie outside. */
  outside(): string[] {
    const hips = find(this.#hero.root, 'pelvis');
    const still = find(tinyBody(), 'pelvis').getWorldQuaternion(new Quaternion());
    const now = this.#points(this.#hero.root);
    const round = ({ x, y, z }: Vector3): Vector3 =>
      new Vector3(Math.atan2(x, z), y, Math.hypot(x, z));
    // Columns of points around the body: at rest on a round shape, moved as their two strips move.
    const columns: Vector3[][] = [];
    this.#rest.forEach((strip, i) => {
      const next = (i + 1) % this.#rest.length;
      for (let k = 0; k < Cloth.#COLUMNS; k++) {
        const share = k / Cloth.#COLUMNS;
        columns.push(
          strip.map((point, level) => {
            const other = this.#rest[next]?.[level] ?? point;
            const [from, to] = [round(point), round(other)];
            if (to.x < from.x) to.x += 2 * Math.PI;
            const { x: angle, y, z: radius } = from.lerp(to, share);
            const moved = (index: number, rest: Vector3): Vector3 =>
              (now[index]?.[level] ?? rest).clone().sub(rest);
            return new Vector3(Math.sin(angle) * radius, y, Math.cos(angle) * radius).add(
              moved(i, point).lerp(moved(next, other), share),
            );
          }),
        );
      }
    });
    const triangles = columns.flatMap((column, i) => {
      const beside = columns[(i + 1) % columns.length] ?? column;
      return [0, 1].flatMap((level) => {
        const [a, b, c, d] = [column[level], column[level + 1], beside[level], beside[level + 1]];
        return a && b && c && d ? [[a, b, c] as const, [b, d, c] as const] : [];
      });
    });
    const found: string[] = [];
    for (const [from, to] of [
      ['thigh', 'calf'],
      ['calf', 'foot'],
    ] as const) {
      for (const side of ['l', 'r']) {
        for (const share of [0.6, 0.75, 0.9]) {
          const point = placeOf(this.#hero, `${from}_${side}`).lerp(
            placeOf(this.#hero, `${to}_${side}`),
            share,
          );
          hips.worldToLocal(point).applyQuaternion(still);
          const middle = new Vector3(0, point.y, 0);
          const ray = new Ray(middle, point.clone().sub(middle).normalize());
          const away = point.distanceTo(middle);
          const hit = triangles.some((corners) => {
            const at = ray.intersectTriangle(...corners, false, new Vector3());
            return at !== null && at.distanceTo(middle) < away;
          });
          if (hit) found.push(`${from}_${side} ${share}`);
        }
      }
    }
    return found;
  }
}

describe('the robe', () => {
  const STRIPS = SKELETON.filter(({ name }) => name.startsWith('robe_')).map(({ name }) => name);

  it.each([20, 60, 144])('never lets a leg through at %s frames per second', (rate) => {
    const hero = newHero();
    const cloth = new Cloth(hero);
    const calm = STRIPS.map((name) => turnOf(hero, name));
    const swung = (): number =>
      Math.max(
        ...STRIPS.map((name, i) => turnOf(hero, name).angleTo(calm[i] ?? turnOf(hero, name))),
      );
    let most = 0;
    const play = (seconds: number, speed: number): void => {
      for (let time = 0; time < seconds; time += 1 / rate) {
        advance(hero, 1 / rate, speed);
        expect(cloth.outside(), `${speed} m/s after ${time} s`).toEqual([]);
        most = Math.max(most, swung());
      }
    };
    for (const speed of [0, 1.4, 3.3, 5, 7, 0]) play(1.5, speed);
    expect(most).toBeGreaterThan(0.3);
    expect(most).toBeLessThan(2);
    play(2, 0);
    // It hangs still, held up a little by the leg that stands ahead.
    const before = STRIPS.map((name) => turnOf(hero, name));
    advance(hero, 1 / rate, 0);
    STRIPS.forEach((name, i) => {
      expect(turnOf(hero, name).angleTo(before[i] ?? new Quaternion()), name).toBeLessThan(0.02);
    });
    expect(swung()).toBeLessThan(0.6);
  });

  it.each([1, -1])('does not jump when the player turns in one tick (%s)', (side) => {
    const hero = going(RUN_SPEED);
    const cloth = new Cloth(hero);
    for (let i = 0; i < 12; i++) {
      const before = STRIPS.map((name) => turnOf(hero, name));
      advance(hero, FRAME, RUN_SPEED, (side * Math.PI) / 2);
      expect(cloth.outside()).toEqual([]);
      STRIPS.forEach((name, k) => {
        const jump = turnOf(hero, name).angleTo(before[k] ?? new Quaternion());
        expect(jump, `${name}, picture ${i}`).toBeLessThan(0.5);
      });
    }
  });

  it('is blown back by speed, and swings on when a leg has pushed it', () => {
    const body = tinyBody();
    const robe = new Robe(body);
    const angle = (strip: string): number => {
      const along = new Vector3(0, 1, 0).applyQuaternion(
        find(body, strip).getWorldQuaternion(new Quaternion()),
      );
      return Math.atan2(along.z, -along.y);
    };
    const settle = (speed: number): void => {
      for (let i = 0; i < 180; i++) robe.update(FRAME, speed);
      body.updateMatrixWorld(true);
    };
    settle(0);
    const calm = angle('robe_back_l_2');
    settle(RUN_SPEED);
    // Backwards is -Z.
    expect(angle('robe_back_l_2')).toBeLessThan(calm - 0.03);

    settle(0);
    const thigh = find(body, 'thigh_l');
    const rest = thigh.quaternion.clone();
    const above = thigh.parent?.getWorldQuaternion(new Quaternion()) ?? new Quaternion();
    const still = thigh.getWorldQuaternion(new Quaternion());
    const raise = (by: number): void => {
      const lift = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -by);
      thigh.quaternion.copy(above.clone().invert().multiply(lift).multiply(still));
      robe.update(FRAME, 0);
      body.updateMatrixWorld(true);
    };
    for (let i = 1; i <= 8; i++) raise(i * 0.1);
    const pushed = angle('robe_front_l_1');
    raise(0.8);
    expect(angle('robe_front_l_1')).toBeGreaterThan(pushed + 0.002);
    thigh.quaternion.copy(rest);
  });

  it('hangs down when the hips tilt', () => {
    const body = tinyBody();
    const robe = new Robe(body);
    const tilt = 0.45;
    const lean = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), tilt);
    /** Turns a bone in the directions of the body. */
    const turn = (name: string, by: Quaternion): void => {
      const bone = find(body, name);
      const above = bone.parent?.getWorldQuaternion(new Quaternion()) ?? new Quaternion();
      const now = bone.getWorldQuaternion(new Quaternion());
      bone.quaternion.copy(above.invert().multiply(by).multiply(now));
      body.updateMatrixWorld(true);
    };
    const angle = (): number => {
      const along = new Vector3(0, 1, 0);
      along.applyQuaternion(find(body, 'robe_back_l_1').getWorldQuaternion(new Quaternion()));
      return Math.atan2(-along.z, -along.y);
    };
    robe.update(0, 0);
    body.updateMatrixWorld(true);
    const rest = angle();
    turn('pelvis', lean);
    turn('thigh_l', lean.clone().invert());
    turn('thigh_r', lean.clone().invert());
    // Stiff, the back of the robe would stick out as far as the hips tilt.
    expect(angle() - rest).toBeCloseTo(tilt, 1);
    for (let i = 0; i < 180; i++) robe.update(FRAME, 0);
    body.updateMatrixWorld(true);
    expect(angle() - rest).toBeLessThan(tilt * 0.8);
  });

  it('comes through a long pause', () => {
    const hero = going(SPRINT_SPEED);
    const cloth = new Cloth(hero);
    for (const pause of [0.5, 3, 60]) {
      advance(hero, pause, 0);
      expect(cloth.outside()).toEqual([]);
      for (const name of STRIPS) {
        const { x, y, z, w } = turnOf(hero, name);
        expect(Math.hypot(x, y, z, w), name).toBeCloseTo(1);
      }
      for (let i = 0; i < 10; i++) advance(hero, FRAME, SPRINT_SPEED);
      expect(cloth.outside()).toEqual([]);
    }
  });
});

describe.each(['own', 'makehuman', 'quaternius'])('the real body %s', (name) => {
  it('shows no leg through its skirt from behind, and hardly any from the front', async () => {
    const hero = new Hero(
      await realBody(name),
      motion.scene,
      motion.animations,
      new MeshBasicMaterial(),
    );
    const cloth = new RealCloth(hero.root);
    for (const speed of Object.values(GAIT_SPEED)) {
      for (let i = 0; i < 60; i++) advance(hero, FRAME, speed);
      let ahead = 0;
      for (let i = 0; i < 24; i++) {
        advance(hero, FRAME, speed);
        advance(hero, FRAME, speed);
        const hips = placeOf(hero, 'pelvis');
        const places = cloth.outside();
        const behind = places.filter(({ z }) => z > hips.z);
        expect(behind.length, `corners behind at ${speed} m/s, picture ${i}`).toBeLessThan(5);
        if (places.length > behind.length) ahead++;
      }
      expect(ahead, `pictures with a leg in front at ${speed} m/s`).toBeLessThan(3);
    }
  });
});

describe('the material of a body', () => {
  it('shows the pictures of the file', () => {
    const from = new MeshStandardMaterial({ map: new Texture(), normalMap: new Texture() });
    const material = bodyMaterial(createSharedUniforms(), from);
    if (!(material instanceof MeshLambertMaterial)) throw new Error('Another kind of material');
    expect(material.map).toBe(from.map);
    expect(material.normalMap).toBe(from.normalMap);
    expect(material.vertexColors).toBe(false);
  });
});

describe('?hero=', () => {
  it("names one of the bodies, and is the game's own without", () => {
    for (const name of ['makehuman', 'own', 'quaternius', 'pack']) {
      expect(readOptions(`?hero=${name}`).hero).toBe(name);
    }
    expect(readOptions('?hero=motion').hero).toBe('makehuman');
    expect(readOptions('').hero).toBe('makehuman');
  });
});
