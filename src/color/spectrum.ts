/**
 * 光谱基础:波长采样、CIE 1931 2° 观察者(解析拟合)、光源 SPD。
 *
 * 说明:CMF 采用 Wyman/Sloan/Shirley 2013 的解析拟合(与标准表误差 < ~1%)。
 * D65 用 6504K 普朗克辐射体近似 —— 目标色与配方色走同一条计算管线,
 * 内部 ΔE 自洽;接入分光光度计后可在 ILLUMINANTS 里替换为实测 SPD。
 */

export const LAMBDA_MIN = 400;
export const LAMBDA_MAX = 700;
export const LAMBDA_STEP = 10;
export const N_BANDS = 31;

export const WAVELENGTHS: number[] = Array.from(
  { length: N_BANDS },
  (_, i) => LAMBDA_MIN + i * LAMBDA_STEP
);

export type Spectrum = Float64Array; // length N_BANDS

export function makeSpectrum(fill = 0): Spectrum {
  return new Float64Array(N_BANDS).fill(fill);
}

/** 分段高斯:λ<μ 用 σ1,否则 σ2 */
function g(lambda: number, mu: number, s1: number, s2: number): number {
  const t = (lambda - mu) * (lambda < mu ? 1 / s1 : 1 / s2);
  return Math.exp(-0.5 * t * t);
}

/** CIE 1931 2° 观察者 x̄ */
export function cmfX(lambda: number): number {
  return (
    1.056 * g(lambda, 599.8, 37.9, 31.0) +
    0.362 * g(lambda, 442.0, 16.0, 26.7) -
    0.065 * g(lambda, 501.1, 20.4, 26.2)
  );
}
/** ȳ */
export function cmfY(lambda: number): number {
  return (
    0.821 * g(lambda, 568.8, 46.9, 40.5) +
    0.286 * g(lambda, 530.9, 16.3, 31.1)
  );
}
/** z̄ */
export function cmfZ(lambda: number): number {
  return (
    1.217 * g(lambda, 437.0, 11.8, 36.0) +
    0.681 * g(lambda, 459.0, 26.0, 13.8)
  );
}

export const CMF_X = new Float64Array(WAVELENGTHS.map(cmfX));
export const CMF_Y = new Float64Array(WAVELENGTHS.map(cmfY));
export const CMF_Z = new Float64Array(WAVELENGTHS.map(cmfZ));

/** 普朗克辐射体相对 SPD(T 开尔文),峰值归一 */
export function planckSPD(T: number): Spectrum {
  const c2 = 1.4388e7; // nm·K
  const out = makeSpectrum();
  let max = 0;
  for (let i = 0; i < N_BANDS; i++) {
    const l = WAVELENGTHS[i];
    const v = 1 / (Math.pow(l, 5) * (Math.exp(c2 / (l * T)) - 1));
    out[i] = v;
    if (v > max) max = v;
  }
  for (let i = 0; i < N_BANDS; i++) out[i] /= max;
  return out;
}

/** 高斯发射峰(荧光灯三基色荧光粉用) */
function emissionPeak(spd: Spectrum, mu: number, sigma: number, amp: number) {
  for (let i = 0; i < N_BANDS; i++) {
    const d = (WAVELENGTHS[i] - mu) / sigma;
    spd[i] += amp * Math.exp(-0.5 * d * d);
  }
}

export interface Illuminant {
  id: string;
  name: string;
  description: string;
  spd: Spectrum;
}

function makeIlluminants(): Illuminant[] {
  const d65 = planckSPD(6504);
  const warm = planckSPD(3000);
  // 办公室冷白荧光灯:6500K 连续谱 + 三基色荧光粉窄带发射(同色异谱的元凶)
  const office = planckSPD(6500);
  for (let i = 0; i < N_BANDS; i++) office[i] *= 0.55;
  emissionPeak(office, 436, 4, 0.55); // 汞线 + 蓝粉
  emissionPeak(office, 546, 5, 0.75); // 绿粉
  emissionPeak(office, 611, 6, 0.85); // 红粉
  let m = 0;
  for (let i = 0; i < N_BANDS; i++) if (office[i] > m) m = office[i];
  for (let i = 0; i < N_BANDS; i++) office[i] /= m;

  return [
    { id: 'D65', name: 'D65 日光', description: '标准日光(6504K 黑体近似),配色基准光源', spd: d65 },
    { id: 'WARM', name: '店内暖光 3000K', description: '暖白射灯/卤素灯,长波偏多', spd: warm },
    { id: 'OFFICE', name: '办公室冷白荧光灯', description: '6500K 三基色荧光灯,带窄带发射峰,最容易暴露同色异谱', spd: office },
  ];
}

export const ILLUMINANTS: Illuminant[] = makeIlluminants();
export const ILLUMINANT_MAP = new Map(ILLUMINANTS.map((i) => [i.id, i]));

/** 反射率光谱 × 光源 → XYZ(Y=100 归一到完全漫反射体) */
export function spectrumToXYZ(R: Spectrum, illum: Illuminant): [number, number, number] {
  let X = 0, Y = 0, Z = 0, k = 0;
  for (let i = 0; i < N_BANDS; i++) {
    const s = illum.spd[i];
    X += R[i] * s * CMF_X[i];
    Y += R[i] * s * CMF_Y[i];
    Z += R[i] * s * CMF_Z[i];
    k += s * CMF_Y[i];
  }
  const f = 100 / k;
  return [X * f, Y * f, Z * f];
}

/** 光源自身的白点(完全漫反射体的 XYZ) */
export function whitePoint(illum: Illuminant): [number, number, number] {
  const R = makeSpectrum(1);
  return spectrumToXYZ(R, illum);
}
