import { describe, expect, it } from 'vitest';
import { ATMOSPHERES } from '../../render/atmosphere.ts';
import { seededRandom } from '../../render/random.ts';
import { casesFor, measuringOrder, zoneLight } from './cases.ts';
import { FULL } from './plan.ts';
import { prepareEffects } from './effects.ts';

const cases = casesFor(zoneLight(ATMOSPHERES.plaza));
const order = measuringOrder(cases, FULL.order);
const effects = prepareEffects(order);
const last = order.length - 1;
const baselines = order.flatMap((index, step) => (index === 0 ? [step] : []));

/** Milliseconds: the game as it is now, and the random error of one measurement. */
const NOW = 22;
const ERROR = 0.4;
const SAVING = 1.5;
const TESTS = 400;

/** What the chip does during a test, in milliseconds on top, for each step. */
const CHIPS: Readonly<Record<string, (random: () => number) => (step: number) => number>> = {
  steady: () => () => 0,
  'slowly slower': () => (step) => (2 * step) / last,
  'warm after a while': () => (step) => 2 * (1 - Math.exp((-4 * step) / last)),
  'boost ends': (random) => {
    const end = (0.1 + 0.8 * random()) * last;
    return (step) => (step > end ? 2 : 0);
  },
  'boost ends hard': (random) => {
    const end = (0.1 + 0.8 * random()) * last;
    return (step) => (step > end ? 3 : 0);
  },
  'one bad baseline': (random) => {
    const bad = baselines[Math.floor(random() * baselines.length)];
    return (step) => (step === bad ? 0.8 : 0);
  },
  'one very bad baseline': (random) => {
    const bad = baselines[Math.floor(random() * baselines.length)];
    return (step) => (step === bad ? 2 : 0);
  },
  'a bad baseline in the middle': () => (step) =>
    step === baselines[Math.floor(baselines.length / 2)] ? 0.8 : 0,
};

/** Many tests with the same chip. Every third case may have a real saving. */
function simulate(name: string, saving: number) {
  const random = seededRandom(7);
  const normal = (): number =>
    Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
  const hasSaving = (index: number): boolean => saving !== 0 && index % 3 === 1;
  let wrong = 0;
  let found = 0;
  let real = 0;
  for (let i = 0; i < TESTS; i++) {
    const chip = CHIPS[name]?.(random);
    const values = order.map(
      (index, step) =>
        NOW + (chip?.(step) ?? 0) + ERROR * normal() - (hasSaving(index) ? saving : 0),
    );
    for (const [index, { difference, limit }] of effects(values)) {
      if (hasSaving(index)) {
        real++;
        if (difference < -limit) found++;
      } else if (Math.abs(difference) > limit) wrong++;
    }
  }
  return { wrongPerTest: wrong / TESTS, found: found / real };
}

describe('telling effects from chance', () => {
  it.each(Object.keys(CHIPS))('is right when the chip is like this: %s', (name) => {
    const { wrongPerTest } = simulate(name, 0);
    const { found } = simulate(name, SAVING);
    console.log(`${name}: ${wrongPerTest.toFixed(2)} wrong per test, ${found.toFixed(3)} found`);
    expect(wrongPerTest).toBeLessThanOrEqual(0.2);
    expect(found).toBeGreaterThanOrEqual(0.9);
  });

  it('gives the exact effects when nothing disturbs', () => {
    const values = order.map((index, step) => 20 + index * 0.5 + (step > 20 ? 3 : 0));
    for (const [index, { difference, limit }] of effects(values)) {
      expect(difference).toBeCloseTo(index * 0.5);
      expect(limit).toBeLessThan(0.2);
    }
  });

  it('is unsure of a case that was measured only once', () => {
    const first = order.indexOf(5);
    const keep = <T>(list: readonly T[]): T[] =>
      list.filter((_, step) => order[step] !== 5 || step === first);
    const random = seededRandom(3);
    const values = keep(order).map(() => NOW + ERROR * (random() - 0.5));
    const found = prepareEffects(keep(order))(values);
    expect(found.get(5)?.limit).toBeGreaterThan((found.get(6)?.limit ?? 0) * 1.2);
  });

  it('is less sure of a case that a jump hides', () => {
    // After the jump, only one baseline is left to compare the case with.
    const hidden = [0, 0, 0, 0, 0, 1, 1, 1, 1, 0];
    const errors = [0.1, -0.1, 0.1, -0.1, 0, 0.1, -0.1, 0.1, -0.1, 0];
    const compare = prepareEffects(hidden);
    const steady = compare(errors).get(1);
    const jumped = compare(errors.map((error, step) => error + (step > 4 ? 10 : 0))).get(1);
    expect(jumped?.difference).toBeCloseTo(0, 1);
    expect(jumped?.limit).toBeGreaterThan((steady?.limit ?? 0) * 1.4);
  });

  it('knows nothing when there is nothing left to judge the error by', () => {
    expect(prepareEffects([0, 1])([20, 10]).get(1)?.limit).toBe(Infinity);
  });
});
