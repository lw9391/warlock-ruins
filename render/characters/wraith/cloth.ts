import { Quaternion, Vector3 } from 'three';
import { clothBone, CLOSED, COLUMNS, facing, ROWS, type Held, type Rig } from './rig.ts';

/** A piece that holds the cloth: places of the resting body turn around `pivot` and go to `place`. */
export interface Frame {
  readonly pivot: Vector3;
  readonly place: Vector3;
  readonly turn: Quaternion;
}

/** What pulls at the cloth during one step. Everything with the axes of the world. */
export interface Pull {
  readonly mask: Frame;
  readonly shoulders: Frame;
  /** Where the shoulders face. */
  readonly yaw: number;
  /** Radians that they lean ahead. */
  readonly lean: number;
  readonly spread: number;
  readonly fold: number;
  /** 1 while something holds it, 0 when nothing does any more. */
  readonly hold: number;
  /** Metres that the root has moved in this step. */
  readonly moved: Vector3;
  /** The wind, in metres per second. */
  readonly wind: Vector3;
  /** Everything streams to here, so strongly (0 to 1). */
  readonly towards: Vector3;
  readonly stream: number;
  /** Seconds, for the breeze that never stops. */
  readonly age: number;
}

/** How much each point of the first two rows goes with the mask, from the front to the back. */
const WITH_MASK = [
  [1, 1, 1, 0.85, 0.5],
  [0.55, 0.5, 0.42, 0.35, 0.2],
] as const;
/** The first row that hangs freely. */
const FREE = 3;
/** The last row before the cloth is torn into rags. */
const WHOLE = 6;
/** For each row: how strongly it is pulled into shape, in 1/s². The tips are the softest. */
const SHAPE = [0, 0, 0, 95, 62, 44, 32, 25, 20] as const;
/** How far outwards each row goes when it is spread, as a share of its length. */
const SPREADS = [0, 0, 0, 0.3, 0.5, 0.65, 0.75, 0.75, 0.7] as const;
/** Spread, it is flat like a kite: so much of that at the front and the back, and more at its sides. */
const KITE = { front: 0.2, side: 1.0 } as const;
/** Spread cloth is taut: so much more strongly it is pulled into shape. */
const TAUT = 1.6;
/** Metres that the shoulders go outwards when spread, up at their points, and inwards when folded. */
const SHOULDERS = { out: 0.07, up: 0.06, in: 0.1 } as const;
/** How much of the shoulders' lean the first free rows take over. */
const LEANS = [1, 1, 1, 0.7, 0.4, 0.2, 0, 0, 0] as const;
/** m/s²: cloth with nobody in it weighs little. Dead, it weighs what cloth weighs. */
const WEIGHT = { held: 3.2, dead: 10.5 } as const;
/** How strongly air takes the cloth along, in 1/s. */
const DRAG = { held: 3.9, dead: 1.1 } as const;
/** m/s² with which the rows stream to the mask in the wind-up. */
const STREAM = [0, 0, 0, 0, 0, 0, 1.5, 4, 8] as const;
/** The breeze: m/s² at the tips, radians per second, and how much later it comes to each row. */
const BREEZE = { strong: 1.5, pace: 2.7, later: 0.75 } as const;
/** Air that runs along the cloth makes waves in it: m/s² at the tips in a wind of `full` metres per
 * second, radians per second, and radians from row to row and from column to column. */
const FLUTTER = { strong: 6.5, full: 3, pace: 8.5, row: 1.05, column: 0.55 } as const;
/** Seconds that each row turns later than the one above it, and radians it may lag behind. */
const TURNS = { time: 0.075, most: 0.42 } as const;
/** How far apart neighbours of one row can be, as a share of rest. Rags are free of each other. */
const APART = [1, 1, 1, 1.08, 1.1, 1.16, 1.4, 2.1, 3] as const;
const APART_SPREAD = 1.3;
const TOGETHER = 0.3;
/** Two points of a column with one between them: how near they can be, as a share of the way along
 * the cloth. Heavy cloth bends in wide curves; only on the floor it crumples. */
const BENDS = { held: 0.88, dead: 0.35 } as const;
/** The least distance of a point from the middle of its row, on its own side, as a share of rest. */
const HOLLOW = { held: 0.45, folded: 0.4, dead: 0.3 } as const;
/** How much a row stays level although the cloth bends, as a share of the way to the row above. */
const UPRIGHT = 0.35;
/** The cloth never rises steeper than this above the row it hangs from: it cannot turn inside out. */
const RISES_MOST = 0.12;
/** Metres above the floor below which it is pushed up, how hard (1/s²), and where it stops. */
const FLOOR = { cushion: 0.13, push: 55, least: 0.035 } as const;
/** On the floor the rows lie on each other, the hood on top, and between folds that stand up to so
 * high. Metres. */
const HEAP = { least: 0.016, row: 0.017, folds: 0.09, friction: 0.35 } as const;
/** What lies on the heap is carried by points so near, and lies so much above them. Metres. */
const CARRIES = { around: 0.2, thick: 0.02 } as const;
/** Metres per second that no point gets over. */
const FASTEST = 14;
const ROUNDS = 4;
/** Of the pull between two points of a column, the lower one gives way by this share. */
const LOWER = 0.82;
/** Seconds in which a bone turns with its points, so that a crumpled fold does not flicker. */
const TURN_TIME = 0.03;

const COUNT = COLUMNS * ROWS;
const at = (column: number, row: number): number => ((column + COLUMNS) % COLUMNS) * ROWS + row;
/** Which of the five columns of one half, counted from the front. */
const halfOf = (column: number): number => (column < 5 ? 4 - column : column - 5);

const [place, other, down, side] = [new Vector3(), new Vector3(), new Vector3(), new Vector3()];
const middle = new Vector3();
const downAbove = new Vector3();
const [turnOfRow, bends] = [new Quaternion(), new Quaternion()];
const UP = new Vector3(0, 1, 0);

/**
 * The long torn mantle: a net of points with weight, held at the mask and the shoulders. Every point
 * is pulled a little to where it hangs at rest below the one above it, so the cloth keeps the shape
 * that was sculpted, but wind, drag and its own weight do the rest. Threads do not stretch, and every
 * row stays around its own middle. Steps are short and never longer, whatever the frame rate.
 */
export class Cloth {
  readonly #bones: readonly Held[];
  readonly #rest: readonly Vector3[];
  /** Outwards from the middle of its row, at rest: a level vector of length one, and metres. */
  readonly #out: readonly Vector3[];
  readonly #radius: Float64Array;
  /** The way from the middle of the row above to that of each row, at rest. */
  readonly #ways: readonly Vector3[];
  /** Metres to the point below, and to the next one of the row. */
  readonly #long = new Float64Array(COUNT);
  readonly #wide = new Float64Array(COUNT);
  readonly #restTurns: readonly Quaternion[];
  /** The turn of the cloth around each point, without that of its rest. */
  readonly #wanted: readonly Quaternion[];
  /** Places against the root, and speeds in the world. Three numbers for each point. */
  readonly #place = new Float64Array(COUNT * 3);
  readonly #next = new Float64Array(COUNT * 3);
  readonly #speed = new Float64Array(COUNT * 3);
  readonly #yaws = new Float64Array(ROWS);
  #fresh = true;

  constructor(rig: Rig) {
    const nameOf = (i: number): string => clothBone(Math.floor(i / ROWS), i % ROWS);
    this.#bones = Array.from({ length: COUNT }, (_, i) => rig.held(nameOf(i)));
    this.#rest = this.#bones.map((_, i) => rig.rest(nameOf(i)));
    const middles = Array.from({ length: ROWS }, (_, row) => {
      const middle = new Vector3();
      for (let column = 0; column < COLUMNS; column++) middle.add(this.#restAt(column, row));
      return middle.divideScalar(COLUMNS);
    });
    this.#ways = middles.map((middle, row) => middle.clone().sub(middles[row - 1] ?? middle));
    this.#radius = new Float64Array(COUNT);
    this.#out = this.#rest.map((point, i) => {
      const out = point
        .clone()
        .sub(middles[i % ROWS] ?? point)
        .setY(0);
      this.#radius[i] = out.length();
      return out.normalize();
    });
    for (let column = 0; column < COLUMNS; column++) {
      for (let row = 0; row < ROWS; row++) {
        const here = this.#restAt(column, row);
        if (row < ROWS - 1)
          this.#long[at(column, row)] = here.distanceTo(this.#restAt(column, row + 1));
        this.#wide[at(column, row)] = here.distanceTo(this.#restAt(column + 1, row));
      }
    }
    this.#rest.forEach((point, i) => point.toArray(this.#place, i * 3));
    this.#wanted = this.#rest.map(() => new Quaternion());
    this.#turnAll();
    this.#restTurns = this.#wanted.map((turn) => turn.clone().invert());
  }

  /** The next step puts the cloth where it hangs by itself. */
  reset(): void {
    this.#fresh = true;
  }

  /** Where a point is, against the root and with the axes of the world: for tests. */
  point(column: number, row: number, result: Vector3): Vector3 {
    return result.fromArray(this.#place, at(column, row) * 3);
  }

  /** How high the cloth lies around a place, as something would feel that lies on it. */
  heapAt(x: number, z: number): number {
    let high = 0;
    for (let i = 0; i < COUNT * 3; i += 3) {
      const far = Math.hypot((this.#place[i] ?? 0) - x, (this.#place[i + 2] ?? 0) - z);
      const share = 1 - (far / CARRIES.around) ** 2;
      if (share > 0) high = Math.max(high, share * ((this.#place[i + 1] ?? 0) + CARRIES.thick));
    }
    return high;
  }

  step(seconds: number, pull: Pull): void {
    this.#turnRows(seconds, pull.yaw);
    if (this.#fresh) {
      this.#hangStill(pull);
      this.#fresh = false;
    }
    if (seconds <= 0) return;
    this.#push(seconds, pull);
    for (let round = 0; round < ROUNDS; round++) this.#constrain(pull);
    const [now, next, speed] = [this.#place, this.#next, this.#speed];
    const { moved } = pull;
    for (let i = 0; i < COUNT * 3; i += 3) {
      other.fromArray(now, i).sub(moved);
      place.fromArray(next, i).sub(other);
      // Threads that pull a point back must not fling it like a stone from a sling.
      if ((i / 3) % ROWS >= FREE && place.length() > FASTEST * seconds) {
        place.setLength(FASTEST * seconds);
        next[i] = other.x + place.x;
        next[i + 1] = Math.max(FLOOR.least * pull.hold, other.y + place.y);
        next[i + 2] = other.z + place.z;
      }
      place.divideScalar(seconds).toArray(speed, i);
    }
    now.set(next);
  }

  /** Puts the bones where the points are, after a step of so many seconds. After 0 they turn at once. */
  write(seconds: number): void {
    const share = seconds > 0 ? 1 - Math.exp(-seconds / TURN_TIME) : 1;
    this.#turnAll();
    for (let i = 0; i < COUNT; i++) {
      const [bone, turn, rest] = [this.#bones[i], this.#wanted[i], this.#restTurns[i]];
      if (!bone || !turn || !rest) continue;
      bone.place.fromArray(this.#place, i * 3);
      bone.turn.slerp(turn.multiply(rest), share);
    }
  }

  #restAt(column: number, row: number): Vector3 {
    return this.#rest[at(column, row)] ?? place;
  }

  #turnRows(seconds: number, yaw: number): void {
    const yaws = this.#yaws;
    let above = yaw;
    for (let row = 0; row < ROWS; row++) {
      if (this.#fresh || row < FREE) yaws[row] = yaw;
      else {
        const share = 1 - Math.exp(-seconds / TURNS.time);
        const turned = (yaws[row] ?? 0) + (above - (yaws[row] ?? 0)) * share;
        yaws[row] = Math.max(above - TURNS.most, Math.min(above + TURNS.most, turned));
      }
      above = yaws[row] ?? yaw;
    }
  }

  /** Where mask and shoulders hold a point of the first rows. */
  #held(column: number, row: number, pull: Pull, result: Vector3): Vector3 {
    const i = at(column, row);
    const [rest, out] = [this.#rest[i] ?? place, this.#out[i] ?? place];
    const { mask, shoulders, spread, fold } = pull;
    result.copy(rest);
    if (row > 0) {
      const share = row === 1 ? 0.4 : 1;
      result.addScaledVector(out, (SHOULDERS.out * spread - SHOULDERS.in * fold) * share);
      result.y += SHOULDERS.up * spread * share * Math.abs(out.x);
    }
    result.sub(shoulders.pivot).applyQuaternion(shoulders.turn).add(shoulders.place);
    const share = WITH_MASK[row]?.[halfOf(column)] ?? 0;
    if (share > 0) {
      other.copy(rest).sub(mask.pivot).applyQuaternion(mask.turn).add(mask.place);
      result.lerp(other, share);
    }
    return result;
  }

  /** From the point above to this one, as the cloth would hang by itself. */
  #hanging(column: number, row: number, pull: Pull, result: Vector3): Vector3 {
    const i = at(column, row);
    const out = this.#out[i] ?? place;
    const long = this.#long[i - 1] ?? 0;
    result.copy(this.#rest[i] ?? place).sub(this.#rest[i - 1] ?? place);
    const kite = KITE.front + KITE.side * Math.abs(out.x);
    result.addScaledVector(out, (SPREADS[row] ?? 0) * kite * pull.spread * long);
    result.addScaledVector(out, -0.45 * pull.fold * long);
    result.setLength(long);
    // Turned like its row, and leaning a little like the shoulders.
    const lean = pull.lean * (LEANS[row] ?? 0);
    const [sinL, cosL] = [Math.sin(lean), Math.cos(lean)];
    const { x, y, z } = result;
    const [upwards, ahead] = [y * cosL - z * sinL, z * cosL + y * sinL];
    const yaw = (this.#yaws[row] ?? 0) + Math.PI;
    const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)];
    return result.set(x * cos + ahead * sin, upwards, ahead * cos - x * sin);
  }

  #hangStill(pull: Pull): void {
    for (let column = 0; column < COLUMNS; column++) {
      for (let row = 0; row < ROWS; row++) {
        const i = at(column, row) * 3;
        if (row < FREE) this.#held(column, row, pull, place);
        else {
          this.#hanging(column, row, pull, place);
          place.add(other.fromArray(this.#place, i - 3));
        }
        place.toArray(this.#place, i);
      }
    }
    this.#speed.fill(0);
  }

  /** Moves every point by its speed and by all that pulls at it. */
  #push(seconds: number, pull: Pull): void {
    const [now, next, speed] = [this.#place, this.#next, this.#speed];
    const { hold, wind, towards, moved, age } = pull;
    const weight = WEIGHT.dead + (WEIGHT.held - WEIGHT.dead) * hold;
    const drag = DRAG.dead + (DRAG.held - DRAG.dead) * hold;
    for (let column = 0; column < COLUMNS; column++) {
      for (let row = 0; row < ROWS; row++) {
        const n = at(column, row);
        const i = n * 3;
        const [x, y, z] = [now[i] ?? 0, now[i + 1] ?? 0, now[i + 2] ?? 0];
        let [ax, ay, az] = [
          drag * (wind.x - (speed[i] ?? 0)),
          drag * (wind.y - (speed[i + 1] ?? 0)) - weight,
          drag * (wind.z - (speed[i + 2] ?? 0)),
        ];
        if (row >= FREE) {
          const shape = (SHAPE[row] ?? 0) * hold * (1 + TAUT * pull.spread);
          this.#hanging(column, row, pull, place);
          ax += shape * ((now[i - 3] ?? 0) + place.x - x);
          ay += shape * ((now[i - 2] ?? 0) + place.y - y);
          az += shape * ((now[i - 1] ?? 0) + place.z - z);
          const out = this.#out[n] ?? place;
          const yaw = (this.#yaws[row] ?? 0) + Math.PI;
          const [outX, outZ] = [
            out.x * Math.cos(yaw) + out.z * Math.sin(yaw),
            out.z * Math.cos(yaw) - out.x * Math.sin(yaw),
          ];
          const later = row * BREEZE.later;
          const breeze =
            BREEZE.strong *
            hold *
            ((row - FREE + 1) / (ROWS - FREE)) *
            (Math.sin(age * BREEZE.pace - later + column * 1.9) +
              0.6 * Math.sin(age * BREEZE.pace * 1.7 - later * 1.6 + column * 3.1));
          const air = Math.hypot(wind.x - (speed[i] ?? 0), wind.z - (speed[i + 2] ?? 0));
          const wave =
            FLUTTER.strong *
            hold *
            Math.min(1, air / FLUTTER.full) *
            ((row - FREE + 1) / (ROWS - FREE)) *
            Math.sin(age * FLUTTER.pace - row * FLUTTER.row + column * FLUTTER.column);
          ax += outX * (breeze + 0.4 * wave);
          ay += wave;
          az += outZ * (breeze + 0.4 * wave);
          if (pull.stream > 0) {
            other.set(towards.x - x, towards.y - y, towards.z - z);
            other.setLength((STREAM[row] ?? 0) * pull.stream);
            ax += other.x;
            ay += other.y;
            az += other.z;
          }
          // It hangs in the air, and only the dead lie on the floor.
          if (y < FLOOR.cushion) ay += FLOOR.push * (FLOOR.cushion - y) * hold;
        }
        let [vx, vy, vz] = [
          (speed[i] ?? 0) + ax * seconds,
          (speed[i + 1] ?? 0) + ay * seconds,
          (speed[i + 2] ?? 0) + az * seconds,
        ];
        const slower = Math.min(1, FASTEST / Math.max(1e-6, Math.hypot(vx, vy, vz)));
        vx *= slower;
        vy *= slower;
        vz *= slower;
        next[i] = x + vx * seconds - moved.x;
        next[i + 1] = y + vy * seconds - moved.y;
        next[i + 2] = z + vz * seconds - moved.z;
        if (row < FREE && hold > 0) {
          this.#held(column, row, pull, place);
          next[i] = (next[i] ?? 0) + (place.x - (next[i] ?? 0)) * hold;
          next[i + 1] = (next[i + 1] ?? 0) + (place.y - (next[i + 1] ?? 0)) * hold;
          next[i + 2] = (next[i + 2] ?? 0) + (place.z - (next[i + 2] ?? 0)) * hold;
        }
      }
    }
  }

  #constrain(pull: Pull): void {
    const { hold, spread, fold } = pull;
    const first = hold >= 1 ? FREE : 0;
    for (let row = first; row < ROWS; row++) {
      // What is held gives way to nothing, and lets go little by little.
      const loose = row < FREE ? 1 - hold : 1;
      for (let column = 0; column < COLUMNS; column++) {
        const n = at(column, row);
        // Rows that are held do not give way.
        if (row > 0) {
          const lower = row === FREE && hold > 0 ? 1 : LOWER;
          this.#apart(
            n - 1,
            n,
            this.#long[n - 1] ?? 0,
            0.5 * (this.#long[n - 1] ?? 0),
            lower,
            loose,
          );
        }
        if (row > 1) {
          const way = (this.#long[n - 1] ?? 0) + (this.#long[n - 2] ?? 0);
          const least = way * (BENDS.dead + (BENDS.held - BENDS.dead) * hold);
          this.#apart(n - 2, n, way, least, row <= FREE + 1 && hold > 0 ? 1 : LOWER, loose);
        }
        // In the hood the back is torn open.
        if (row >= CLOSED || column < COLUMNS - 1) {
          const wide = this.#wide[n] ?? 0;
          const most = wide * ((APART[row] ?? 1) + APART_SPREAD * spread);
          this.#apart(n, at(column + 1, row), most, wide * TOGETHER, 0.5, loose);
        }
      }
      const hollow = HOLLOW.held + (HOLLOW.folded - HOLLOW.held) * fold;
      this.#keepHollow(row, HOLLOW.dead + (hollow - HOLLOW.dead) * hold, hold);
      this.#keepAbove(row, hold);
    }
  }

  /**
   * Brings two points to between `least` and `most` metres of each other. `n` gives way by `share`,
   * and only so much of it is done as it is `loose`.
   */
  #apart(m: number, n: number, most: number, least: number, share: number, loose: number): void {
    const next = this.#next;
    const [i, j] = [m * 3, n * 3];
    const dx = (next[j] ?? 0) - (next[i] ?? 0);
    const dy = (next[j + 1] ?? 0) - (next[i + 1] ?? 0);
    const dz = (next[j + 2] ?? 0) - (next[i + 2] ?? 0);
    const far = Math.max(1e-6, Math.sqrt(dx * dx + dy * dy + dz * dz));
    const wanted = far > most ? most : far < least ? least : far;
    if (wanted === far) return;
    const scale = (loose * (wanted - far)) / far;
    const [mine, theirs] = [scale * share, scale * (1 - share)];
    next[j] = (next[j] ?? 0) + dx * mine;
    next[j + 1] = (next[j + 1] ?? 0) + dy * mine;
    next[j + 2] = (next[j + 2] ?? 0) + dz * mine;
    next[i] = (next[i] ?? 0) - dx * theirs;
    next[i + 1] = (next[i + 1] ?? 0) - dy * theirs;
    next[i + 2] = (next[i + 2] ?? 0) - dz * theirs;
  }

  /**
   * Every point of a row stays on its own side of the row's middle. Which side that is turns with
   * the cloth: when it streams away level, its front is below. So it cannot turn inside out.
   */
  #keepHollow(row: number, share: number, hold: number): void {
    const next = this.#next;
    this.#middleOf(next, row, middle);
    // Rags are free of each other and curl, so they keep to the last row that is one piece.
    if (row <= WHOLE) turnOfRow.setFromAxisAngle(UP, (this.#yaws[row] ?? 0) + Math.PI);
    if (row >= FREE && row <= WHOLE) {
      const rests = down.copy(this.#ways[row] ?? UP).applyQuaternion(turnOfRow);
      this.#middleOf(next, row - 1, other);
      other.sub(middle).negate();
      // Spread flat, or in a heap on the floor, the rows have no way from one to the next, and only
      // the direction that the cloth faces is left.
      other
        .addScaledVector(rests, UPRIGHT * rests.length())
        .lerp(rests, 1 - hold)
        .normalize();
      turnOfRow.premultiply(bends.setFromUnitVectors(rests.normalize(), other));
    }
    for (let column = 0; column < COLUMNS; column++) {
      const n = at(column, row);
      const i = n * 3;
      side.copy(this.#out[n] ?? place).applyQuaternion(turnOfRow);
      const away = place.fromArray(next, i).sub(middle).dot(side);
      const missing = (this.#radius[n] ?? 0) * share - away;
      if (missing <= 0) continue;
      place.addScaledVector(side, missing).add(middle).toArray(next, i);
    }
  }

  #middleOf(points: Float64Array, row: number, result: Vector3): void {
    result.set(0, 0, 0);
    for (let column = 0; column < COLUMNS; column++) {
      const i = at(column, row) * 3;
      result.x += points[i] ?? 0;
      result.y += points[i + 1] ?? 0;
      result.z += points[i + 2] ?? 0;
    }
    result.divideScalar(COLUMNS);
  }

  /** Above the floor, and not above what it hangs from. */
  #keepAbove(row: number, hold: number): void {
    const [now, next] = [this.#place, this.#next];
    const lies = HEAP.least + HEAP.row * (ROWS - 1 - row);
    for (let column = 0; column < COLUMNS; column++) {
      // The torn ends lie flat.
      const stands = row < WHOLE ? 0.5 + 0.5 * Math.sin(column * 2.6 + row * 1.3) : 0;
      const heap = lies + HEAP.folds * stands * stands;
      const least = heap + (FLOOR.least - heap) * hold;
      const n = at(column, row);
      const i = n * 3;
      if (row > 0) {
        const most = (next[i - 2] ?? 0) + RISES_MOST * (this.#long[n - 1] ?? 0);
        if ((next[i + 1] ?? 0) > most && hold > 0.5) next[i + 1] = most;
      }
      if ((next[i + 1] ?? 0) >= least) continue;
      next[i + 1] = least;
      const stays = HEAP.friction * (1 - hold);
      next[i] = (next[i] ?? 0) + ((now[i] ?? 0) - (next[i] ?? 0)) * stays;
      next[i + 2] = (next[i + 2] ?? 0) + ((now[i + 2] ?? 0) - (next[i + 2] ?? 0)) * stays;
    }
  }

  /**
   * The turn of the cloth around each point. In the rows that are held it is worked out from the
   * neighbours of the point. Cloth that hangs freely can stream away level, and then has them above
   * and below it instead of beside it, which says nothing about its turn. So there each point takes
   * the turn of the one above, bent by the shortest way to its own direction.
   */
  #turnAll(): void {
    const points = this.#place;
    for (let column = 0; column < COLUMNS; column++) {
      for (let row = 0; row < ROWS; row++) {
        const i = at(column, row);
        const [result, above] = [this.#wanted[i], this.#wanted[i - 1]];
        if (!result) continue;
        down.fromArray(points, at(column, Math.min(row + 1, ROWS - 1)) * 3);
        down.sub(other.fromArray(points, at(column, Math.max(row - 1, 0)) * 3)).normalize();
        if (row >= FREE && above) {
          result.setFromUnitVectors(downAbove, down).multiply(above);
        } else {
          // The back of the hood is torn open, so its first and last column are no neighbours.
          side.fromArray(points, at(Math.min(column + 1, COLUMNS - 1), row) * 3);
          side.sub(other.fromArray(points, at(Math.max(column - 1, 0), row) * 3));
          facing(down, side, result);
        }
        downAbove.copy(down);
      }
    }
  }
}
