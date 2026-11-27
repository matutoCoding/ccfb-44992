/**
 * 配方求解:Levenberg-Marquardt 最小化 D65 下配方与目标的 Lab 残差。
 * 变量取 log(质量分数),保证浓度非负且对微量色浆(炭黑)敏感。
 */
import { Pigment, mixReflectance } from './km';
import { Illuminant, ILLUMINANT_MAP, spectrumToXYZ, whitePoint } from './spectrum';
import { Lab, xyzToLab } from './convert';
import { deltaE2000 } from './deltaE';
import { reconstructSkinReflectance } from './skinrecon';

export interface IlluminantReport {
  id: string;
  name: string;
  lab: Lab;
  /** 表观色差:配方在该光源下的 Lab vs 目标 D65 Lab(含光源色温影响) */
  deltaE: number;
  /** 同色异谱色差:配方 vs 重建皮肤光谱,在同一光源下比较(真实风险指标) */
  metamericDeltaE: number;
}

export interface RecipeResult {
  pigmentIds: string[];
  /** 质量分数(总和=1,指色浆之间的比例) */
  fractions: number[];
  /** 每 100g 硅胶基胶的色浆克数 */
  gramsPer100g: { id: string; grams: number }[];
  totalPigmentPct: number; // 色浆总量占基胶 %
  targetLab: Lab;
  d65Lab: Lab;
  d65DeltaE: number;
  perIlluminant: IlluminantReport[];
  /** 同色异谱指数:非 D65 光源下同色异谱色差的最大值 */
  metamerismIndex: number;
  reflectance: Float64Array;
  /** 重建的目标皮肤光谱(同色异谱评估基准) */
  targetReflectance: Float64Array;
  targetReconResidual: number;
  iterations: number;
  converged: boolean;
}

const D65 = () => ILLUMINANT_MAP.get('D65')!;

function labOfMix(pigments: Pigment[], fracs: number[], illum: Illuminant): Lab {
  const R = mixReflectance(pigments, fracs);
  return xyzToLab(spectrumToXYZ(R, illum), whitePoint(illum));
}

/** 残差向量:D65 下对目标 Lab;多光源优化时追加暖光/冷光下对重建皮肤的残差 */
function makeResidualFn(
  pigments: Pigment[],
  target: Lab,
  skinRecon: Float64Array | null
): (logW: number[]) => number[] {
  const d65 = D65();
  const extra: { illum: Illuminant; skinLab: Lab }[] = [];
  if (skinRecon) {
    for (const id of ['WARM', 'OFFICE']) {
      const illum = ILLUMINANT_MAP.get(id)!;
      extra.push({
        illum,
        skinLab: xyzToLab(spectrumToXYZ(skinRecon, illum), whitePoint(illum)),
      });
    }
  }
  return (logW: number[]) => {
    const fracs = logW.map(Math.exp);
    const lab = labOfMix(pigments, fracs, d65);
    const r = [(lab.L - target.L) * 0.8, lab.a - target.a, lab.b - target.b];
    for (const e of extra) {
      const l2 = labOfMix(pigments, fracs, e.illum);
      // 权重略低:主目标仍是 D65 达标
      r.push((l2.L - e.skinLab.L) * 0.5, (l2.a - e.skinLab.a) * 0.6, (l2.b - e.skinLab.b) * 0.6);
    }
    return r;
  };
}

function solveOnce(
  pigments: Pigment[],
  residualFn: (logW: number[]) => number[],
  initLogW: number[],
  maxIter = 200
): { logW: number[]; cost: number; iterations: number } {
  const n = initLogW.length;
  let x = initLogW.slice();
  let r = residualFn(x);
  let cost = r.reduce((s, v) => s + v * v, 0);
  let lambda = 1e-3;
  let iter = 0;
  const m = r.length;

  for (; iter < maxIter; iter++) {
    // 数值雅可比
    const J: number[][] = [];
    const h = 1e-4;
    for (let j = 0; j < n; j++) {
      const xp = x.slice();
      xp[j] += h;
      const rp = residualFn(xp);
      J.push(rp.map((v, k) => (v - r[k]) / h));
    }
    // 解 (JᵀJ + λI) δ = -Jᵀr
    const A: number[][] = Array.from({ length: n }, () => new Array(n).fill(0));
    const bvec = new Array(n).fill(0);
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        for (let k = 0; k < m; k++) A[i][j] += J[i][k] * J[j][k];
      }
      A[i][i] += lambda * (A[i][i] + 1e-6);
      for (let k = 0; k < m; k++) bvec[i] -= J[i][k] * r[k];
    }
    // 高斯消元
    for (let col = 0; col < n; col++) {
      let piv = col;
      for (let row = col + 1; row < n; row++)
        if (Math.abs(A[row][col]) > Math.abs(A[piv][col])) piv = row;
      [A[col], A[piv]] = [A[piv], A[col]];
      [bvec[col], bvec[piv]] = [bvec[piv], bvec[col]];
      const d = A[col][col] || 1e-12;
      for (let row = col + 1; row < n; row++) {
        const f = A[row][col] / d;
        for (let k = col; k < n; k++) A[row][k] -= f * A[col][k];
        bvec[row] -= f * bvec[col];
      }
    }
    const delta = new Array(n);
    for (let row = n - 1; row >= 0; row--) {
      let s = bvec[row];
      for (let k = row + 1; k < n; k++) s -= A[row][k] * delta[k];
      delta[row] = s / (A[row][row] || 1e-12);
    }
    const xNew = x.map((v, i) => v + Math.max(-2, Math.min(2, delta[i])));
    const rNew = residualFn(xNew);
    const costNew = rNew.reduce((s, v) => s + v * v, 0);
    if (costNew < cost) {
      x = xNew; r = rNew; cost = costNew;
      lambda = Math.max(lambda / 3, 1e-9);
      if (Math.abs(costNew - cost) < 1e-12 && cost < 1e-6) { iter++; break; }
      if (cost < 1e-8) { iter++; break; }
    } else {
      lambda *= 4;
      if (lambda > 1e6) break;
    }
  }
  return { logW: x, cost, iterations: iter };
}

export function solveRecipe(
  pigments: Pigment[],
  targetLab: Lab,
  totalPigmentPct = 4,
  optimizeMetamerism = false
): RecipeResult {
  const n = pigments.length;
  const targetRecon = reconstructSkinReflectance(targetLab);
  const residualFn = makeResidualFn(
    pigments,
    targetLab,
    optimizeMetamerism ? targetRecon.R : null
  );
  // 多起点:均匀 / 白为主 / 深肤色方向
  const inits: number[][] = [
    new Array(n).fill(Math.log(1 / n)),
    pigments.map((p) => Math.log(p.id === 'ti-white' ? 0.7 : 0.3 / (n - 1))),
    pigments.map((p) =>
      Math.log(p.id === 'burnt-umber' ? 0.4 : p.id === 'ti-white' ? 0.2 : 0.4 / (n - 1))),
  ];
  let best: ReturnType<typeof solveOnce> | null = null;
  for (const init of inits) {
    const r = solveOnce(pigments, residualFn, init);
    if (!best || r.cost < best.cost) best = r;
  }
  const fracsRaw = best!.logW.map(Math.exp);
  const sum = fracsRaw.reduce((s, v) => s + v, 0);
  // 归一 + 清理:小于 1e-5 的视为 0,保留 6 位小数(避免显示成 1.4e-11)
  const fractions = fracsRaw.map((v) => {
    const f = v / sum;
    return f < 1e-5 ? 0 : Number(f.toFixed(6));
  });

  const reflectance = mixReflectance(pigments, fractions);
  const perIlluminant: IlluminantReport[] = ['D65', 'WARM', 'OFFICE'].map((id) => {
    const illum = ILLUMINANT_MAP.get(id)!;
    const wp = whitePoint(illum);
    const lab = xyzToLab(spectrumToXYZ(reflectance, illum), wp);
    const skinLab = xyzToLab(spectrumToXYZ(targetRecon.R, illum), wp);
    return {
      id, name: illum.name, lab,
      deltaE: 0,
      metamericDeltaE: deltaE2000(lab, skinLab),
    };
  });
  const d65Lab = perIlluminant[0].lab;
  const d65DeltaE = deltaE2000(d65Lab, targetLab);
  for (const p of perIlluminant) p.deltaE = deltaE2000(p.lab, targetLab);
  const metamerismIndex = Math.max(...perIlluminant.slice(1).map((p) => p.metamericDeltaE));

  return {
    pigmentIds: pigments.map((p) => p.id),
    fractions,
    gramsPer100g: pigments.map((p, i) => ({
      id: p.id,
      grams: Number((fractions[i] * totalPigmentPct).toFixed(4)), // 每100g基胶
    })),
    totalPigmentPct,
    targetLab,
    d65Lab,
    d65DeltaE,
    perIlluminant,
    metamerismIndex,
    reflectance,
    targetReflectance: targetRecon.R,
    targetReconResidual: targetRecon.residualDeltaE,
    iterations: best!.iterations,
    converged: d65DeltaE < 2,
  };
}

/** 给定目标反射率光谱,算每个光源下配方 vs 目标的 ΔE(有目标光谱时用,更严格) */
export function deltaEUnderIlluminants(
  recipeR: Float64Array,
  targetR: Float64Array
): { id: string; name: string; deltaE: number }[] {
  return ['D65', 'WARM', 'OFFICE'].map((id) => {
    const illum = ILLUMINANT_MAP.get(id)!;
    const wp = whitePoint(illum);
    const l1 = xyzToLab(spectrumToXYZ(recipeR, illum), wp);
    const l2 = xyzToLab(spectrumToXYZ(targetR, illum), wp);
    return { id, name: illum.name, deltaE: deltaE2000(l1, l2) };
  });
}
