import { standardNormalCdf, standardNormalQuantile } from './normal';

export type CorrelationDefinition = {
  ids: string[];
  matrix: number[][];
  repair?: boolean;
};

export type CorrelationFactorization = {
  factor: number[][];
  matrix: number[][];
  repaired: boolean;
};

const MATRIX_TOLERANCE = 1e-10;
const FACTOR_TOLERANCE = 1e-9;
const NOT_POSITIVE_DEFINITE = '相关矩阵不是正定矩阵，无法直接用于联合抽样。';

function structuralErrors(ids: readonly string[], matrix: readonly (readonly number[])[]) {
  const errors: string[] = [];
  if (!ids.length) errors.push('相关矩阵至少需要包含一个变量。');
  ids.forEach((id, index) => {
    if (typeof id !== 'string' || !id.trim()) errors.push(`相关矩阵第 ${index + 1} 个变量标识不能为空。`);
  });
  if (new Set(ids).size !== ids.length) errors.push('相关矩阵变量标识不能重复。');
  if (matrix.length !== ids.length || matrix.some((row) => row.length !== ids.length)) {
    errors.push('相关矩阵维度必须与变量数量一致，并且每一行长度相同。');
    return errors;
  }
  for (let row = 0; row < matrix.length; row += 1) {
    for (let column = 0; column < matrix.length; column += 1) {
      const value = matrix[row][column];
      if (!Number.isFinite(value)) errors.push(`相关矩阵第 ${row + 1} 行第 ${column + 1} 列必须是有限数值。`);
      else if (value < -1 || value > 1) errors.push(`相关矩阵第 ${row + 1} 行第 ${column + 1} 列必须介于 -1 与 1。`);
      if (row === column && Math.abs(value - 1) > MATRIX_TOLERANCE) errors.push(`相关矩阵第 ${row + 1} 个对角线元素必须等于 1。`);
      if (column > row && Number.isFinite(value) && Number.isFinite(matrix[column][row]) && Math.abs(value - matrix[column][row]) > MATRIX_TOLERANCE) {
        errors.push(`相关矩阵第 ${row + 1} 行第 ${column + 1} 列与其对称位置不一致。`);
      }
    }
  }
  return [...new Set(errors)];
}

function cholesky(matrix: readonly (readonly number[])[]) {
  const size = matrix.length;
  const pivotTolerance = Math.max(Number.EPSILON * Math.max(1, size) * 32, Number.MIN_VALUE);
  const factor = Array.from({ length: size }, () => Array.from({ length: size }, () => 0));
  for (let row = 0; row < size; row += 1) {
    for (let column = 0; column <= row; column += 1) {
      let value = matrix[row][column];
      for (let inner = 0; inner < column; inner += 1) value -= factor[row][inner] * factor[column][inner];
      if (row === column) {
        if (!Number.isFinite(value) || !(value > pivotTolerance)) return null;
        factor[row][column] = Math.sqrt(value);
      } else {
        factor[row][column] = value / factor[column][column];
        if (!Number.isFinite(factor[row][column])) return null;
      }
    }
  }
  return factor;
}

function canonicalizeCorrelationMatrix(matrix: readonly (readonly number[])[]) {
  const canonical = identity(matrix.length);
  for (let row = 0; row < matrix.length; row += 1) {
    for (let column = 0; column < row; column += 1) {
      const value = (matrix[row][column] + matrix[column][row]) / 2;
      canonical[row][column] = value;
      canonical[column][row] = value;
    }
  }
  return canonical;
}

function shrinkToPositiveDefinite(matrix: readonly (readonly number[])[]) {
  let lower = 0;
  let upper = 1;
  let best = identity(matrix.length);
  for (let iteration = 0; iteration < 60; iteration += 1) {
    const weight = (lower + upper) / 2;
    const candidate = matrix.map((row, rowIndex) => row.map((value, columnIndex) => (
      rowIndex === columnIndex ? 1 : value * weight
    )));
    if (cholesky(candidate)) {
      lower = weight;
      best = candidate;
    } else {
      upper = weight;
    }
  }
  return best;
}

function identity(size: number) {
  return Array.from({ length: size }, (_, row): number[] => Array.from({ length: size }, (_, column) => (row === column ? 1 : 0)));
}

export function validateCorrelationMatrix(ids: readonly string[], matrix: readonly (readonly number[])[]) {
  const errors = structuralErrors(ids, matrix);
  if (!errors.length && !cholesky(canonicalizeCorrelationMatrix(matrix))) errors.push(NOT_POSITIVE_DEFINITE);
  return errors;
}

export function factorCorrelationMatrix(
  matrix: readonly (readonly number[])[],
  options: { repair?: boolean } = {},
): CorrelationFactorization {
  const ids = matrix.map((_, index) => String(index));
  const errors = structuralErrors(ids, matrix);
  if (errors.length) throw new Error(errors[0]);
  // Inputs accepted within structural tolerance are made exactly symmetric
  // so the reported effective matrix is the matrix reconstructed by L*L^T.
  const original = canonicalizeCorrelationMatrix(matrix);
  const directFactor = cholesky(original);
  if (directFactor) return { factor: directFactor, matrix: original, repaired: false };
  if (!options.repair) throw new Error(NOT_POSITIVE_DEFINITE);
  const repairedMatrix = shrinkToPositiveDefinite(original);
  const repairedFactor = cholesky(repairedMatrix);
  if (!repairedFactor) throw new Error('相关矩阵正定修复失败。');
  return { factor: repairedFactor, matrix: repairedMatrix, repaired: true };
}

/** Applies a Gaussian copula to trial-major independent uniform probabilities. */
export function applyGaussianCopula(
  probabilitySamples: readonly (readonly number[])[],
  factor: readonly (readonly number[])[],
): number[][] {
  const dimensions = factor.length;
  if (!dimensions) throw new Error('相关矩阵分解因子至少需要包含一个维度。');
  if (factor.some((row) => row.length !== dimensions)) throw new Error('相关矩阵分解因子必须是方阵。');
  for (let row = 0; row < dimensions; row += 1) {
    let squaredNorm = 0;
    for (let column = 0; column < dimensions; column += 1) {
      const value = factor[row][column];
      if (!Number.isFinite(value)) throw new Error(`相关矩阵分解因子第 ${row + 1} 行第 ${column + 1} 列必须是有限数值。`);
      if (column > row && Math.abs(value) > MATRIX_TOLERANCE) {
        throw new Error('相关矩阵分解因子必须是下三角矩阵。');
      }
      squaredNorm += value * value;
    }
    if (!(factor[row][row] > 0)) throw new Error(`相关矩阵分解因子第 ${row + 1} 个对角线元素必须大于 0。`);
    if (Math.abs(squaredNorm - 1) > FACTOR_TOLERANCE) {
      throw new Error(`相关矩阵分解因子第 ${row + 1} 行不能保持标准正态边际。`);
    }
  }
  if (probabilitySamples.some((row) => row.length !== dimensions)) throw new Error('概率样本维度必须与相关矩阵一致。');
  return probabilitySamples.map((row, trial) => {
    const normal = row.map((probability, dimension) => {
      if (!Number.isFinite(probability) || probability <= 0 || probability >= 1) {
        throw new Error(`第 ${trial + 1} 次试验第 ${dimension + 1} 维概率必须是 0 与 1 之间的有限数值。`);
      }
      return standardNormalQuantile(probability);
    });
    return factor.map((factorRow) => {
      const latentNormal = factorRow.reduce((sum, value, index) => sum + value * normal[index], 0);
      if (!Number.isFinite(latentNormal)) throw new Error('Gaussian Copula 变换未返回有限潜在正态值。');
      const probability = standardNormalCdf(latentNormal);
      if (!Number.isFinite(probability) || probability <= 0 || probability >= 1) {
        throw new Error('Gaussian Copula 变换未返回开放区间概率。');
      }
      return probability;
    });
  });
}
