/** Curves that the bodies moved by code have in common. */

export const smooth = (low: number, high: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - low) / (high - low)));
  return t * t * (3 - 2 * t);
};

export const mixed = (a: number, b: number, share: number): number => a + (b - a) * share;

/** Reads a table of (x, y), rising in x, with straight lines between its rows. */
export function read(table: readonly (readonly [number, number])[], x: number): number {
  let [fromX, fromY] = table[0] ?? [0, 0];
  for (const [toX, toY] of table) {
    if (x <= toX) return toX === fromX ? toY : mixed(fromY, toY, (x - fromX) / (toX - fromX));
    [fromX, fromY] = [toX, toY];
  }
  return fromY;
}

/** Pairs of a time and a value, one after the other. */
export type Curve = readonly number[];

/** A smooth line through its points, which keeps its first and last value outside of them. */
export function curve(points: Curve, t: number): number {
  const last = points.length / 2 - 1;
  const at = (i: number): readonly [number, number] => {
    const pair = 2 * Math.min(last, Math.max(0, i));
    return [points[pair] ?? 0, points[pair + 1] ?? 0];
  };
  let i = 0;
  while (i < last && t > at(i + 1)[0]) i++;
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
  if (x2 <= x1) return y1;
  const s = Math.min(1, Math.max(0, (t - x1) / (x2 - x1)));
  const slope = (a: number, b: number, xa: number, xb: number): number =>
    xb > xa ? ((b - a) / (xb - xa)) * (x2 - x1) : 0;
  const from = i === 0 ? 0 : slope(y0, y2, x0, x2);
  const to = i + 1 === last ? 0 : slope(y1, y3, x1, x3);
  const [s2, s3] = [s * s, s * s * s];
  return (
    y1 * (2 * s3 - 3 * s2 + 1) + from * (s3 - 2 * s2 + s) + y2 * (3 * s2 - 2 * s3) + to * (s3 - s2)
  );
}

/** The same direction, as an angle between minus and plus half a turn. */
export const wrapped = (angle: number): number =>
  angle - 2 * Math.PI * Math.round(angle / (2 * Math.PI));
