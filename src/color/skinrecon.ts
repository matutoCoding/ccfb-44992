/**
 * 目标肤色光谱重建:只有 D65 下的 Lab(来自照片),要评估同色异谱,
 * 必须先回答"真实皮肤的光谱长什么样"。
 * 用三个符合皮肤光学特征的基函数(常量 / 黑色素式斜率 / 血红蛋白 W 型吸收)
 * 拟合出满足目标 XYZ 的反射率光谱,再拿它和配方光谱在各光源下比 ΔE ——
 * 这才是真正的同色异谱指数(排除光源本身色温造成的表观变化)。
 */
import { N_BANDS, WAVELENGTHS, Spectrum, makeSpectrum, ILLUMINANT_MAP, CMF_X, CMF_Y, CMF_Z } from './spectrum';
import { Lab, xyzToLab, labToXyz } from './convert';
import { whitePoint, spectrumToXYZ } from './spectrum';
import { deltaE2000 } from './deltaE';

function basis(): [Spectrum, Spectrum, Spectrum] {
  const b1 = makeSpectrum();
  const b2 = makeSpectrum();
  const b3 = makeSpectrum();
  for (let i = 0; i < N_BANDS; i++) {
    const l = WAVELENGTHS[i];
    b1[i] = 1;
    b2[i] = (l - 400) / 300; // 黑色素:反射率随波长上升
    // 氧合血红蛋白在 542/577nm 的两个吸收峰(反射率里的坑)
    b3[i] = -(
      Math.exp(-0.5 * Math.pow((l - 545) / 22, 2)) +
      0.8 * Math.exp(-0.5 * Math.pow((l - 580) / 22, 2))
    );
  }
  return [b1, b2, b3];
}

export interface ReconstructedSkin {
  R: Spectrum;
  /** 重建光谱在 D65 下与目标 Lab 的残差(截断引入,应远小于 1) */
  residualDeltaE: number;
}

export function reconstructSkinReflectance(target: Lab): ReconstructedSkin {
  const d65 = ILLUMINANT_MAP.get('D65')!;
  const spd = d65.spd;
  const targetXyz = labToXyz(target, whitePoint(d65));
  const [b1, b2, b3] = basis();
  const B = [b1, b2, b3];

  // A[j][i] = Σ spd * cmf_j * basis_i  (j: X,Y,Z)
  const cmfs = [CMF_X, CMF_Y, CMF_Z];
  const A: number[][] = [];
  for (let j = 0; j < 3; j++) {
    A.push(
      B.map((b) => {
        let s = 0;
        for (let i = 0; i < N_BANDS; i++) s += spd[i] * cmfs[j][i] * b[i];
        return s;
      })
    );
  }
  // k 归一(Y=100)
  let k = 0;
  for (let i = 0; i < N_BANDS; i++) k += spd[i] * CMF_Y[i];
  const f = 100 / k;
  for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) A[j][i] *= f;

  // 解 3×3 线性系统 A c = targetXyz
  const M = A.map((row, i) => [...row, targetXyz[i]]);
  for (let col = 0; col < 3; col++) {
    let piv = col;
    for (let r = col + 1; r < 3; r++) if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
    [M[col], M[piv]] = [M[piv], M[col]];
    for (let r = 0; r < 3; r++) {
      if (r === col) continue;
      const factor = M[r][col] / M[col][col];
      for (let c = col; c <= 3; c++) M[r][c] -= factor * M[col][c];
    }
  }
  const c = [0, 1, 2].map((i) => M[i][3] / M[i][i]);

  const R = makeSpectrum();
  for (let i = 0; i < N_BANDS; i++) {
    R[i] = c[0] * b1[i] + c[1] * b2[i] + c[2] * b3[i];
  }
  // 截断到物理可反射范围
  for (let i = 0; i < N_BANDS; i++) R[i] = Math.min(Math.max(R[i], 0.015), 0.95);

  const reconLab = xyzToLab(spectrumToXYZ(R, d65), whitePoint(d65));
  return { R, residualDeltaE: deltaE2000(reconLab, target) };
}
