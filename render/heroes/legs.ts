import { left } from './spring.ts';

/** Radians to either side from which the legs step backwards, and from which forwards again. */
const BACKWARDS = 1.8;
const FORWARDS = 1.35;
/** Seconds in which the hips turn to another way, as soon as the body does (carriage.ts). */
const TURN = 0.07;

/**
 * Whoever casts looks at what they aim at and may walk another way. The hips turn towards that way
 * and the chest stays. For ways behind, they turn to the opposite one, and the steps go backwards.
 */
export class Legs {
  /** Radians that the hips are turned to the left of where the body faces. */
  turn = 0;
  backwards = false;

  /** `way` is where the body goes, in radians to the left of where it faces. */
  update(seconds: number, way: number): void {
    const aside = Math.abs(way);
    this.backwards = aside > (this.backwards ? FORWARDS : BACKWARDS);
    const goal = this.backwards ? way - Math.sign(way) * Math.PI : way;
    this.turn = goal + (this.turn - goal) * left(seconds, TURN);
  }

  reset(): void {
    this.turn = 0;
    this.backwards = false;
  }
}
