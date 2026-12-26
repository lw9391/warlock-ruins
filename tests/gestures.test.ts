import { readFile } from 'node:fs/promises';
import { MeshBasicMaterial, Quaternion, Vector3, type Object3D } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import { SPELLS, type Spell } from '../game/spells.ts';
import {
  CAST_SPEED,
  HEAL_SIP_TICK,
  HEAL_TICKS,
  RUN_SPEED,
  SPRINT_SPEED,
  TICKS_PER_SECOND,
} from '../game/tuning.ts';
import { TICK_SECONDS } from '../render/blend.ts';
import { ACTS, type ActName } from '../render/heroes/acts.ts';
import { Hero } from '../render/heroes/hero.ts';
import { ORB } from '../render/heroes/staff.ts';
import { tinyBody } from './tiny-body.ts';

const file = await readFile('public/assets/characters/heroes/motion.glb');
const motion = await new GLTFLoader().parseAsync(new Uint8Array(file).buffer, '');
const newHero = (): Hero =>
  new Hero(tinyBody(), motion.scene, motion.animations, new MeshBasicMaterial());

const SPELL_NAMES = Object.keys(SPELLS) as Spell[];
const DEGREES = 180 / Math.PI;
/** Metres from the hand to the other end of the staff. */
const FOOT = 1.045;
/** Ways to go, in radians to the left of where the hero looks. */
const WAYS = { ahead: 0, left: Math.PI / 2, right: -Math.PI / 2, back: 2.6 } as const;

const find = (top: Object3D, name: string): Object3D => {
  const item = top.getObjectByName(name);
  if (!item) throw new Error(`No ${name}`);
  return item;
};

/** What there is to see in a picture. The hero looks to -Z, so ahead is below 0, and right above. */
interface Picture {
  readonly at: (bone: string) => Vector3;
  /** The turn of a bone in the one above it. */
  readonly inside: (bone: string) => Quaternion;
  readonly orb: Vector3;
  readonly staff: Vector3;
  readonly foot: Vector3;
  readonly flask: boolean;
}

function pictureOf(hero: Hero): Picture {
  const { root } = hero;
  root.updateMatrixWorld(true);
  const places = new Map<string, Vector3>();
  const turns = new Map<string, Quaternion>();
  root.traverse((item) => {
    places.set(item.name, item.getWorldPosition(new Vector3()));
    turns.set(item.name, item.quaternion.clone());
  });
  const orb = hero.orb(new Vector3());
  const hand = find(root, 'staff').getWorldPosition(new Vector3());
  const staff = orb.clone().sub(hand).divideScalar(ORB);
  return {
    at: (bone) => places.get(bone) ?? new Vector3(NaN),
    inside: (bone) => turns.get(bone) ?? new Quaternion(NaN),
    orb,
    staff,
    foot: hand.addScaledVector(staff, -FOOT),
    flask: find(root, 'flask').visible,
  };
}

/** Pictures of every tick of an act, the one before it first. Afterwards the hero goes on. */
function perform(name: ActName, seconds: number, speed = 0, way = 0): readonly Picture[] {
  const hero = newHero();
  hero.root.rotation.y = Math.PI;
  const tick = (): Picture => {
    hero.root.position.x -= Math.sin(way) * speed * TICK_SECONDS;
    hero.root.position.z -= Math.cos(way) * speed * TICK_SECONDS;
    hero.update(TICK_SECONDS, speed, way);
    return pictureOf(hero);
  };
  for (let i = 0; i < 90; i++) tick();
  const before = tick();
  hero.play(name);
  return [
    before,
    ...Array.from({ length: Math.round(seconds * TICKS_PER_SECOND) + 20 }, () => tick()),
  ];
}
const cast = (spell: Spell, speed = 0, way = 0): readonly Picture[] =>
  perform(spell, SPELLS[spell].ticks / TICKS_PER_SECOND, speed, way);
/** The picture of the tick in which the spell leaves. */
const releaseOf = (spell: Spell, pictures: readonly Picture[]): Picture =>
  pictures[SPELLS[spell].windup + 1] ?? raise();
const raise = (): never => {
  throw new Error('No such picture');
};

describe('the clips last as long as the rules say', () => {
  const secondsOf = (name: string): number =>
    motion.animations.find((clip) => clip.name === name)?.duration ?? NaN;

  it.each(SPELL_NAMES)('%s', (spell) => {
    expect(secondsOf(spell)).toBeCloseTo(SPELLS[spell].ticks / TICKS_PER_SECOND, 2);
    expect(ACTS[spell].seconds).toBeUndefined();
  });

  it('the drink', () => {
    expect(secondsOf('heal')).toBeCloseTo(HEAL_TICKS / TICKS_PER_SECOND, 2);
    expect(ACTS.heal.seconds).toBeUndefined();
  });
});

describe.each(Object.entries({ standing: 0, walking: CAST_SPEED }))('%s', (_, speed) => {
  it('Ember is thrust ahead, and leaves with the arm out', () => {
    const pictures = cast('ember', speed);
    const reach = pictures.map(({ at, orb }) => at('pelvis').z - orb.z);
    const release = reach[SPELLS.ember.windup + 1] ?? NaN;
    expect(release).toBeGreaterThan(1.3);
    expect(releaseOf('ember', pictures).staff.z).toBeLessThan(-0.9);
    // It is drawn back first, and shoots out within the last ticks.
    expect(release - (reach[SPELLS.ember.windup - 6] ?? 0)).toBeGreaterThan(0.3);
    expect(Math.max(...reach) - release).toBeLessThan(0.12);
  });

  it('Force sweeps from the right to the left, and leaves in the middle', () => {
    const pictures = cast('force', speed);
    const angles = pictures.map(({ staff }) => Math.atan2(staff.x, -staff.z) * DEGREES);
    const { windup } = SPELLS.force;
    expect(angles[windup - 6]).toBeGreaterThan(60);
    expect(Math.abs(angles[windup + 1] ?? NaN)).toBeLessThan(25);
    expect(angles[windup + 10]).toBeLessThan(-30);
  });

  it('Frost is rammed down from above', () => {
    const pictures = cast('frost', speed);
    const heights = pictures.map(({ foot }) => foot.y);
    const { windup } = SPELLS.frost;
    expect(Math.max(...heights.slice(0, windup))).toBeGreaterThan(0.45);
    expect(heights[windup + 1]).toBeLessThan(speed === 0 ? 0.04 : 0.25);
    expect(heights[windup + 1]).toBeGreaterThan(-0.04);
    expect(releaseOf('frost', pictures).staff.y).toBeGreaterThan(0.98);
  });

  it('the flask goes from the belt to the mouth and back, and is seen only then', () => {
    const pictures = perform('heal', HEAL_TICKS / TICKS_PER_SECOND, speed);
    const far = ({ at }: Picture): number =>
      at('middle_01_l').distanceTo(at('head').add(new Vector3(0, 0.03, -0.1)));
    const sip = pictures[HEAL_SIP_TICK] ?? raise();
    expect(far(sip)).toBeLessThan(0.2);
    expect(sip.flask).toBe(true);
    const seen = pictures.map(({ flask }) => flask);
    const [first, last] = [seen.indexOf(true), seen.lastIndexOf(true)];
    expect(seen.slice(first, last + 1).every(Boolean)).toBe(true);
    for (const i of [first, last]) {
      const { at } = pictures[i] ?? raise();
      expect(Math.abs(at('hand_l').y - at('pelvis').y), `at tick ${i}`).toBeLessThan(0.17);
    }
  });
});

describe('every gesture', () => {
  const all = (['ember', 'force', 'frost', 'heal'] as const).flatMap((name) =>
    (name === 'heal'
      ? (['stands', 'ahead'] as const)
      : (['stands', 'ahead', 'left', 'back'] as const)
    ).map((how) => [name, how] as const),
  );

  it.each(all)('%s, %s: nothing jumps, and the staff stays above the ground', (name, how) => {
    const ticks = name === 'heal' ? HEAL_TICKS : SPELLS[name].ticks;
    const [speed, way] = how === 'stands' ? [0, 0] : [CAST_SPEED, WAYS[how]];
    const pictures = perform(name, ticks / TICKS_PER_SECOND, speed, way);
    pictures.forEach((now, i) => {
      expect(now.foot.y, `staff at tick ${i}`).toBeGreaterThan(-0.05);
      const before = pictures[i - 1];
      if (!before) return;
      for (const bone of ['spine_01', 'spine_03', 'head', 'upperarm_r', 'lowerarm_r', 'hand_r']) {
        const turned = now.inside(bone).angleTo(before.inside(bone)) * DEGREES;
        expect(turned, `${bone} at tick ${i}`).toBeLessThan(28);
      }
      expect(now.staff.angleTo(before.staff) * DEGREES, `staff at tick ${i}`).toBeLessThan(28);
    });
  });

  it('keeps both feet where they stand', () => {
    for (const name of ['ember', 'force', 'frost', 'heal'] as const) {
      const pictures = perform(name, 1.6);
      const [first = raise()] = pictures;
      for (const [i, { at }] of pictures.entries()) {
        for (const ball of ['ball_l', 'ball_r']) {
          const slid = at(ball).distanceTo(first.at(ball));
          expect(slid, `${name}, ${ball} at tick ${i}`).toBeLessThan(0.025);
        }
      }
    }
  });
});

describe('walking one way and casting another', () => {
  /** Degrees from the hero's look to where a pair of bones faces, to the left. */
  const facing = ({ at }: Picture, pair: string): number => {
    const across = at(`${pair}_r`).sub(at(`${pair}_l`));
    return Math.atan2(across.z, across.x) * -DEGREES;
  };

  it.each(Object.entries(WAYS))('turns the hips %s, and the chest stays on the aim', (_, way) => {
    const { windup } = SPELLS.frost;
    const [walks, stands] = [cast('frost', CAST_SPEED, way), cast('frost')];
    const [now, wanted] = [releaseOf('frost', walks), releaseOf('frost', stands)];
    expect(Math.abs(facing(now, 'upperarm') - facing(wanted, 'upperarm'))).toBeLessThan(12);
    const hips = walks.slice(windup, windup + 30).map((picture) => facing(picture, 'thigh'));
    const goal = (Math.abs(way) > 1.8 ? way - Math.PI : way) * DEGREES;
    const mean = hips.reduce((sum, angle) => sum + angle, 0) / hips.length;
    expect(Math.abs(mean - goal)).toBeLessThan(15);
  });

  it.each(Object.entries(WAYS))('puts the feet down where they stay, going %s', (_, way) => {
    const pictures = cast('frost', CAST_SPEED, way).slice(20, 80);
    let [slid, stood] = [0, 0];
    pictures.forEach(({ at }, i) => {
      const before = pictures[i - 1];
      if (!before) return;
      const [left, right] = [at('ball_l'), at('ball_r')];
      const [low, ball] = left.y < right.y ? [left, 'ball_l'] : [right, 'ball_r'];
      const moved = low.clone().sub(before.at(ball)).setY(0).length();
      stood++;
      if (moved * TICKS_PER_SECOND > CAST_SPEED / 2) slid++;
    });
    // While one foot takes over from the other, both move a little.
    expect(slid / stood).toBeLessThan(0.25);
  });
});

describe('the staff on the run', () => {
  /** How far ahead of the hips the right wrist and the left foot are, in metres. */
  const goes = (speed: number) => {
    const hero = newHero();
    hero.root.rotation.y = Math.PI;
    const pictures: Picture[] = [];
    for (let i = 0; i < 150; i++) {
      hero.root.position.z -= speed * TICK_SECONDS;
      hero.update(TICK_SECONDS, speed);
      if (i >= 90) pictures.push(pictureOf(hero));
    }
    const ahead = (bone: string) => pictures.map(({ at }) => at('pelvis').z - at(bone).z);
    return { pictures, wrist: ahead('hand_r'), foot: ahead('foot_l') };
  };
  const range = (values: readonly number[]): number => Math.max(...values) - Math.min(...values);

  it.each([RUN_SPEED, SPRINT_SPEED])('swings with the left leg at %s m/s', (speed) => {
    const { pictures, wrist, foot } = goes(speed);
    expect(range(wrist)).toBeGreaterThan(0.35);
    // As one goes ahead so does the other: they go together.
    const mean = (values: readonly number[]) =>
      values.reduce((sum, x) => sum + x, 0) / values.length;
    const [w, f] = [mean(wrist), mean(foot)];
    const together = mean(wrist.map((x, i) => (x - w) * ((foot[i] ?? 0) - f)));
    expect(together / (range(wrist) * range(foot))).toBeGreaterThan(0.05);
    // At the side and nearly level, but never into the ground nor over the head.
    for (const { staff, foot: end, at, orb } of pictures) {
      expect(end.y).toBeGreaterThan(0.2);
      expect(orb.y).toBeLessThan(at('head').y + 0.05);
      expect(staff.z).toBeLessThan(-0.7);
    }
    expect(range(pictures.map(({ staff }) => Math.asin(staff.y) * DEGREES))).toBeGreaterThan(12);
  });

  it('swings more the faster it goes', () => {
    const [walk, run, sprint] = [1.4, RUN_SPEED, SPRINT_SPEED].map((speed) =>
      range(goes(speed).wrist),
    );
    expect(run).toBeGreaterThan((walk ?? 0) + 0.1);
    expect(sprint).toBeGreaterThan(run ?? 0);
  });
});
