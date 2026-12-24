import { dot, invert, multiply, times, transpose } from './matrix.ts';

/** What a case costs more or less than the game as it is now, in milliseconds. */
export interface Effect {
  readonly difference: number;
  /** How far off the difference may be by chance. */
  readonly limit: number;
}

/**
 * A difference counts when it is this many times its usual error. High, since some twenty cases are
 * looked at together and one false saving is one too many. The simulation in the test shows the
 * result: a false one in about every seventh test.
 */
const SURE = 3;
/**
 * How fast the chip's speed may wander: the spread of its change from one measurement to the next,
 * squared, as a share of the squared random error of one measurement. The best fitting one is used.
 */
const WANDERINGS = [0, 0.01, 0.1, 1];
/** How much better a sudden jump has to explain the measurements than chance would. */
const JUMP_PENALTY = 12;
/**
 * No measurement is taken as more exact than this many milliseconds, since browsers round. Also
 * keeps the logarithm below finite when all measurements agree.
 */
const LEAST_ERROR = 0.03;

/**
 * Prepares to compare the cases with case 0, measured in this order.
 *
 * Every measurement is the speed of the chip at that time, plus the effect of the case, plus a
 * random error. The speed may wander slowly, as when the chip gets hotter, and jump once, as when
 * its boost ends. All measurements together are fitted to that ("generalised least squares"), so
 * each case is compared with all baselines, near ones more than far ones, and the limit of each
 * includes the errors of the baselines, which are measured no better than anything else.
 */
export function prepareEffects(
  order: readonly number[],
): (values: readonly number[]) => ReadonlyMap<number, Effect> {
  const cases = [...new Set(order)].filter((index) => index !== 0);
  // Which unknowns a measurement contains: the speed of the chip always, and one effect.
  const contains = order.map((index) => [1, ...cases.map((one) => Number(one === index))]);
  const unknowns = transpose(contains);
  /** Measurements left over to judge the error by. */
  const spare = order.length - unknowns.length;
  const jumps =
    spare < 2 ? [] : order.slice(3).map((_, i) => order.map((_, j) => Number(j > i + 1)));

  const models = WANDERINGS.map((wandering) => {
    const spread = order.map((_, i) =>
      order.map((_, j) => Number(i === j) + wandering * Math.min(i, j)),
    );
    const weights = invert(spread);
    const weighted = multiply(unknowns, weights.inverse);
    const errors = invert(multiply(weighted, contains));
    /** Turns measurements into the best unknowns. */
    const solve = multiply(errors.inverse, weighted);
    /** Turns measurements into what the model cannot explain. */
    const explained = multiply(transpose(weighted), solve);
    const leftOver = weights.inverse.map((row, i) =>
      row.map((value, j) => value - (explained[i]?.[j] ?? 0)),
    );
    return {
      size: weights.logSize + errors.logSize,
      solve,
      leftOver,
      variances: errors.inverse.map((row, i) => row[i] ?? 0),
      jumps: jumps.map((jump) => {
        const left = times(leftOver, jump);
        return { left, strength: dot(left, jump), moves: times(solve, jump) };
      }),
    };
  });

  return (values) => {
    let best = { badness: Infinity, unknowns: [] as number[], variances: [] as number[] };
    const consider = (
      size: number,
      unexplained: number,
      left: number,
      result: () => { unknowns: number[]; variances: readonly number[] },
    ): void => {
      const variance = Math.max(unexplained / left, LEAST_ERROR ** 2);
      const badness = size + spare * Math.log(variance * left);
      if (badness >= best.badness) return;
      const { unknowns, variances } = result();
      best = { badness, unknowns, variances: variances.map((share) => share * variance) };
    };
    if (spare > 0) {
      for (const { size, solve, leftOver, variances, jumps } of models) {
        const unexplained = dot(values, times(leftOver, values));
        const plain = (): number[] => times(solve, values);
        consider(size, unexplained, spare, () => ({ unknowns: plain(), variances }));
        for (const { left, strength, moves } of jumps) {
          // A jump that looks like the effect of a case cannot be told from it.
          if (strength < 1e-6) continue;
          const height = dot(left, values) / strength;
          consider(size + JUMP_PENALTY, unexplained - height ** 2 * strength, spare - 1, () => ({
            unknowns: plain().map((value, i) => value - height * (moves[i] ?? 0)),
            variances: variances.map((share, i) => share + (moves[i] ?? 0) ** 2 / strength),
          }));
        }
      }
    }
    return new Map(
      cases.map((index, i) => [
        index,
        {
          difference: best.unknowns[i + 1] ?? 0,
          limit: spare > 0 ? SURE * Math.sqrt(best.variances[i + 1] ?? 0) : Infinity,
        },
      ]),
    );
  };
}
