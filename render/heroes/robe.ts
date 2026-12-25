import { Quaternion, Vector3, type Object3D } from 'three';
import { boneOf, placeIn } from './pose.ts';
import { left, swing, type Spring } from './spring.ts';

/** In order around the body, from the left front. */
const PLACES = ['front_l', 'side_l', 'back_l', 'back_r', 'side_r', 'front_r'] as const;

/** How the cloth swings: radians per second, and how soon it rests (1 is at once). */
const PACE = 9;
const DAMPING = 0.6;
/** Radians that each metre per second of speed blows the upper and the lower half back. */
const WIND = [0.012, 0.02] as const;
const MOST_WIND = 0.16;
/** How much of the body's tilt the cloth makes up for by hanging down. */
const HANG = 0.6;
const MOST_HANG = 0.4;
/** How much of the upper half's swing the lower half takes over. */
const FOLLOW = 0.45;
/** Radians that the cloth may fall inwards from rest, and how high it can be lifted. */
const INWARDS = 0.14;
const HIGHEST = 1.9;
/** Fastest swing, in radians per second, that a leg can give to the cloth. */
const KICK = 1.2;
/**
 * Where both thighs go one way, as in a crouch or a roll, the whole skirt goes with them. It keeps
 * this many radians behind them, so that walking and running, whose legs go against each other,
 * never tilt it. It swings as above.
 */
const BEHIND_LEGS = 0.9;
const TILT = { pace: 24, damping: 0.8 } as const;
/**
 * A skirt that was tilted falls back as one heavy piece: its strips swing faster by this share for
 * each radian, and are calm again after about so many seconds. Else its front stays up like a table.
 */
const FALL = 4;
const CALM = 0.5;

/**
 * Points along each leg that must stay inside: bone, next bone, share of the way, thickness. The
 * bones lie near the front of the leg, so the thickness has to reach the calf and the heel.
 */
const LEG = [
  ['thigh', 'calf', 0.55, 0.03],
  ['thigh', 'calf', 0.8, 0.06],
  ['calf', 'foot', 0, 0.08],
  ['calf', 'foot', 0.25, 0.09],
  ['calf', 'foot', 0.5, 0.09],
  ['calf', 'foot', 0.75, 0.08],
  ['calf', 'foot', 1, 0.08],
  // The heel, the ball and the toes.
  ['calf', 'foot', 1.12, 0.09],
  ['foot', 'ball', 1, 0.06],
  ['foot', 'ball', 1.35, 0.05],
] as const;

/** Metres to either side of a leg's middle that the cloth has to clear as well. */
const WIDTH = 0.06;

interface Half {
  readonly bone: Object3D;
  /** Turns from rest: of the bone in the body, and in the bone above it. */
  readonly rest: Quaternion;
  /** Angle outwards from hanging straight down, when at rest. */
  readonly restAngle: number;
  readonly length: number;
  /** The angle now. */
  readonly spring: Spring;
}

interface Strip {
  /** Radians around the body, from the front towards the left. */
  readonly angle: number;
  readonly outwards: Vector3;
  /** Turning around this lifts the strip outwards. */
  readonly axis: Vector3;
  /** Where the strip hangs, seen from the hips. */
  readonly top: Vector3;
  /** The same as the skirt is lifted now: metres outwards and up. */
  readonly hung: { out: number; up: number };
  readonly halves: readonly [Half, Half];
}

/** One of the two strips on either side of a direction. */
interface Side {
  readonly strip: Strip;
  /** How near it is, from 0 to 1. The two add up to 1. */
  readonly share: number;
  /** How far the cloth moves outwards there when this strip moves outwards by one. */
  readonly pull: number;
}

/** A place in the cloth: metres out from where it hangs, and down. */
interface Place {
  readonly out: number;
  readonly down: number;
}

const DOWN = new Vector3(0, -1, 0);
const LEFT = new Vector3(1, 0, 0);
/** Lifting is worked out from angles, which are not quite even over the cloth: repeated so often. */
const ROUNDS = 5;

const sum = (sides: readonly Side[], of: (side: Side) => number): number =>
  sides.reduce((total, side) => total + of(side), 0);

/**
 * The skirts of the robe: six strips of two bones each, hanging from the hips. Every strip swings
 * outwards and back like a damped pendulum. After that the legs push it out of their way, so that
 * no leg is ever outside, whatever the frame rate.
 */
export class Robe {
  readonly #space: Object3D;
  readonly #pelvis: Object3D;
  readonly #pelvisRest: Quaternion;
  readonly #strips: readonly Strip[];
  readonly #legs: readonly (readonly [Object3D, Object3D, number, number])[];
  readonly #thighs: readonly (readonly [Object3D, Object3D])[];
  /** Radians that the whole skirt is lifted forwards, with the legs. */
  readonly #tilt: Spring = { value: 0, speed: 0 };
  /** How far it was lifted a moment ago. */
  #tilted = 0;

  /** `space` is the body in its resting pose. */
  constructor(space: Object3D) {
    this.#space = space;
    space.updateMatrixWorld(true);
    this.#pelvis = boneOf(space, 'pelvis');
    this.#pelvisRest = this.#turnIn(this.#pelvis);
    const hips = placeIn(space, this.#pelvis, new Vector3());
    this.#strips = PLACES.map((place) => this.#strip(place, hips));
    this.#thighs = ['l', 'r'].map((side) => [
      boneOf(space, `thigh_${side}`),
      boneOf(space, `calf_${side}`),
    ]);
    this.#legs = ['l', 'r'].flatMap((side) =>
      LEG.map(
        ([from, to, share, thick]) =>
          [boneOf(space, `${from}_${side}`), boneOf(space, `${to}_${side}`), share, thick] as const,
      ),
    );
  }

  /** Lets the cloth hang still. */
  reset(): void {
    this.#tilt.value = this.#tilt.speed = this.#tilted = 0;
    for (const { halves } of this.#strips) {
      for (const { spring, restAngle } of halves) {
        spring.value = restAngle;
        spring.speed = 0;
      }
    }
  }

  /** Call after the other bones are in their pose. `speed` is in metres per second. */
  update(seconds: number, speed: number): void {
    // With the parents: the view has moved and turned them since the last picture.
    this.#space.updateWorldMatrix(true, true);
    // From here on everything is seen from the hips, as if they were upright.
    const hips = placeIn(this.#space, this.#pelvis, new Vector3());
    const upright = this.#turnIn(this.#pelvis).multiply(this.#pelvisRest.clone().invert()).invert();
    swing(this.#tilt, this.#withLegs(upright), TILT.pace, TILT.damping, seconds);
    this.#tilted = Math.max(Math.abs(this.#tilt.value), this.#tilted * left(seconds, CALM));
    const pace = PACE * (1 + FALL * this.#tilted);
    // And as if the skirt had not been lifted.
    const lifted = this.#lifted().invert();
    upright.premultiply(lifted);
    for (const { top, outwards, hung } of this.#strips) {
      const place = top.clone().applyQuaternion(lifted);
      hung.out = place.dot(outwards);
      hung.up = place.y;
    }
    const down = DOWN.clone().applyQuaternion(upright);
    const seen = (bone: Object3D): Vector3 =>
      placeIn(this.#space, bone, new Vector3()).sub(hips).applyQuaternion(upright);

    const before = this.#strips.map(({ halves }) => halves.map(({ spring }) => spring.value));
    for (const { outwards, halves } of this.#strips) {
      const [upper, lower] = halves;
      const hang = limit(down.dot(outwards) * HANG, MOST_HANG);
      const wind = WIND.map((share) => -outwards.z * Math.min(MOST_WIND, share * speed));
      const lift = upper.spring.value - upper.restAngle;
      swing(upper.spring, upper.restAngle + hang + (wind[0] ?? 0), pace, DAMPING, seconds);
      const target = lower.restAngle + hang + (wind[1] ?? 0) + lift * FOLLOW;
      swing(lower.spring, target, pace, DAMPING, seconds);
      for (const { spring, restAngle } of halves) {
        const inside = Math.min(HIGHEST, Math.max(restAngle - INWARDS, spring.value));
        if (inside !== spring.value) spring.speed = 0;
        spring.value = inside;
      }
    }

    const points = this.#legs.map(
      ([from, to, share, thick]) => [seen(from).lerp(seen(to), share), thick] as const,
    );
    // The upper half first, because the lower one hangs from it.
    for (const [point, thick] of points) this.#clear(point, thick, 0);
    for (const [point, thick] of points) this.#clear(point, thick, 1);

    this.#strips.forEach(({ halves }, i) => {
      halves.forEach(({ spring }, k) => {
        const pushed = spring.value - (before[i]?.[k] ?? 0);
        if (seconds > 0 && pushed / seconds > spring.speed) {
          spring.speed = Math.max(spring.speed, Math.min(KICK, pushed / seconds));
        }
      });
    });
    this.#write();
  }

  /** How far the skirt goes with the legs. `upright` turns the hips back to rest. */
  #withLegs(upright: Quaternion): number {
    const [one = 0, other = 0] = this.#thighs.map(([hip, knee]) => {
      const along = placeIn(this.#space, knee, new Vector3())
        .sub(placeIn(this.#space, hip, new Vector3()))
        .applyQuaternion(upright);
      return Math.atan2(along.z, -along.y);
    });
    if (one * other <= 0) return 0;
    return Math.sign(one) * Math.max(0, Math.min(Math.abs(one), Math.abs(other)) - BEHIND_LEGS);
  }

  /** The turn of the whole skirt with the legs. */
  #lifted(): Quaternion {
    return new Quaternion().setFromAxisAngle(LEFT, -this.#tilt.value);
  }

  /**
   * Lifts one half of the cloth until a point of a leg lies inside of it. Three directions are
   * looked at, because a leg is wide, and because the cloth also shifts sideways as it is lifted.
   */
  #clear(point: Vector3, thick: number, half: 0 | 1): void {
    const away = Math.hypot(point.x, point.z);
    const wide = Math.min(0.5, WIDTH / Math.max(away, 1e-6));
    for (const turn of [-wide, 0, wide]) {
      const sides = this.#sides(Math.atan2(point.x, point.z) + turn);
      const radius = sum(sides, ({ strip, share }) => share * strip.hung.out);
      const top = sum(sides, ({ strip, share }) => share * strip.hung.up);
      const seen = { out: away - radius, down: top - point.y };
      // What lies beyond the knee is the business of the lower half.
      const upper = Math.hypot(seen.out, seen.down) <= this.#upperLength(sides) + thick;
      if (upper === (half === 0)) this.#lift(sides, half, seen, thick);
    }
  }

  #upperLength(sides: readonly Side[]): number {
    return sum(sides, ({ strip, share }) => share * strip.halves[0].length);
  }

  /** Lifts one half of the cloth, each strip by its share, until the point lies inside of it. */
  #lift(sides: readonly Side[], half: 0 | 1, point: Place, thick: number): void {
    const total = sum(sides, ({ pull }) => pull * pull);
    for (let round = 0; round < ROUNDS; round++) {
      const start = half === 0 ? { out: 0, down: 0 } : this.#end(sides, 0);
      const end = this.#end(sides, half);
      const [out, down] = [point.out - start.out, point.down - start.down];
      const beside = Math.asin(Math.min(1, thick / Math.max(Math.hypot(out, down), 1e-6)));
      const needed = Math.min(HIGHEST, Math.atan2(out, down) + beside);
      const missing = needed - Math.atan2(end.out - start.out, end.down - start.down);
      if (missing <= 1e-3) return;
      for (const { strip, pull } of sides) {
        const { spring } = strip.halves[half];
        spring.value = Math.min(HIGHEST, spring.value + (missing * pull) / total);
      }
    }
  }

  /**
   * Where the upper or the lower half of the cloth ends between two strips. At rest the cloth is
   * round; from there each strip moves it by its share, as it moves a skin that is bound to it.
   */
  #end(sides: readonly Side[], half: 0 | 1): Place {
    let [out, down] = [0, 0];
    for (const { strip, share, pull } of sides) {
      for (const { length, restAngle, spring } of strip.halves.slice(0, half + 1)) {
        const rest = Math.sin(restAngle) * length;
        out += share * rest + pull * (Math.sin(spring.value) * length - rest);
        down += share * Math.cos(spring.value) * length;
      }
    }
    return { out, down };
  }

  #sides(angle: number): readonly Side[] {
    const strips = this.#strips;
    const full = 2 * Math.PI;
    const turned = ({ angle: other }: Strip): number => (((angle - other) % full) + full) % full;
    // The strip last passed on the way round, and the next one.
    const first = strips.reduce((best, strip) => (turned(strip) < turned(best) ? strip : best));
    const second = strips[(strips.indexOf(first) + 1) % strips.length] ?? first;
    const wide = (((second.angle - first.angle) % full) + full) % full;
    const share = turned(first) / wide;
    return [
      { strip: first, share: 1 - share, pull: (1 - share) * Math.cos(turned(first)) },
      { strip: second, share, pull: share * Math.cos(wide - turned(first)) },
    ];
  }

  #write(): void {
    const lifted = this.#lifted();
    for (const { axis, halves } of this.#strips) {
      let above = this.#pelvisRest;
      for (const { bone, rest, restAngle, spring } of halves) {
        const turn = new Quaternion()
          .setFromAxisAngle(axis, spring.value - restAngle)
          .premultiply(lifted)
          .multiply(rest);
        bone.quaternion.copy(above).invert().multiply(turn);
        above = turn;
      }
    }
  }

  #strip(place: string, hips: Vector3): Strip {
    const bones = [boneOf(this.#space, `robe_${place}_1`), boneOf(this.#space, `robe_${place}_2`)];
    const [start, knee] = bones.map((bone) => placeIn(this.#space, bone, new Vector3()).sub(hips));
    const [first, second] = bones;
    if (!start || !knee || !first || !second) throw new Error(`No robe at ${place}`);
    const outwards = new Vector3(start.x, 0, start.z);
    const hung = { out: outwards.length(), up: start.y };
    outwards.normalize();
    const along = knee.clone().sub(start);
    const angle = Math.atan2(along.dot(outwards), -along.y);
    const half = (bone: Object3D): Half => ({
      bone,
      rest: this.#turnIn(bone),
      restAngle: angle,
      length: along.length(),
      spring: { value: angle, speed: 0 },
    });
    return {
      angle: Math.atan2(outwards.x, outwards.z),
      outwards,
      axis: DOWN.clone().cross(outwards),
      top: start,
      hung,
      halves: [half(first), half(second)],
    };
  }

  /** The turn of a bone, seen from the body. */
  #turnIn(bone: Object3D): Quaternion {
    const turn = bone.getWorldQuaternion(new Quaternion());
    return this.#space.getWorldQuaternion(new Quaternion()).invert().multiply(turn);
  }
}

const limit = (x: number, most: number): number => Math.min(most, Math.max(-most, x));
