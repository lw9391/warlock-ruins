import { readFile } from 'node:fs/promises';
import { MeshBasicMaterial, Quaternion, SkinnedMesh, Vector3, type Object3D } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import { ROLL_SPEED, ROLL_TICKS, ROLL_WAIT_TICKS, RUN_SPEED } from '../game/tuning.ts';
import { Hero } from '../render/heroes/hero.ts';
import { realBody } from './real-body.ts';
import { SKELETON, tinyBody } from './tiny-body.ts';

/**
 * The roll backwards is made by tools/assets/heroes/motion/roll_back.py. Here it is played as the
 * game plays it: over the ground, at the speeds of the rules, by a body that stood still.
 */
const file = await readFile('public/assets/characters/heroes/motion.glb');
const motion = await new GLTFLoader().parseAsync(new Uint8Array(file).buffer, '');

const TICK = 1 / 60;
/** From the start until the fade after the roll is over. */
const WHOLE = 50;
const SIDES = ['l', 'r'] as const;
const DEGREES = 180 / Math.PI;
const BONES = SKELETON.map(({ name }) => name).filter((name) => !name.startsWith('robe_'));
const LEFT = new Vector3(1, 0, 0);
const UP = new Vector3(0, 1, 0);

const find = (top: Object3D, name: string): Object3D => {
  const item = top.getObjectByName(name);
  if (!item) throw new Error(`No ${name}`);
  return item;
};
const rest = tinyBody();
const restTurns = new Map(
  BONES.map((name) => [name, find(rest, name).getWorldQuaternion(new Quaternion()).invert()]),
);

/** One picture of a body. It faces -Z and rolls towards +Z. */
interface Picture {
  /** Where a bone is in the world. */
  readonly at: (bone: string) => Vector3;
  /** How a bone is turned from rest, seen from the player: left +X, up +Y, ahead +Z. */
  readonly turned: (bone: string) => Quaternion;
  /** How a bone is turned in the one above it. */
  readonly inside: (bone: string) => Quaternion;
}

function pictureOf(hero: Hero): Picture {
  const { root } = hero;
  root.updateMatrixWorld(true);
  const facing = root.quaternion.clone().invert();
  const places = new Map(
    BONES.map((name) => [name, find(root, name).getWorldPosition(new Vector3())]),
  );
  const turns = new Map(
    BONES.map((name) => {
      const turn = find(root, name).getWorldQuaternion(new Quaternion()).premultiply(facing);
      return [name, turn.multiply(restTurns.get(name) ?? new Quaternion())];
    }),
  );
  const inside = new Map(BONES.map((name) => [name, find(root, name).quaternion.clone()]));
  const get =
    <T extends { clone(): T }>(all: ReadonlyMap<string, T>) =>
    (bone: string): T => {
      const value = all.get(bone);
      if (!value) throw new Error(`No ${bone}`);
      return value.clone();
    };
  return { at: get(places), turned: get(turns), inside: get(inside) };
}

const speedIn = (tick: number): number =>
  tick < 1 || tick > ROLL_TICKS
    ? 0
    : ROLL_SPEED.first + ((ROLL_SPEED.last - ROLL_SPEED.first) * (tick - 1)) / (ROLL_TICKS - 1);

interface Then {
  /** Metres per second at which the player runs on ahead after the roll. */
  readonly runs?: number;
  /** Something that is done at a tick. */
  readonly at?: number;
  readonly does?: 'roll' | 'ember';
  readonly before?: 'ember';
  readonly ticks?: number;
}

/** Rolls back and returns every picture, the one before the roll first. */
function roll(hero: Hero, then: Then = {}, look: (tick: number) => void = () => {}): Picture[] {
  const { root } = hero;
  root.position.set(0, 0, 0);
  root.rotation.y = Math.PI;
  for (let i = 0; i < 60; i++) hero.update(TICK, 0);
  if (then.before) {
    hero.act(then.before, 0);
    for (let i = 0; i < 15; i++) hero.update(TICK, 0);
  }
  const pictures = [pictureOf(hero)];
  hero.act('roll', 0);
  let started = 0;
  for (let tick = 1; tick <= (then.ticks ?? WHOLE); tick++) {
    if (then.does && tick === then.at) {
      hero.act(then.does, 0);
      if (then.does === 'roll') started = tick - 1;
    }
    const back = speedIn(tick - started);
    const runs = back === 0 ? (then.runs ?? 0) : 0;
    root.position.z += (back - runs) * TICK;
    hero.update(TICK, back + runs);
    pictures.push(pictureOf(hero));
    look(tick);
  }
  return pictures;
}

const newHero = (body: Object3D = tinyBody()): Hero =>
  new Hero(body, motion.scene, motion.animations, new MeshBasicMaterial());

const pairs = (pictures: readonly Picture[]): [Picture, Picture, number][] =>
  pictures.slice(1).map((now, i) => [pictures[i] ?? now, now, i + 1]);

const pictures = roll(newHero());
const picture = (tick: number): Picture => {
  const found = pictures[tick];
  if (!found) throw new Error(`No picture ${tick}`);
  return found;
};

describe('the roll backwards', () => {
  it('turns the body over backwards exactly once, and never the other way', () => {
    /** Where the hips point up, seen from the side: 0 is up, and 90 lies on the back. */
    const over = ({ turned }: Picture): number => {
      const up = UP.clone().applyQuaternion(turned('pelvis'));
      return Math.atan2(-up.z, up.y) * DEGREES;
    };
    let turned = 0;
    for (const [before, now, tick] of pairs(pictures)) {
      const step = ((over(now) - over(before) + 540) % 360) - 180;
      expect(step, `tick ${tick}`).toBeGreaterThan(-2);
      expect(step, `tick ${tick}`).toBeLessThan(25);
      turned += step;
    }
    expect(turned).toBeGreaterThan(355);
    expect(turned).toBeLessThan(365);
  });

  it('goes over the left shoulder, and not over the head', () => {
    // From where the chest lies on its back until it is nearly upside down.
    const over = [17, 18, 19, 20].map(picture);
    for (const { at, turned } of over) {
      expect(Math.abs(UP.clone().applyQuaternion(turned('spine_03')).y)).toBeLessThan(0.75);
      expect(at('upperarm_l').y).toBeLessThan(at('upperarm_r').y - 0.1);
      expect(at('upperarm_l').y).toBeLessThan(at('head').y - 0.05);
    }
    expect(Math.min(...over.map(({ at }) => at('upperarm_l').y))).toBeLessThan(0.15);
  });

  it('keeps the feet where they stand, before the roll and after it', () => {
    const [start, end] = [picture(0), picture(WHOLE)];
    // DESIGN, section 2: about 4.5 m.
    expect(end.at('pelvis').z - start.at('pelvis').z).toBeCloseTo(4.5, 1);
    for (const [bone, leaves, lands] of [
      ['ball_l', 5, 30],
      ['ball_r', 7, 36],
    ] as const) {
      // At the start the fade from standing pulls them along, by up to 6 cm.
      for (const [first, last, home, limit] of [
        [0, leaves, start, 0.07],
        [lands, WHOLE, end, 0.04],
      ] as const) {
        for (let tick = first; tick <= last; tick++) {
          const away = picture(tick).at(bone).distanceTo(home.at(bone));
          expect(away, `${bone} at tick ${tick}`).toBeLessThan(limit);
        }
      }
      // In between it is in the air.
      expect(picture(18).at(bone).y).toBeGreaterThan(0.4);
    }
  });

  it('pushes with the left hand, which stays in its place', () => {
    const places = [19, 20, 21, 22, 23, 24, 25].map((tick) => picture(tick).at('hand_l'));
    for (const place of places) {
      expect(place.y).toBeLessThan(0.13);
      expect(place.distanceTo(places[3] ?? place)).toBeLessThan(0.04);
    }
  });

  it.each(['own', 'makehuman', 'quaternius'])(
    'stays above the floor with the body %s',
    async (name) => {
      const hero = newHero(await realBody(name));
      let mesh: SkinnedMesh | undefined;
      hero.root.traverse((item) => {
        if (item instanceof SkinnedMesh) mesh = item as SkinnedMesh;
      });
      if (!mesh) throw new Error('No body');
      const { geometry, skeleton, matrixWorld } = mesh;
      const skin = mesh;
      const [position, index, weight] = ['position', 'skinIndex', 'skinWeight'].map((key) =>
        geometry.getAttribute(key),
      );
      if (!position || !index || !weight) throw new Error('No skin');
      // The skirt gives way, and lies on the ground. Wide sleeves do as well, a little.
      const share = (corner: number, bones: RegExp): number =>
        [0, 1, 2, 3].reduce((sum, k) => {
          const bone = skeleton.bones[index.getComponent(corner, k)]?.name ?? '';
          return sum + (bones.test(bone) ? weight.getComponent(corner, k) : 0);
        }, 0);
      const corners = Array.from({ length: position.count }, (_, i) => i)
        .filter((i) => share(i, /^robe_/) < 0.1)
        .map((i) => ({ i, deepest: share(i, /^(lower|upper)arm_/) > 0.5 ? -0.09 : -0.045 }));
      const place = new Vector3();
      roll(hero, {}, (tick) => {
        skeleton.update();
        let worst = { below: 0, corner: 0 };
        for (const { i, deepest } of corners) {
          place.fromBufferAttribute(position, i);
          skin.applyBoneTransform(i, place);
          const below = deepest - place.applyMatrix4(matrixWorld).y;
          if (below > worst.below) worst = { below, corner: i };
        }
        expect(worst, `tick ${tick}`).toEqual({ below: 0, corner: 0 });
      });
    },
  );

  it('keeps both ends of the staff off the ground', () => {
    const hero = newHero();
    roll(hero, {}, (tick) => {
      const staff = find(hero.root, 'staff');
      // The orb, and the metal foot.
      expect(staff.localToWorld(new Vector3(0, 0.86, 0)).y, `orb at tick ${tick}`).toBeGreaterThan(
        0.075,
      );
      expect(
        staff.localToWorld(new Vector3(0, -1.045, 0)).y,
        `foot at tick ${tick}`,
      ).toBeGreaterThan(-0.01);
    });
  });

  it('bends elbows and knees around their hinges only, and no joint too far', () => {
    /** Degrees between two parts of a limb, and how far they bend to the side. */
    const bend = ({ at, turned }: Picture, [a, b, c]: readonly [string, string, string]) => {
      const [upper, lower] = [at(b).sub(at(a)), at(c).sub(at(b))].map((way) =>
        way.normalize().applyAxisAngle(UP, Math.PI),
      );
      const [restA, restB, restC] = [a, b, c].map((name) =>
        find(rest, name).getWorldPosition(new Vector3()),
      );
      if (!upper || !lower || !restA || !restB || !restC) throw new Error('No limb');
      // Legs are nearly straight at rest, but knees lie across the body.
      const hinge = a.startsWith('thigh')
        ? LEFT.clone()
        : restB.clone().sub(restA).cross(restC.clone().sub(restB)).normalize();
      hinge.applyQuaternion(turned(a));
      const angle = upper.angleTo(lower) * DEGREES;
      const across = upper.clone().cross(lower);
      return { angle: Math.sign(across.dot(hinge)) * angle, aside: Math.abs(lower.dot(hinge)) };
    };
    pictures.forEach((one, tick) => {
      const where = `at tick ${tick}`;
      for (const side of SIDES) {
        const knee = bend(one, [`thigh_${side}`, `calf_${side}`, `foot_${side}`]);
        expect(knee.angle, `knee ${side} ${where}`).toBeGreaterThan(0);
        expect(knee.angle, `knee ${side} ${where}`).toBeLessThan(140);
        expect(knee.aside, `knee ${side} ${where}`).toBeLessThan(0.2);
        const elbow = bend(one, [`upperarm_${side}`, `lowerarm_${side}`, `hand_${side}`]);
        expect(elbow.angle, `elbow ${side} ${where}`).toBeGreaterThan(0);
        expect(elbow.angle, `elbow ${side} ${where}`).toBeLessThan(140);
        expect(elbow.aside, `elbow ${side} ${where}`).toBeLessThan(0.2);
        const wrist = [
          one.at(`lowerarm_${side}`),
          one.at(`hand_${side}`),
          one.at(`middle_01_${side}`),
        ];
        const [from = new Vector3(), at = new Vector3(), to = new Vector3()] = wrist;
        const bent = at.clone().sub(from).angleTo(to.clone().sub(at)) * DEGREES;
        expect(bent, `wrist ${side} ${where}`).toBeLessThan(75);
      }
      // From the hips to the head, a back rounds by no more than this.
      const back = one.turned('pelvis').invert().multiply(one.turned('head'));
      expect(2 * Math.acos(Math.min(1, Math.abs(back.w))) * DEGREES, `back ${where}`).toBeLessThan(
        155,
      );
    });
  });

  it.each<[string, Then]>([
    ['from standing to standing', {}],
    ['into running', { runs: RUN_SPEED, ticks: 70 }],
    ['into a cast', { at: ROLL_TICKS + 1, does: 'ember', ticks: 80 }],
    ['into the next roll', { at: ROLL_TICKS + ROLL_WAIT_TICKS + 1, does: 'roll', ticks: 100 }],
    ['out of a cast', { before: 'ember' }],
  ])('goes %s without a jump between two pictures', (_, then) => {
    const all = roll(newHero(), then);
    for (const [before, now, tick] of pairs(all)) {
      for (const bone of BONES) {
        const angle = before.inside(bone).angleTo(now.inside(bone)) * DEGREES;
        expect(angle, `${bone} at tick ${tick}`).toBeLessThan(45);
      }
      for (const bone of ['pelvis', 'head']) {
        const moved = now.at(bone).distanceTo(before.at(bone));
        expect(moved, `${bone} at tick ${tick}`).toBeLessThan(0.25);
      }
      for (const bone of ['hand_l', 'hand_r', 'ball_l', 'ball_r']) {
        const moved = now.at(bone).distanceTo(before.at(bone));
        expect(moved, `${bone} at tick ${tick}`).toBeLessThan(0.45);
      }
    }
  });

  it('comes out crouched over its feet, from where it can stand or run', () => {
    const { at, turned } = picture(ROLL_TICKS);
    const feet = SIDES.map((side) => at(`foot_${side}`).z);
    expect(at('pelvis').z).toBeGreaterThan(Math.min(...feet) - 0.1);
    expect(at('pelvis').z).toBeLessThan(Math.max(...feet) + 0.1);
    expect(at('head').y).toBeGreaterThan(at('pelvis').y + 0.25);
    // It looks ahead again.
    const ahead = new Vector3(0, 0, 1).applyQuaternion(turned('head'));
    expect(ahead.z).toBeGreaterThan(0.8);
    // And then it stands like one that has stood all the time.
    const other = newHero();
    for (let i = 0; i < 60 + WHOLE; i++) other.update(TICK, 0);
    const [stood, end] = [pictureOf(other), picture(WHOLE)];
    for (const bone of BONES) {
      expect(end.inside(bone).angleTo(stood.inside(bone)) * DEGREES, bone).toBeLessThan(1);
    }
  });

  it('lets the skirt down as the body stands up', () => {
    const hero = newHero();
    const strips = ['front_l', 'front_r'].map((place) => find(hero.root, `robe_${place}_2`));
    const lift = (): number =>
      Math.max(
        ...strips.map((strip) => {
          const along = UP.clone().applyQuaternion(strip.getWorldQuaternion(new Quaternion()));
          return along.angleTo(new Vector3(0, -1, 0)) * DEGREES;
        }),
      );
    roll(hero, {}, (tick) => {
      // It once stood out like a table, still by 70 degrees after 0.8 s.
      if (tick >= 48) expect(lift(), `tick ${tick}`).toBeLessThan(40);
    });
  });
});
