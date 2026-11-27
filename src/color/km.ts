/**
 * Kubelka-Munk 单常数理论:色浆混合、无限厚反射率、有限厚度层叠。
 * 每个色浆有吸收系数 K(λ) 和散射系数 S(λ),混合时按质量分数线性叠加 K/S。
 */
import { N_BANDS, Spectrum, makeSpectrum } from './spectrum';

export interface Pigment {
  id: string;
  name: string;
  code: string;          // 车间代号
  K: Spectrum;           // 吸收系数
  S: Spectrum;           // 散射系数
  densityNote: string;   // 备注(遮盖力等)
}

export function reflectanceToKS(R: number): number {
  R = Math.max(R, 1e-4);
  return (1 - R) * (1 - R) / (2 * R);
}

export function ksToReflectance(ks: number): number {
  ks = Math.max(0, ks);
  return 1 + ks - Math.sqrt(ks * ks + 2 * ks);
}

/** 混合色浆 → 混合 K/S 光谱。weights 为各色浆质量分数(不必归一)。 */
export function mixKS(pigments: Pigment[], weights: number[]): Spectrum {
  const ks = makeSpectrum();
  let wSum = 0;
  for (let i = 0; i < weights.length; i++) wSum += weights[i];
  if (wSum <= 0) return ks;
  for (let i = 0; i < pigments.length; i++) {
    const w = weights[i] / wSum;
    if (w === 0) continue;
    const p = pigments[i];
    for (let j = 0; j < N_BANDS; j++) {
      const s = Math.max(p.S[j], 1e-6);
      ks[j] += w * (p.K[j] / s);
    }
  }
  return ks;
}

/** 混合色浆 → 无限厚反射率光谱 */
export function mixReflectance(pigments: Pigment[], weights: number[]): Spectrum {
  const ks = mixKS(pigments, weights);
  const R = makeSpectrum();
  for (let j = 0; j < N_BANDS; j++) R[j] = ksToReflectance(ks[j]);
  return R;
}

/** 混合色浆的平均散射系数(层厚计算用) */
export function mixS(pigments: Pigment[], weights: number[]): Spectrum {
  const S = makeSpectrum();
  let wSum = 0;
  for (const w of weights) wSum += w;
  if (wSum <= 0) return S;
  for (let i = 0; i < pigments.length; i++) {
    const w = weights[i] / wSum;
    for (let j = 0; j < N_BANDS; j++) S[j] += w * pigments[i].S[j];
  }
  return S;
}

/**
 * Kubelka 1948 有限厚度公式:厚度 d(mm)、K/S 光谱、背衬反射率 Rg → 层+背衬总反射率。
 * 硅胶分层上色就是逐层往上套这个公式。
 */
export function layerOverBacking(
  ks: Spectrum,
  s: Spectrum,
  d: number,
  Rg: Spectrum
): Spectrum {
  const out = makeSpectrum();
  for (let j = 0; j < N_BANDS; j++) {
    const Rinf = ksToReflectance(ks[j]);
    const rInf = Math.min(Math.max(Rinf, 1e-4), 0.9999);
    const rg = Math.min(Math.max(Rg[j], 1e-4), 0.9999);
    const X = Math.max(s[j], 1e-4) * d * (1 / rInf - rInf);
    // X 很大时 e^X 溢出,此时就是无限厚
    if (X > 40) {
      out[j] = rInf;
      continue;
    }
    const e = Math.exp(X);
    const num = (1 / rInf) * (rg - rInf) - rInf * (rg - 1 / rInf) * e;
    const den = (rg - rInf) - (rg - 1 / rInf) * e;
    out[j] = Math.min(Math.max(num / den, 0), 1);
  }
  return out;
}
