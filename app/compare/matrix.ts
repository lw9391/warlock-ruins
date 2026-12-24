/** Rows of numbers. */
export type Matrix = readonly (readonly number[])[];

export const dot = (a: readonly number[], b: readonly number[]): number =>
  a.reduce((sum, value, i) => sum + value * (b[i] ?? 0), 0);

export const times = (matrix: Matrix, vector: readonly number[]): number[] =>
  matrix.map((row) => dot(row, vector));

export const transpose = (matrix: Matrix): number[][] =>
  (matrix[0] ?? []).map((_, column) => matrix.map((row) => row[column] ?? 0));

export function multiply(a: Matrix, b: Matrix): number[][] {
  const columns = transpose(b);
  return a.map((row) => times(columns, row));
}

/**
 * The inverse of a symmetric matrix without zero or negative directions, and the logarithm of its
 * determinant.
 */
export function invert(matrix: Matrix): { readonly inverse: number[][]; readonly logSize: number } {
  const size = matrix.length;
  // The matrix with the identity next to it. What turns the left half into the identity turns the
  // right half into the inverse.
  const rows = matrix.map((row, i) => [...row, ...row.map((_, j) => Number(i === j))]);
  let logSize = 0;
  rows.forEach((pivotRow, i) => {
    const pivot = pivotRow[i] ?? 0;
    if (!(pivot > 0)) throw new Error('The matrix has no inverse');
    logSize += Math.log(pivot);
    for (let j = i; j < 2 * size; j++) pivotRow[j] = (pivotRow[j] ?? 0) / pivot;
    for (const row of rows) {
      const factor = row[i] ?? 0;
      if (row === pivotRow || factor === 0) continue;
      for (let j = i; j < 2 * size; j++) row[j] = (row[j] ?? 0) - factor * (pivotRow[j] ?? 0);
    }
  });
  return { inverse: rows.map((row) => row.slice(size)), logSize };
}
